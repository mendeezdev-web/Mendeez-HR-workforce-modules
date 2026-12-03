import { getPool } from "@/lib/api/gtech";
import { SHOPS } from "@/lib/shops";

const FRESH_MS = 60_000;
const EXTRA = [
  { code: "00100020001", name: "Central warehouse" },
  { code: "00100010019", name: "E-commerce" },
];
const CODES = [...SHOPS.map((s) => s.code), ...EXTRA.map((s) => s.code)];
const LIST = CODES.map((c) => `'${c}'`).join(",");
const SELL = `
  AND ISNULL(m.NotforSale,0)=0
  AND ISNULL(m.CoBrandName,'')<>'Shopping Bags'
  AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Hangers','Packaging','Papper Bags','Fixture','Fixtures','Mannequin','Display','Carry Bag','Stationery')
  AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa')
  AND m.DesignNo NOT LIKE '%REJ%' AND m.DesignNo NOT LIKE '%[0-9]B'`;

export type AuditLoc = { code: string; name: string; units: number; skus: number; negative: number; prime: number };
export type AuditCard = { design: string; colour: string; size: string; units: number; prime: number; price: number };
export type AuditMove = { no: string; date: string; from: string; to: string; units: number };

const names = Object.fromEntries([...SHOPS, ...EXTRA].map((s) => [s.code, s.name]));
const cache = new Map<string, { at: number; data: unknown }>();

function n(v: unknown) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}
function day(v: unknown) {
  if (v == null || v === "") return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

async function query(sql: string) {
  const db = await getPool();
  const request = db.request();
  request.timeout = 120000;
  return (await request.query(sql)).recordsets as unknown as Record<string, unknown>[][];
}

export function auditLocations() {
  return CODES.map((code) => ({ code, name: names[code] }));
}

export async function getAuditStart(): Promise<AuditLoc[]> {
  const hit = cache.get("start");
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.data as AuditLoc[];
  const sets = await query(`
    SELECT f.Location loc,
      CAST(SUM(CASE WHEN q>0 THEN q ELSE 0 END) AS int) units,
      COUNT(DISTINCT CASE WHEN q>0 THEN f.Barcode END) skus,
      CAST(SUM(CASE WHEN q<0 THEN q ELSE 0 END) AS int) negative,
      CAST(SUM(CASE WHEN q>0 THEN q * ISNULL(m.PrimeCost,0) ELSE 0 END) AS bigint) prime
    FROM (
      SELECT Location, Barcode, (OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) q
      FROM FinishGoodsStockBalance WHERE Location IN (${LIST})
    ) f
    JOIN MasterData m ON m.Barcode=f.Barcode
    WHERE ISNULL(m.DesignNo,'')<>'' ${SELL}
    GROUP BY f.Location;
  `);
  const by = new Map<string, AuditLoc>();
  for (const code of CODES) by.set(code, { code, name: names[code], units: 0, skus: 0, negative: 0, prime: 0 });
  for (const r of sets[0] || []) {
    const code = String(r.loc).trim();
    const row = by.get(code);
    if (!row) continue;
    row.units = n(r.units);
    row.skus = n(r.skus);
    row.negative = n(r.negative);
    row.prime = n(r.prime);
  }
  const data = [...by.values()];
  cache.set("start", { at: Date.now(), data });
  return data;
}

export async function getAuditLoc(code: string) {
  if (!CODES.includes(code)) throw new Error("unknown-shop");
  const hit = cache.get(code);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.data as { cards: AuditCard[]; moves: AuditMove[] };
  const sets = await query(`
    SELECT m.DesignNo design, ISNULL(m.ColorName,'') colour, ISNULL(m.Sizes,'') sz,
      CAST(SUM(f.q) AS int) units,
      CAST(SUM(CASE WHEN f.q>0 THEN f.q * ISNULL(m.PrimeCost,0) ELSE 0 END) AS bigint) prime,
      CAST(MAX(ISNULL(m.Price,0)) AS int) price
    FROM (
      SELECT Barcode, (OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) q
      FROM FinishGoodsStockBalance WHERE Location='${code}'
    ) f
    JOIN MasterData m ON m.Barcode=f.Barcode
    WHERE ISNULL(m.DesignNo,'')<>'' ${SELL}
    GROUP BY m.DesignNo, m.ColorName, m.Sizes
    HAVING SUM(f.q) <> 0
    ORDER BY ABS(SUM(f.q)) DESC;
    SELECT TOP 40 m.IssueNo no, CONVERT(char(10), m.IssueDate, 126) d, m.LocationFrm frm, m.LocationTo dest, CAST(SUM(t.Qty) AS int) units
    FROM tblTransferIssueDesignMst m
    JOIN tblTransferIssueDesignDtl t ON t.IssueNo=m.IssueNo
    LEFT JOIN (SELECT DISTINCT RefIssueNo FROM tblTransferReceiveDesignMst WHERE RefIssueNo IS NOT NULL) r ON r.RefIssueNo=m.IssueNo
    WHERE ISNULL(m.Cancel,0)<>1 AND r.RefIssueNo IS NULL
      AND m.IssueDate>=DATEADD(DAY,-365,CAST(GETDATE() AS DATE))
      AND (m.LocationFrm='${code}' OR m.LocationTo='${code}')
    GROUP BY m.IssueNo, m.IssueDate, m.LocationFrm, m.LocationTo
    ORDER BY m.IssueDate DESC;
  `);
  const data = {
    cards: (sets[0] || []).slice(0, 80).map((r) => ({
      design: String(r.design || "").trim(),
      colour: String(r.colour || "").trim(),
      size: String(r.sz || "").trim(),
      units: n(r.units),
      prime: n(r.prime),
      price: n(r.price),
    })),
    moves: (sets[1] || []).map((r) => ({
      no: String(r.no),
      date: day(r.d),
      from: names[String(r.frm || "").trim()] || String(r.frm || ""),
      to: names[String(r.dest || "").trim()] || String(r.dest || ""),
      units: n(r.units),
    })),
  };
  cache.set(code, { at: Date.now(), data });
  return data;
}
