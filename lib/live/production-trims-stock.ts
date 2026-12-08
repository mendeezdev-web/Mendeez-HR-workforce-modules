import { gtechBatch, gtechRows } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";

const FRESH_MS = 60_000;
const SECTIONS = ["", "Trims", "Packaging"] as const;
const SHOWS = ["stock", "moving", "all", "neg"] as const;

export const TRIM_SECTIONS = SECTIONS;
export const TRIM_SECTION_LABEL: Record<(typeof SECTIONS)[number], string> = {
  "": "Trims and packaging",
  Trims: "Trims",
  Packaging: "Packaging",
};

export const TRIM_SHOWS = SHOWS;
export const TRIM_SHOW_LABEL: Record<(typeof SHOWS)[number], string> = {
  stock: "With stock",
  moving: "Issued in the last 90 days",
  all: "All items",
  neg: "Below zero",
};

// GTech view ProductBalance: per receipt (GRN, including opening stock) GRNQty in, AllocQty out.
// Item groups 03 (Accessories = trims) and 04 (Packing Material); office equipment, machinery
// spares and stationery (01 / 02 / 05) are left out. Same queries as the old
// tools/refresh_trims_stock.ps1, run live when the page opens.
const BALANCE = `
SELECT b.ProductCode AS code, MIN(ISNULL(m.ProductName, b.ProductName)) AS name, MIN(ISNULL(m.GroupProduct,'')) AS grp,
       MIN(ISNULL(m.UoM,'')) AS uom, ISNULL(b.Location,'') AS loc,
       CAST(SUM(ISNULL(b.GRNQty,0)) AS float) AS rec, CAST(SUM(ISNULL(b.AllocQty,0)) AS float) AS iss
FROM ProductBalance b JOIN tblProductMaster m ON m.ProductCode = b.ProductCode
WHERE m.GroupProduct LIKE '03%' OR m.GroupProduct LIKE '04%'
GROUP BY b.ProductCode, ISNULL(b.Location,'')`;

const LAST_RECEIPT = `
SELECT d.ProductCode AS code, MAX(m.GRNDate) AS dt
FROM tblGRNProductDtl d JOIN tblGRNProductMst m ON m.GRNNo = d.GRNNo
GROUP BY d.ProductCode`;

// Every issue line of the last 400 days: destination department, and the production card
// when the warehouse entered one (that is the only way an issue names an article).
const ISSUES = `
SELECT m.IssNo AS no, m.IssDate AS dt, d.ProductCode AS code, CAST(ISNULL(d.Qty,0) AS float) AS qty,
       ISNULL(m.Department,'') AS dept, ISNULL(m.ProductionCardNo,'') AS card, ISNULL(p.DesignNo,'') AS design,
       ISNULL(p.CategoryName,'') AS cat, ISNULL(cs.Name, ISNULL(p.UnitName,'')) AS unit
FROM tblIssueProductMst m JOIN tblIssueProductDtl d ON d.IssNo = m.IssNo
LEFT JOIN (SELECT EntryNo, MIN(DesignNo) AS DesignNo, MIN(CategoryName) AS CategoryName, MIN(UnitName) AS UnitName FROM ProductionCard GROUP BY EntryNo) p ON p.EntryNo = m.ProductionCardNo
LEFT JOIN (SELECT ProductionCardNo, MIN(Supplier) AS sup FROM tblIssueCuttingMst GROUP BY ProductionCardNo) ct ON ct.ProductionCardNo = m.ProductionCardNo
LEFT JOIN tblSupplier cs ON cs.Code = ct.sup
WHERE m.IssDate >= DATEADD(day, -400, GETDATE())`;

const GROUPS = `SELECT ProductCode, ISNULL(ProductName,'') AS nm FROM tblProductMaster WHERE ProductCode LIKE '03%' OR ProductCode LIKE '04%'`;
const DEPTS = `SELECT Code, ISNULL(Name,'') AS nm FROM tblOrgDept`;
const LOCATIONS = `SELECT LocationCode, BranchName FROM LocationBI`;

type Raw = Record<string, unknown>;
type Issue = { date: string; no: string; qty: number; to: string; article: string; design: string; unit: string; card: string };
type Row = {
  code: string;
  name: string;
  section: string;
  group: string;
  unit: string;
  onHand: number;
  received: number;
  issued: number;
  recent: number;
  toProduction: number;
  toShops: number;
  lastIn: string;
  lastOut: string;
  negative: boolean;
  places: string;
  issues: Issue[];
  hay: string;
};
type Pack = { at: number; generated: string; cardIssues: number; allIssues: number; rows: Row[] };

