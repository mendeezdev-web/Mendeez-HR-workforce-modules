// Inventory at cost and months of cover, by category and by location. Pure functions.
//
// Port of the inventory part of finance-dashboard/tools/refresh_extended.ps1 and the Inventory tab
// (finance/index.html renderInventory):
//  - stock = units in hand x MasterData prime cost (by category from StockBarcodeSummary, by location from
//    FinishGoodsStockBalance, as the old feed did);
//  - months of cover = stock at cost / monthly cost of goods sold, never retail sales. Policy: at most 3 months.
// Added: cover is shown on two bases, the last 30 days' cost and the last 90 days' cost per month (smoother across a
// sale or a slow week). A category with stock and no sales has no cover figure; it is flagged, not estimated.

export const COVER_POLICY_MONTHS = 3;

export type InvCategoryRaw = { category: unknown; skus: unknown; units: unknown; value: unknown };
export type InvCogsRaw = { category: unknown; cogs30: unknown; cogs90: unknown };
export type InvLocationRaw = { code: unknown; name: unknown; skus: unknown; units: unknown; value: unknown };

export type InvCategory = {
  category: string;
  skus: number;
  units: number;
  value: number;
  share_pct: number;
  cogs30: number;
  cogs90_per_month: number;
  cover30: number | null;
  cover90: number | null;
  over_policy: boolean;
  no_sales: boolean;
};

export type InvLocation = { code: string; name: string; skus: number; units: number; value: number; share_pct: number };

export type Inventory = {
  total: { skus: number; units: number; value: number; cogs30: number; cogs90_per_month: number; cover30: number | null; cover90: number | null };
  categories: InvCategory[];
  locations: InvLocation[];
  locations_total: number;
};

function num(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function name(v: unknown, fallback: string) {
  return String(v ?? "").trim() || fallback;
}
function one(n: number) {
  return Math.round(n * 10) / 10;
}
function cover(value: number, monthly: number) {
  return monthly > 0 ? one(value / monthly) : null;
}

export function shapeInventory(cats: InvCategoryRaw[], cogs: InvCogsRaw[], locs: InvLocationRaw[], totalSkus: number): Inventory {
  const cogsBy = new Map(cogs.map((c) => [name(c.category, "(unmapped)"), { c30: num(c.cogs30), c90: num(c.cogs90) }]));
  const totalValue = cats.reduce((t, c) => t + num(c.value), 0);
  const categories = cats
    .map((c) => {
      const category = name(c.category, "(unmapped)");
      const value = Math.round(num(c.value));
      const k = cogsBy.get(category) ?? { c30: 0, c90: 0 };
      const c30 = cover(value, k.c30);
      const c90 = cover(value, k.c90 / 3);
      return {
        category,
        skus: Math.round(num(c.skus)),
        units: Math.round(num(c.units)),
        value,
        share_pct: totalValue > 0 ? Math.round((value / totalValue) * 1000) / 10 : 0,
        cogs30: Math.round(k.c30),
        cogs90_per_month: Math.round(k.c90 / 3),
        cover30: c30,
        cover90: c90,
        over_policy: (c30 ?? c90 ?? Infinity) > COVER_POLICY_MONTHS && value > 0,
        no_sales: value > 0 && k.c90 <= 0,
      };
    })
    .sort((a, b) => b.value - a.value);

  // Cost of goods sold in categories with no stock still counts toward the company's monthly cost.
  const cogs30 = cogs.reduce((t, c) => t + num(c.cogs30), 0);
  const cogs90 = cogs.reduce((t, c) => t + num(c.cogs90), 0);
  const locValue = locs.reduce((t, l) => t + num(l.value), 0);
  const locations = locs
    .map((l) => {
      const code = name(l.code, "?");
      const value = Math.round(num(l.value));
      return {
        code,
        name: name(l.name, code),
        skus: Math.round(num(l.skus)),
        units: Math.round(num(l.units)),
        value,
        share_pct: locValue > 0 ? Math.round((value / locValue) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.value - a.value);

  return {
    total: {
      skus: totalSkus,
      units: categories.reduce((t, c) => t + c.units, 0),
      value: Math.round(totalValue),
      cogs30: Math.round(cogs30),
      cogs90_per_month: Math.round(cogs90 / 3),
      cover30: cover(totalValue, cogs30),
      cover90: cover(totalValue, cogs90 / 3),
    },
    categories,
    locations,
    locations_total: Math.round(locValue),
  };
}
