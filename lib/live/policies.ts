import { dbSelect, dbUpsert } from "@/lib/api/db";
import { getPool } from "@/lib/api/gtech";
import { readAppConfig } from "@/lib/live/app-config";
import { loadShopNames, retailExclusion } from "@/lib/live/retail-scope";
import { SHOPS } from "@/lib/shops";

const LIST = SHOPS.map((s) => `'${s.code}'`).join(",");
/** One app_config row per area: `policy_<area>` (see lib/live/app-config-keys.ts). */
const AREAS = ["ecom", "factory", "finance", "hr", "marketing", "outlets", "planning", "retail", "warehouse"] as const;

export type PolicyDoc = {
  id: string;
  title: string;
  status: string;
  rule: string;
  detail: string[];
  gaps: number;
  edited: string;
};

type RawPolicy = { id?: string; title?: string; status?: string; rule?: string; detail?: unknown; gaps?: { answer?: unknown }[] };
type RawFile = { dept?: string; name?: string; policies?: RawPolicy[] };
type EditRow = { id: string; rule: string; at: string };
type Edit = { rule: string; at: string };

/** Saved rule edits by policy id. Throws when the table cannot be read, so a page never shows the old text as current. */
async function edits(): Promise<Record<string, Edit>> {
  const rows = await dbSelect<EditRow>("app_policy_edits");
  const out: Record<string, Edit> = {};
  for (const r of rows) out[r.id] = { rule: r.rule, at: new Date(r.at).toISOString() };
  return out;
}

/** The areas whose `policy_<area>` row is saved. An area with no row is left out. */
export async function policyDepts(): Promise<{ id: string; name: string }[]> {
  const docs = await Promise.all(AREAS.map((area) => readAppConfig<RawFile>(`policy_${area}`).then((file) => ({ area, file }))));
  return docs
    .filter((d): d is { area: (typeof AREAS)[number]; file: RawFile } => Boolean(d.file))
    .map(({ area, file }) => ({ id: area, name: String(file.name || file.dept || area) }));
}

export async function policiesFor(dept: string) {
  if (!(await policyDepts()).some((d) => d.id === dept)) return [];
  const file = await readAppConfig<RawFile>(`policy_${dept}`);
  if (!file) return [];
  const saved = await edits();
  return (file.policies || []).map((p) => {
    const id = String(p.id || "");
    const detail = Array.isArray(p.detail) ? p.detail.map((line) => String(line)).slice(0, 8) : [];
    const gaps = (p.gaps || []).filter((g) => g.answer == null || String(g.answer).trim() === "").length;
    return {
      id,
      title: String(p.title || id),
      status: String(p.status || ""),
      rule: saved[id]?.rule || String(p.rule || ""),
      detail,
      gaps,
      edited: saved[id]?.at || "",
    } satisfies PolicyDoc;
  });
}

export async function savePolicyRule(id: string, rule: string) {
  if (!/^[A-Z0-9-]{3,24}$/.test(id)) throw new Error("bad-id");
  const text = rule.trim().slice(0, 800);
  if (!text) throw new Error("empty");
  await dbUpsert("app_policy_edits", [{ id, rule: text, at: new Date().toISOString() }], "id");
}

export type PolicyCheck = { shop: string; returnsOver: boolean; till: number; bgrade: number; perfumeLow: number };

const checkCache: { at: number; rows: PolicyCheck[] } | null = null;
let checks: { at: number; rows: PolicyCheck[] } | null = checkCache;

function n(v: unknown) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

export async function policyChecks(): Promise<PolicyCheck[]> {
  if (checks && Date.now() - checks.at < 60_000) return checks.rows;
  const db = await getPool();
  const request = db.request();
  request.timeout = 120000;
  const names = await loadShopNames(db);
  const ex = retailExclusion(names);
  const batch = await request.query(`
    SELECT s.Location loc,
      CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.TotalDiscount,0) ELSE 0 END) AS bigint) disc,
      CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.BarcodeDiscount,0) ELSE 0 END) AS bigint) bcd,
      CAST(SUM(CASE WHEN s.NetSale>0 THEN s.NetSale ELSE 0 END) AS bigint) gross
    FROM SalesBI s
    WHERE s.BillDate>=DATEFROMPARTS(YEAR(GETDATE()),MONTH(GETDATE()),1)
      AND s.BillDate<DATEADD(DAY,1,CAST(GETDATE() AS DATE))
      AND s.Location IN (${LIST})${ex}
    GROUP BY s.Location;
    SELECT s.Location loc, CAST(-SUM(s.NetSale) AS bigint) ret
    FROM SalesBI s
    WHERE s.Qty<0
      AND s.BillDate>=DATEFROMPARTS(YEAR(GETDATE()),MONTH(GETDATE()),1)
      AND s.BillDate<DATEADD(DAY,1,CAST(GETDATE() AS DATE))
      AND s.Location IN (${LIST})${ex}
    GROUP BY s.Location;
    SELECT f.Location loc, CAST(SUM(CASE WHEN f.q>0 THEN f.q ELSE 0 END) AS int) units
    FROM (
      SELECT Location, Barcode, (OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) q
      FROM FinishGoodsStockBalance WHERE Location IN (${LIST})
    ) f
    JOIN MasterData m ON m.Barcode=f.Barcode
    WHERE m.DesignNo LIKE '%[0-9]B' OR m.DesignNo LIKE '%REJ%' OR m.Description LIKE '%-B' OR m.Description LIKE '% B'
    GROUP BY f.Location;
    SELECT f.Location loc, COUNT(*) colours
    FROM (
      SELECT Location, Barcode, (OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) q
      FROM FinishGoodsStockBalance WHERE Location IN (${LIST})
    ) f
    JOIN MasterData m ON m.Barcode=f.Barcode
    WHERE m.CategoryName LIKE '%Perfume%' OR m.CategoryName LIKE '%Fragrance%'
    GROUP BY f.Location, m.DesignNo, m.ColorName
    HAVING SUM(f.q)>0 AND SUM(f.q)<=4;
  `);
  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const by = new Map<string, PolicyCheck>();
  for (const shop of SHOPS) by.set(shop.code, { shop: shop.name, returnsOver: false, till: 0, bgrade: 0, perfumeLow: 0 });
  const gross = new Map<string, number>();
  for (const r of sets[0] || []) {
    const row = by.get(String(r.loc));
    if (!row) continue;
    row.till = Math.max(0, n(r.disc) - n(r.bcd));
    gross.set(String(r.loc), n(r.gross));
  }
  for (const r of sets[1] || []) {
    const row = by.get(String(r.loc));
    const g = gross.get(String(r.loc)) || 0;
    if (row && g > 0) row.returnsOver = n(r.ret) / g > 0.05;
  }
  for (const r of sets[2] || []) {
    const row = by.get(String(r.loc));
    if (row) row.bgrade = n(r.units);
  }
  for (const r of sets[3] || []) {
    const row = by.get(String(r.loc));
    if (row) row.perfumeLow += 1;
  }
  const rows = [...by.values()];
  checks = { at: Date.now(), rows };
  return rows;
}
