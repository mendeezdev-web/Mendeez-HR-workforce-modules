import { getPool } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";

const FRESH_MS = 60_000;
const ECOM = "00100010019";
const CENTRAL = "00100020001";

export type FlowDay = { day: string; inn: number; out: number };
export type LocStock = { code: string; name: string; units: number; skus: number; note: string };
export type AirSti = {
  issue: string;
  date: string;
  age: number;
  from: string;
  to: string;
  units: number;
  flag: "transit" | "watch" | "stuck";
  note: string;
};

export type WarehouseView = {
  generated: string;
  through: string;
  inToday: number;
  outToday: number;
  in14: number;
  out14: number;
  days: FlowDay[];
  locations: LocStock[];
  airUnits: number;
  airCount: number;
  stuck: number;
  air: AirSti[];
};

function n(v: unknown) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function dayStr(v: unknown) {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function noteFor(code: string, name: string) {
  const up = name.toUpperCase();
  if (code === ECOM || up === "E-COMMERCE") return "E-com. Donor only, never a destination.";
  if (code === CENTRAL) return "Central warehouse.";
  if (up === "FACTORY") return "Not a factory Mendeez owns.";
  return "";
}

async function build(): Promise<WarehouseView> {
  const db = await getPool();
  const batch = await db.request().query(`
    SELECT CONVERT(char(10), CAST(GETDATE() AS DATE), 126) AS d;
    SELECT LocationCode AS code, ISNULL(BranchName,'') AS name FROM LocationBI;
    SELECT CONVERT(char(10), d, 126) day, CAST(SUM(qty) AS int) u FROM (
      SELECT CAST(m.ReceiveDate AS date) d, t.Qty qty
      FROM tblTransferReceiveDesignMst m JOIN tblTransferReceiveDesignDtl t ON t.ReceiveNo=m.ReceiveNo
      WHERE m.ReceiveDate >= DATEADD(DAY,-13,CAST(GETDATE() AS DATE))
      UNION ALL
      SELECT CAST(fm.RecDate AS date) d, fd.Qty qty
      FROM tblReceiveFinishMst fm JOIN tblReceiveFinishDtl fd ON fd.RecNo=fm.RecNo
      WHERE fm.RecDate >= DATEADD(DAY,-13,CAST(GETDATE() AS DATE))
    ) x GROUP BY d;
    SELECT CONVERT(char(10), CAST(m.IssueDate AS date), 126) day, CAST(SUM(t.Qty) AS int) u
    FROM tblTransferIssueDesignMst m JOIN tblTransferIssueDesignDtl t ON t.IssueNo=m.IssueNo
    WHERE ISNULL(m.Cancel,0)<>1 AND m.IssueDate >= DATEADD(DAY,-13,CAST(GETDATE() AS DATE))
    GROUP BY CAST(m.IssueDate AS date);
    SELECT s.Location code,
      CAST(SUM(s.OpQty+s.PurQty+s.StockIn+s.Adjustment-s.NetSales-s.StockOut-s.Hold) AS int) units,
      COUNT(DISTINCT s.Barcode) skus
    FROM FinishGoodsStockBalance s
    WHERE (s.OpQty+s.PurQty+s.StockIn+s.Adjustment-s.NetSales-s.StockOut-s.Hold) > 0
    GROUP BY s.Location;
    ;WITH recv AS (SELECT DISTINCT RefIssueNo FROM tblTransferReceiveDesignMst WHERE RefIssueNo IS NOT NULL)
    SELECT a.IssueNo issue_no, CONVERT(char(10), a.IssueDate, 126) issue_date,
      DATEDIFF(DAY, a.IssueDate, CAST(GETDATE() AS DATE)) age_days,
      a.LocationFrm frm, a.LocationTo dest, CAST(SUM(d.Qty) AS int) units,
      CAST(SUM(CASE WHEN mm.DesignNo LIKE '%[0-9]B' OR ISNULL(mm.DesignDesc,'') LIKE '%-B' OR ISNULL(mm.DesignDesc,'') LIKE '% B' THEN d.Qty ELSE 0 END) AS int) bgrade
    FROM (
      SELECT m.IssueNo, m.IssueDate, m.LocationFrm, m.LocationTo
      FROM tblTransferIssueDesignMst m
      LEFT JOIN recv r ON r.RefIssueNo=m.IssueNo
      WHERE ISNULL(m.Cancel,0)<>1
        AND m.IssueDate >= DATEADD(DAY,-365,CAST(GETDATE() AS DATE))
        AND r.RefIssueNo IS NULL
    ) a
    JOIN tblTransferIssueDesignDtl d ON d.IssueNo=a.IssueNo
    LEFT JOIN MasterData mm ON mm.Barcode=d.Barcode
    GROUP BY a.IssueNo, a.IssueDate, a.LocationFrm, a.LocationTo
    ORDER BY a.IssueDate ASC;
  `);

  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const through = dayStr(sets[0]?.[0]?.d);
  const names: Record<string, string> = {};
  for (const r of sets[1] || []) {
    const code = String(r.code || "").trim();
    if (code) names[code] = String(r.name || "").trim();
  }
  const inn = new Map<string, number>();
  const out = new Map<string, number>();
  for (const r of sets[2] || []) inn.set(dayStr(r.day), n(r.u));
  for (const r of sets[3] || []) out.set(dayStr(r.day), n(r.u));
  const days: FlowDay[] = [];
  const start = Date.parse(through + "T00:00:00Z");
  for (let i = 13; i >= 0; i--) {
    const day = new Date(start - i * 864e5).toISOString().slice(0, 10);
    days.push({ day, inn: inn.get(day) || 0, out: out.get(day) || 0 });
  }

  const locations = (sets[4] || [])
    .map((r) => {
      const code = String(r.code || "").trim();
      const name = names[code] || code;
      return { code, name, units: n(r.units), skus: n(r.skus), note: noteFor(code, name) };
    })
    .sort((a, b) => b.units - a.units);

  const air = (sets[5] || []).map((r) => {
    const age = n(r.age_days);
    const dest = String(r.dest || "").trim();
    const destName = names[dest] || dest;
    const notes: string[] = [];
    if (dest === ECOM || destName.toUpperCase() === "E-COMMERCE") notes.push("E-com is not a destination");
    if (n(r.bgrade) > 0) notes.push("B-grade on this transfer");
    return {
      issue: String(r.issue_no || "").trim(),
      date: dayStr(r.issue_date),
      age,
      from: names[String(r.frm || "").trim()] || String(r.frm || ""),
      to: destName,
      units: n(r.units),
      flag: (age >= 15 ? "stuck" : age >= 4 ? "watch" : "transit") as AirSti["flag"],
      note: notes.join(". "),
    };
  });

  const data: WarehouseView = {
    generated: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
    through,
    inToday: days[days.length - 1]?.inn || 0,
    outToday: days[days.length - 1]?.out || 0,
    in14: days.reduce((s, d) => s + d.inn, 0),
    out14: days.reduce((s, d) => s + d.out, 0),
    days,
    locations,
    airUnits: air.reduce((s, r) => s + r.units, 0),
    airCount: air.length,
    stuck: air.filter((r) => r.flag === "stuck").length,
    air: air.slice(0, 80),
  };
  return data;
}

export async function getWarehouse(): Promise<WarehouseView> {
  return cached("warehouse", FRESH_MS / 1000, build, SERVE_STALE);
}
