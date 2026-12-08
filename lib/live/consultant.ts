import { pktToday } from "@/lib/services/dates";
import { listApprovals } from "@/lib/records/approvals";
import { listComplaints } from "@/lib/records/complaints";
import { listDemands } from "@/lib/records/demands";
import { listTasks } from "@/lib/records/tasks";
import { getPool } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { loadShopNames, retailExclusion } from "@/lib/live/retail-scope";
import { SHOPS } from "@/lib/shops";

const FRESH_MS = 60_000;
const LIST = SHOPS.map((s) => `'${s.code}'`).join(",");
const SELL = `
  AND ISNULL(m.NotforSale,0)=0
  AND ISNULL(m.CoBrandName,'')<>'Shopping Bags'
  AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Hangers','Packaging','Papper Bags','Fixture','Fixtures','Mannequin','Display','Carry Bag','Stationery')
  AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa')
  AND m.DesignNo NOT LIKE '%REJ%' AND m.DesignNo NOT LIKE '%[0-9]B'`;

export type LeakRow = { name: string; discount: number; returns: number };
export type DeadRow = { shop: string; design: string; colour: string; units: number; prime: number };
export type WorkRow = { kind: string; title: string; since: string };

function n(v: unknown) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

export async function consultantWork(): Promise<WorkRow[]> {
  const now = Date.now();
  const week = 7 * 86400000;
  const rows: WorkRow[] = [];
  const today = new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10);
  for (const t of await listTasks()) {
    if (t.status === "done") continue;
    const overdue = Boolean(t.due) && t.due < today;
    if (t.status !== "blocked" && !overdue) continue;
    rows.push({ kind: t.status === "blocked" ? "Blocked task" : "Overdue task", title: `${t.team} · ${t.title}`, since: t.due || t.at.slice(0, 10) });
  }
  for (const a of await listApprovals()) {
    if (a.status !== "pending") continue;
    if (now - Date.parse(a.raisedAt) < week) continue;
    rows.push({ kind: "Approval", title: a.title, since: a.raisedAt.slice(0, 10) });
  }
  for (const d of await listDemands()) {
    if (d.status === "received" || d.status === "declined") continue;
    rows.push({ kind: "Shop demand", title: `${d.shopName} · ${d.what}`, since: String(d.created_at || "").slice(0, 10) });
  }
  for (const c of await listComplaints()) {
    if (c.status !== "open") continue;
    rows.push({ kind: "Complaint", title: `${c.shop} · ${c.item}`, since: String(c.created_at || "").slice(0, 10) });
  }
  return rows.slice(0, 40);
}

export async function getConsultantOps() {
  return cached(`consultant:ops:${pktToday()}`, FRESH_MS / 1000, buildOps, SERVE_STALE);
}

async function buildOps(): Promise<{ at: number; leak: LeakRow[]; dead: DeadRow[] }> {
  const db = await getPool();
  const request = db.request();
  request.timeout = 120000;
  const names = await loadShopNames(db);
  const ex = retailExclusion(names);
  const batch = await request.query(`
    SELECT s.Location loc,
      CAST(SUM(CASE WHEN s.Qty>0 THEN ISNULL(s.TotalDiscount,0) ELSE 0 END) AS bigint) disc
    FROM SalesBI s
    WHERE s.BillDate>=DATEADD(DAY,-30,CAST(GETDATE() AS DATE))
      AND s.BillDate<DATEADD(DAY,1,CAST(GETDATE() AS DATE))
      AND s.Location IN (${LIST})${ex}
    GROUP BY s.Location;
    SELECT s.Location loc, CAST(-SUM(s.NetSale) AS bigint) ret
    FROM SalesBI s
    WHERE s.Qty<0
      AND s.BillDate>=DATEADD(DAY,-30,CAST(GETDATE() AS DATE))
      AND s.BillDate<DATEADD(DAY,1,CAST(GETDATE() AS DATE))
      AND s.Location IN (${LIST})${ex}
    GROUP BY s.Location;
    SELECT TOP 40 f.Location loc, m.DesignNo design, ISNULL(m.ColorName,'') colour,
      CAST(SUM(f.q) AS int) units,
      CAST(SUM(CASE WHEN f.q>0 THEN f.q*ISNULL(m.PrimeCost,0) ELSE 0 END) AS bigint) prime
    FROM (
      SELECT Location, Barcode, (OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) q
      FROM FinishGoodsStockBalance WHERE Location IN (${LIST})
    ) f
    JOIN MasterData m ON m.Barcode=f.Barcode
    WHERE ISNULL(m.DesignNo,'')<>'' ${SELL}
      AND NOT EXISTS (
        SELECT 1 FROM SalesBI s
        WHERE s.Location=f.Location AND s.Barcode=f.Barcode AND s.Qty>0
          AND s.BillDate>=DATEADD(DAY,-90,CAST(GETDATE() AS DATE))${ex}
      )
    GROUP BY f.Location, m.DesignNo, m.ColorName
    HAVING SUM(f.q)>0
    ORDER BY SUM(CASE WHEN f.q>0 THEN f.q*ISNULL(m.PrimeCost,0) ELSE 0 END) DESC;
  `);
  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const by = new Map<string, LeakRow>();
  for (const shop of SHOPS) by.set(shop.code, { name: shop.name, discount: 0, returns: 0 });
  for (const r of sets[0] || []) {
    const row = by.get(String(r.loc));
    if (row) row.discount = n(r.disc);
  }
  for (const r of sets[1] || []) {
    const row = by.get(String(r.loc));
    if (row) row.returns = n(r.ret);
  }
  const dead = (sets[2] || []).map((r) => ({
    shop: names[String(r.loc || "").trim()] || String(r.loc || ""),
    design: String(r.design || "").trim(),
    colour: String(r.colour || "").trim(),
    units: n(r.units),
    prime: n(r.prime),
  }));
  return { at: Date.now(), leak: [...by.values()], dead };
}
