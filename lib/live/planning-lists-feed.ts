import { getPool, gtechBatch } from "@/lib/api/gtech";

/**
 * Live planning lists - the per-SKU half of finance-dashboard/tools/refresh_planning.ps1 (stages
 * [2/6] .. [6/6] and [recent transfers]), which wrote them into data/planning_bootstrap.json.
 *
 * The shared base is the (shop, SKU) state: current stock from FinishGoodsStockBalance, NET velocity
 * from SalesBI (all rows, so free B2G1 units and returns count - the 2026-07-03 audit), the 30-day
 * and 60-day rates, and MasterData for design / category / prime cost. Every list below is a group
 * over that same state, exactly as the script grouped it.
 */

const FRESH_MS = 5 * 60_000;

type Raw = Record<string, unknown>;

export type PlanningStateRow = {
  loc: string;
  barcode: string;
  current_stock: number;
  units_30d: number;
  units_60d: number;
  revenue_30d: number;
  design_no: string;
  design_desc: string;
  category: string;
  item_name: string;
  color: string;
  size: string;
  prime_cost: number;
};

export type RestockRow = {
  barcode: string;
  design_no: string;
  design_desc: string;
  category: string;
  network_stock: number;
  network_units_30d: number;
  days_of_supply: number;
  shop_count: number;
};

export type SlowRow = {
  barcode: string;
  design_no: string;
  design_desc: string;
  category: string;
  network_stock: number;
  network_units_30d: number;
  stock_value_pkr: number;
  shop_count: number;
};

export type TransferRow = {
  issue_no: string;
  issue_date: string;
  from_name: string;
  to_name: string;
  category: string;
  design_no: string;
  barcode: string;
  qty: number;
};

export type PlanningLists = {
  generated: string;
  state: PlanningStateRow[];
  restock: RestockRow[];
  slow: SlowRow[];
  transfers: TransferRow[];
};

let cache: { at: number; feed: PlanningLists } | null = null;

function text(value: unknown, max = 200) {
  if (value == null) return "";
  return String(value).replace(/\s+/g, " ").trim().slice(0, max);
}

function n(value: unknown) {
  const x = Number(value);
  return Number.isFinite(x) ? x : 0;
}