function text(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.includes("@") ? "" : raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function day(value: unknown): string {
  if (!value) return "";
  if (value instanceof Date) {
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, "0");
    const d = String(value.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

function where(row: { to: string; dept?: string }) {
  if (row.to === "production") return "Production";
  if (row.to === "shops") return "Retail stores";
  if (row.to === "ecom") return "E-commerce";
  return row.dept || "Other";
}

type Item = {
  code: string;
  name: string;
  group: string;
  groupLabel: string;
  section: string;
  uom: string;
  received: number;
  issued: number;
  byLocation: Map<string, number>;
  last_receipt: string;
  last_issue: string;
  issued_30: number;
  issued_90: number;
  to_production_90: number;
  to_shops_90: number;
  to_ecom_90: number;
  to_other_90: number;
  issues: Array<Issue & { dept: string }>;
};

function load(): Promise<Pack> {
  return cached("feed:production-trims-stock", FRESH_MS / 1000, build, SERVE_STALE);
}

async function build(): Promise<Pack> {

  // tblOrgDept and MasterData.DesignDesc are optional in the old script (try/catch there).
  const [sets, deptRows, designRows] = await Promise.all([
    gtechBatch(`${BALANCE};\n${LAST_RECEIPT};\n${ISSUES};\n${GROUPS};\n${LOCATIONS}`, 180_000),
    gtechRows(DEPTS, 30_000).catch(() => [] as Raw[]),
    gtechRows("SELECT DesignNo, MIN(ISNULL(DesignDesc,'')) AS nm FROM MasterData GROUP BY DesignNo", 60_000).catch(() => [] as Raw[]),
  ]);
  const [balance, lastReceipt, issueRows, groups, locations] = sets;

  const groupName = new Map<string, string>();
  for (const row of groups as Raw[]) groupName.set(text(row.ProductCode, 30), text(row.nm, 60));
  const deptName = new Map<string, string>();
  for (const row of deptRows) deptName.set(text(row.Code, 10), text(row.nm, 60));
  const placeName = new Map<string, string>();
  for (const row of locations as Raw[]) placeName.set(text(row.LocationCode, 20), text(row.BranchName, 60));
  const designName = new Map<string, string>();
  for (const row of designRows) designName.set(text(row.DesignNo, 40), text(row.nm, 80));

  const lastIn = new Map<string, string>();
  for (const row of lastReceipt as Raw[]) lastIn.set(text(row.code, 30), day(row.dt));

  const items = new Map<string, Item>();
  for (const row of balance as Raw[]) {
    const code = text(row.code, 30);
    let item = items.get(code);
    if (!item) {
      const group = text(row.grp, 60);
      item = {
        code,
        name: text(row.name, 80),
        group,
        groupLabel: groupName.get(group) || group,
        section: group.slice(0, 2) === "03" ? "Trims" : "Packaging",
        uom: text(row.uom, 20),
        received: 0,
        issued: 0,
        byLocation: new Map(),
        last_receipt: lastIn.get(code) || "",
        last_issue: "",
        issued_30: 0,
        issued_90: 0,
        to_production_90: 0,
        to_shops_90: 0,
        to_ecom_90: 0,
        to_other_90: 0,
        issues: [],
      };
      items.set(code, item);
    }
    const rec = num(row.rec);
    const iss = num(row.iss);
    item.received += rec;
    item.issued += iss;
    const code2 = text(row.loc, 20);
    const place = placeName.get(code2) || (code2 ? `Location ${code2}` : "No location set");
    const left = num(rec - iss);
    if (Math.abs(left) > 0.004) item.byLocation.set(place, left);
  }

  const now = new Date(Date.now() + 5 * 3600 * 1000);
  const d30 = new Date(now.getTime() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const d90 = new Date(now.getTime() - 90 * 24 * 3600 * 1000).toISOString().slice(0, 10);

  let cardIssues = 0;
  let allIssues = 0;
  for (const row of issueRows as Raw[]) {
    const code = text(row.code, 30);
    const item = items.get(code);
    if (!item) continue;
    const date = day(row.dt);
    const qty = num(row.qty);
    const dept = text(row.dept, 20);
    const card = text(row.card, 30);
    allIssues++;
    if (card) cardIssues++;
    if (date > item.last_issue) item.last_issue = date;
    const to = dept === "032" || card ? "production" : dept === "003" ? "shops" : dept === "005" ? "ecom" : "other";
    if (date >= d30) item.issued_30 += qty;
    if (date >= d90) {
      item.issued_90 += qty;
      if (to === "production") item.to_production_90 += qty;
      else if (to === "shops") item.to_shops_90 += qty;
      else if (to === "ecom") item.to_ecom_90 += qty;
      else item.to_other_90 += qty;
    }
    const design = text(row.design, 40);
    item.issues.push({
      date,
      no: text(row.no, 30),
      qty,
      to,
      dept: deptName.get(dept) || dept,
      card,
      design,
      article: design ? designName.get(design) || "" : "",
      unit: card ? text(row.unit, 40) : "",
    });
  }

  const rows: Row[] = [];
  for (const item of items.values()) {
    const received = num(item.received);
    const issued = num(item.issued);
    const onHand = num(received - issued);
    const recent = num(item.issued_90);
    const issues = item.issues
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 25)
      .map(({ date, no, qty, to, dept, article, design, unit, card }) => ({ date, no, qty, to: where({ to, dept }), article, design, unit, card }));
    const places = [...item.byLocation.entries()];
    rows.push({
      code: item.code,
      name: item.name,
      section: item.section,
      group: item.groupLabel,
      unit: item.uom,
      onHand,
      received,
      issued,
      recent,
      toProduction: num(item.to_production_90),
      toShops: num(item.to_shops_90 + item.to_ecom_90),
      lastIn: item.last_receipt,
      lastOut: item.last_issue,
      negative: onHand < -0.004,
      places: places.length > 1 ? places.map(([name, qty]) => `${text(name, 40)} ${qty}`).join(" · ") : "",
      issues,
      hay: `${item.code} ${item.name} ${item.groupLabel} ${issues.map((x) => `${x.no} ${x.card} ${x.design} ${x.article} ${x.unit}`).join(" ")}`.toLowerCase(),
    });
  }
  rows.sort((a, b) => b.section.localeCompare(a.section) || a.group.localeCompare(b.group) || a.name.localeCompare(b.name));

  return {
    at: Date.now(),
    generated: now.toISOString().slice(0, 16).replace("T", " "),
    cardIssues,
    allIssues,
    rows,
  };
}

export function trimsStockHref(next: { section?: string; grp?: string; show?: string; q?: string; line?: string }) {
  const params = new URLSearchParams();
  params.set("view", "trimsstock");
  if (next.section) params.set("section", next.section);
  if (next.grp) params.set("grp", next.grp);
  if (next.show && next.show !== "stock") params.set("show", next.show);
  if (next.q) params.set("q", next.q);
  if (next.line) params.set("line", next.line);
  return `/production?${params.toString()}`;
}

export async function getTrimsStock(raw: { section?: string; grp?: string; show?: string; q?: string; line?: string }) {
  let pack: Pack | null = null;
  let error = "";
  try {
    pack = await load();
  } catch (e) {
    error = e instanceof Error && e.message === "missing-db-env" ? "The database login is not set." : "GTech did not answer for trims stock.";
  }
  const rows = pack?.rows || [];
  const section = (SECTIONS as readonly string[]).includes(raw.section || "") ? String(raw.section || "") : "";
  const show = (SHOWS as readonly string[]).includes(raw.show || "") ? (raw.show as (typeof SHOWS)[number]) : "stock";
  const q = text(raw.q, 60).toLowerCase();
  const inSection = rows.filter((row) => !section || row.section === section);
  const groups = [...new Set(inSection.map((row) => row.group).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const grp = groups.includes(String(raw.grp || "")) ? String(raw.grp) : "";
  return {
    error: pack ? "" : error,
    generated: pack?.generated || "",
    cardIssues: pack?.cardIssues || 0,
    allIssues: pack?.allIssues || 0,
    section,
    grp,
    show,
    q,
    line: text(raw.line, 30),
    groups,
    total: inSection.length,
    stock: inSection.filter((row) => row.onHand > 0.004).length,
    moving: inSection.filter((row) => row.recent > 0).length,
    toProduction: inSection.filter((row) => row.toProduction > 0).length,
    negative: inSection.filter((row) => row.negative).length,
    rows: inSection.filter((row) => {
      if (grp && row.group !== grp) return false;
      if (show === "stock" && row.onHand <= 0.004) return false;
      if (show === "moving" && row.recent <= 0) return false;
      if (show === "neg" && !row.negative) return false;
      return !q || row.hay.includes(q);
    }),
  };
}
