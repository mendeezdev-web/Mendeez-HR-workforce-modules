import { ECOM, FRESH_MS_1_MIN, SERVE_STALE, WAREHOUSE_AIR_FLAGS, WAREHOUSE_AIR_LOOKBACK } from "@/lib/constants";
import type { Saved, SavedAirRow, WarehouseAirPack, WarehouseAirRow } from "@/lib/types";
import { getPool, gtechBatch } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";
import { loadShopNames } from "@/lib/live/retail-scope";
import { shopByCode } from "@/lib/shops";
import { pktToday } from "@/lib/services/dates";

function text(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.includes("@") ? "" : raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function ageDays(date: string, today: string) {
  const issued = Date.parse(date.slice(0, 10) + "T00:00:00Z");
  const now = Date.parse(today + "T00:00:00Z");
  if (!Number.isFinite(issued) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.round((now - issued) / 86400000));
}

function place(code: string, fallback: string) {
  return shopByCode(code)?.name || fallback || code;
}

async function build(): Promise<WarehouseAirPack> {
  const names = await loadShopNames(await getPool());
  const [sets] = await gtechBatch(
    `;WITH recv AS (SELECT DISTINCT RefIssueNo FROM tblTransferReceiveDesignMst WHERE RefIssueNo IS NOT NULL),
air AS (
  SELECT m.IssueNo, m.IssueDate, m.LocationFrm, m.LocationTo
  FROM tblTransferIssueDesignMst m LEFT JOIN recv r ON r.RefIssueNo=m.IssueNo
  WHERE ISNULL(m.Cancel,0)<>1 AND m.IssueDate>=DATEADD(DAY,-${WAREHOUSE_AIR_LOOKBACK},CAST(GETDATE() AS DATE)) AND r.RefIssueNo IS NULL)
SELECT a.IssueNo AS issue_no, CONVERT(varchar(10),a.IssueDate,120) AS issue_date,
  DATEDIFF(DAY,a.IssueDate,GETDATE()) AS age_days, a.LocationFrm AS frm, a.LocationTo AS dest,
  SUM(d.Qty) AS units, SUM(d.Qty*ISNULL(mm.PrimeCost,0)) AS cost_value
FROM air a
JOIN tblTransferIssueDesignDtl d ON d.IssueNo=a.IssueNo
OUTER APPLY (SELECT TOP 1 PrimeCost FROM MasterData WHERE Barcode=d.Barcode) mm
GROUP BY a.IssueNo, a.IssueDate, a.LocationFrm, a.LocationTo
ORDER BY a.IssueDate ASC`,
    180_000,
  );
  const rows = ((sets || []) as Record<string, unknown>[]).map((row) => {
    const fromCode = text(row.frm, 20);
    const toCode = text(row.dest, 20);
    return {
      issue: text(row.issue_no, 30),
      date: text(row.issue_date, 10),
      fromCode,
      toCode,
      from: names[fromCode] || fromCode,
      to: names[toCode] || toCode,
      units: num(row.units),
      // valued at the item's prime cost, as the live dashboard does (the transfer line's own cost is mostly 0)
      cost: num(row.cost_value),
    };
  });
  const stamp = new Date(Date.now() + 5 * 3600 * 1000);
  return { refreshed: stamp.toISOString().slice(0, 16).replace("T", " "), lookback: WAREHOUSE_AIR_LOOKBACK, rows };
}

/** null when GTech could not be read - a failed build is not cached, so the next call tries again */
async function load(): Promise<WarehouseAirPack | null> {
  try {
    return await cached("warehouse-air", FRESH_MS_1_MIN / 1000, build, SERVE_STALE);
  } catch {
    return null;
  }
}

function flagOf(age: number): WarehouseAirRow["flag"] {
  if (age >= 15) return "stuck";
  if (age >= 4) return "watch";
  return "transit";
}

/** The rows without what the pieces cost: the warehouse and the shops see pieces only. */
function piecesOnly(rows: SavedAirRow[]): Saved[] {
  return rows.map((row) => {
    const seen: Partial<SavedAirRow> = { ...row };
    delete seen.cost;
    return seen as Saved;
  });
}

/** the raw in-air rows, shared with the outlet transfer tab */
export async function getAirRows() {
  const pack = await load();
  return { refreshed: pack?.refreshed || "", lookback: pack?.lookback || WAREHOUSE_AIR_LOOKBACK, rows: piecesOnly(pack?.rows || []) };
}

/** What each transfer in the air cost, by issue number. For the CEO's escalation list only; null when GTech could not be read. */
export async function getAirCosts(): Promise<Map<string, number> | null> {
  const pack = await load();
  return pack ? new Map(pack.rows.map((row) => [row.issue, row.cost || 0])) : null;
}

function options(rows: Saved[], key: "fromCode" | "toCode", label: "from" | "to") {
  const seen = new Map<string, string>();
  for (const row of rows) seen.set(row[key], row[label]);
  return [...seen.entries()].map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export function airHref(next: { flag?: string; from?: string; to?: string; q?: string }) {
  const params = new URLSearchParams();
  if (next.flag && next.flag !== "all") params.set("flag", next.flag);
  if (next.from) params.set("from", next.from);
  if (next.to) params.set("to", next.to);
  if (next.q) params.set("q", next.q);
  const query = params.toString();
  return query ? `/warehouse/air?${query}` : "/warehouse/air";
}

export async function getWarehouseAir(raw: { flag?: string; from?: string; to?: string; q?: string }) {
  const flag = (WAREHOUSE_AIR_FLAGS as readonly string[]).includes(raw.flag || "") ? raw.flag as (typeof WAREHOUSE_AIR_FLAGS)[number] : "all";
  const q = text(raw.q, 80).toLowerCase();
  const today = pktToday();
  const empty = { flag, from: "", to: "", q, today, refreshed: "", lookback: 365, error: "", count: 0, pieces: 0, stuck: 0, watch: 0, transit: 0, oldest: 0, froms: [] as { code: string; name: string }[], tos: [] as { code: string; name: string }[], rows: [] as WarehouseAirRow[] };
  const pack = await load();
  if (!pack) return { ...empty, error: "The in-air list is not on this server." };
  const from = pack.rows.some((row) => row.fromCode === raw.from) ? String(raw.from) : "";
  const to = pack.rows.some((row) => row.toCode === raw.to) ? String(raw.to) : "";
  const aged = piecesOnly(pack.rows).map((row) => {
    const age = ageDays(row.date, today);
    const note = row.toCode === ECOM || row.to.toUpperCase() === "E-COMMERCE" ? "E-com is not a destination." : "";
    return { ...row, age, flag: flagOf(age), note };
  });
  const rows = aged.filter((row) => {
    if (from && row.fromCode !== from) return false;
    if (to && row.toCode !== to) return false;
    if (flag !== "all" && row.flag !== flag) return false;
    if (!q) return true;
    return `${row.issue} ${row.from} ${row.to}`.toLowerCase().includes(q);
  }).sort((a, b) => b.age - a.age || a.issue.localeCompare(b.issue));
  return {
    ...empty,
    from,
    to,
    refreshed: pack.refreshed,
    lookback: pack.lookback,
    count: aged.length,
    pieces: aged.reduce((sum, row) => sum + row.units, 0),
    stuck: aged.filter((row) => row.flag === "stuck").length,
    watch: aged.filter((row) => row.flag === "watch").length,
    transit: aged.filter((row) => row.flag === "transit").length,
    oldest: aged.reduce((max, row) => Math.max(max, row.age), 0),
    froms: options(pack.rows, "fromCode", "from"),
    tos: options(pack.rows, "toCode", "to"),
    rows,
  };
}