function day(value: unknown) {
  if (value == null || value === "") return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function pktStamp() {
  const iso = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

/** days of supply at the 30-day rate; no sales means effectively never runs out */
export function dos(stock: number, units30: number) {
  if (units30 <= 0) return 999;
  return Math.round((stock * 30) / units30);
}

async function build(): Promise<PlanningLists> {
  await getPool();
  const [stateRows, transferRows] = await gtechBatch(
    `
WITH stock AS (
  SELECT Location, Barcode,
    CAST(OpQty + PurQty + StockIn + Adjustment - NetSales - StockOut - Hold AS float) AS current_stock
  FROM FinishGoodsStockBalance
),
sales AS (
  SELECT Location, Barcode,
    CAST(SUM(CASE WHEN BillDate >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) THEN Qty ELSE 0 END) AS float) AS units_30d,
    CAST(SUM(Qty) AS float) AS units_60d,
    CAST(SUM(CASE WHEN BillDate >= DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) THEN NetSale ELSE 0 END) AS float) AS revenue_30d
  FROM SalesBI
  WHERE BillDate >= DATEADD(DAY, -60, CAST(GETDATE() AS DATE))
  GROUP BY Location, Barcode
)
SELECT
  COALESCE(s.Location, sd.Location) AS loc,
  COALESCE(s.Barcode, sd.Barcode) AS barcode,
  ISNULL(s.current_stock, 0) AS current_stock,
  ISNULL(sd.units_30d, 0) AS units_30d,
  ISNULL(sd.units_60d, 0) AS units_60d,
  ISNULL(sd.revenue_30d, 0) AS revenue_30d,
  ISNULL(m.DesignNo, '') AS design_no,
  ISNULL(m.DesignDesc, '') AS design_desc,
  ISNULL(m.CategoryName, '') AS category,
  ISNULL(m.ItemName, '') AS item_name,
  ISNULL(m.ColorName, '') AS color,
  ISNULL(m.Sizes, '') AS size,
  ISNULL(m.PrimeCost, 0) AS prime_cost
FROM stock s
FULL OUTER JOIN sales sd ON s.Location = sd.Location AND s.Barcode = sd.Barcode
LEFT JOIN MasterData m ON COALESCE(s.Barcode, sd.Barcode) = m.Barcode
WHERE (ISNULL(s.current_stock, 0) > 0 OR ISNULL(sd.units_60d, 0) > 0);

SELECT TOP 50
  IssueNo AS issue_no, IssueDate AS issue_date,
  LocationFrm AS from_code, LocationFromName AS from_name,
  LocationToName AS to_name,
  Category AS category, DesignNo AS design_no, BarCode AS barcode,
  Qty AS qty,
  ISNULL(Description, '') AS description
FROM TransferIssue
ORDER BY IssueDate DESC, IssueNo DESC;
`,
    180_000,
  );

  const state: PlanningStateRow[] = (stateRows || []).map((row: Raw) => ({
    loc: text(row.loc),
    barcode: text(row.barcode, 30),
    current_stock: n(row.current_stock),
    units_30d: n(row.units_30d),
    units_60d: n(row.units_60d),
    revenue_30d: n(row.revenue_30d),
    design_no: text(row.design_no, 40),
    design_desc: text(row.design_desc, 120),
    category: text(row.category, 60),
    item_name: text(row.item_name, 120),
    color: text(row.color, 60),
    size: text(row.size, 30),
    prime_cost: n(row.prime_cost),
  }));

  /* ---- one row per barcode, the way stage [5/6] and [6/6] grouped the state ---- */
  const bySku = new Map<string, PlanningStateRow[]>();
  for (const row of state) {
    if (!row.barcode) continue;
    const list = bySku.get(row.barcode) || [];
    list.push(row);
    bySku.set(row.barcode, list);
  }

  const restock: RestockRow[] = [];
  const slow: SlowRow[] = [];
  for (const [barcode, rows] of bySku) {
    const head = rows[0];
    const stock = rows.reduce((sum, row) => sum + row.current_stock, 0);
    const sold30 = rows.reduce((sum, row) => sum + row.units_30d, 0);

    // restock: meaningful velocity, under 30 days of network supply
    if (sold30 >= 5) {
      const days = dos(stock, sold30);
      if (days < 30) {
        restock.push({
          barcode,
          design_no: head.design_no,
          design_desc: head.design_desc,
          category: head.category,
          network_stock: Math.round(stock),
          network_units_30d: Math.round(sold30),
          days_of_supply: days,
          shop_count: rows.length,
        });
      }
    }

    // slow movers by the value they tie up: over 30 pieces, 2 or fewer sold a month
    if (stock > 30 && sold30 <= 2 && head.prime_cost > 0) {
      slow.push({
        barcode,
        design_no: head.design_no,
        design_desc: head.design_desc,
        category: head.category,
        network_stock: Math.round(stock),
        network_units_30d: Math.round(sold30),
        stock_value_pkr: Math.round(stock * head.prime_cost),
        shop_count: rows.length,
      });
    }
  }
  restock.sort((a, b) => a.days_of_supply - b.days_of_supply || a.design_no.localeCompare(b.design_no));
  slow.sort((a, b) => b.stock_value_pkr - a.stock_value_pkr || a.design_no.localeCompare(b.design_no));

  const transfers: TransferRow[] = (transferRows || []).map((row: Raw) => ({
    issue_no: text(row.issue_no, 40),
    issue_date: day(row.issue_date),
    from_name: text(row.from_name, 60),
    to_name: text(row.to_name, 60),
    category: text(row.category, 60),
    design_no: text(row.design_no, 40),
    barcode: text(row.barcode, 30),
    qty: Math.round(n(row.qty)),
  }));

  return {
    generated: pktStamp(),
    state,
    restock: restock.slice(0, 50),
    slow: slow.slice(0, 50),
    transfers,
  };
}

export async function getPlanningLists(): Promise<PlanningLists> {
  if (!cache || Date.now() - cache.at >= FRESH_MS) cache = { at: Date.now(), feed: await build() };
  return cache.feed;
}

export async function getNetworkRestock() {
  const feed = await getPlanningLists();
  return { generated: feed.generated, rows: feed.restock };
}

export async function getSlowMovers() {
  const feed = await getPlanningLists();
  return { generated: feed.generated, rows: feed.slow };
}

export async function getRecentTransfers() {
  const feed = await getPlanningLists();
  return { generated: feed.generated, rows: feed.transfers };
}
