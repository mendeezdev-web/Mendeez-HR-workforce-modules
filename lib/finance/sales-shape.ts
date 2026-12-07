// Shapes the per-store and per-category sales rows for the finance Sales screen. Pure functions.
//
// Port of finance-dashboard/tools/refresh_extended.ps1 (stores and categories), with one change the business rules
// require: margin is ex-GST. Retail lines carry their own ex-GST value in GTech (SalesBI.ExclusiveGst, signed, so
// returns net correctly). E-commerce orders (tbl_oe_orders) carry no GST split, so the e-commerce margin is left
// blank with a flag. Nothing is estimated (no division by 1.18).

export const ECOM_LOCATION = "00100010019";

export type StoreRaw = {
  location: unknown;
  name: unknown;
  bills: unknown;
  units: unknown;
  sales: unknown;
  ex_gst: unknown;
  cogs: unknown;
  units_unmatched: unknown;
};

export type CategoryRaw = {
  category: unknown;
  bills: unknown;
  units: unknown;
  sales: unknown;
  retail_sales: unknown;
  retail_ex_gst: unknown;
  retail_cogs: unknown;
};

export type StoreRow = {
  location: string;
  name: string;
  channel: "retail" | "ecom";
  bills: number;
  units: number;
  sales: number;
  share_pct: number;
  atv: number;
  asp: number;
  upt: number;
  /** Ex-GST sales; null for e-commerce (no GST split in the order table). */
  ex_gst: number | null;
  cogs: number;
  gp: number | null;
  gm_pct: number | null;
};

export type CategoryRow = {
  category: string;
  bills: number;
  units: number;
  sales: number;
  share_pct: number;
  cumulative_share_pct: number;
  asp: number;
  tier: "Core" | "Supporting" | "Long tail";
  /** Shop part of the sales, with its ex-GST value, cost and margin. E-commerce is in `sales` only. */
  retail_sales: number;
  retail_ex_gst: number;
  retail_cogs: number;
  retail_gp: number;
  retail_gm_pct: number | null;
};

export type SalesTotals = {
  sales: number;
  bills: number;
  units: number;
  retail_sales: number;
  retail_ex_gst: number;
  retail_cogs: number;
  retail_gp: number;
  retail_gm_pct: number | null;
  ecom_sales: number;
  /** Share of units whose barcode was found in MasterData (cost known). */
  match_pct: number;
};

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function text(value: unknown, fallback: string): string {
  const s = String(value ?? "").trim();
  return s || fallback;
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

function pct(part: number, base: number): number | null {
  return base > 0 ? r2((part / base) * 100) : null;
}

export function shapeStores(raw: StoreRaw[]): { stores: StoreRow[]; totals: SalesTotals } {
  const rows = raw.map((r) => {
    const location = text(r.location, "?");
    const ecom = location === ECOM_LOCATION;
    const sales = num(r.sales);
    const cogs = num(r.cogs);
    const ex = ecom || r.ex_gst == null ? null : num(r.ex_gst);
    return {
      location,
      name: text(r.name, location),
      ecom,
      bills: Math.round(num(r.bills)),
      units: num(r.units),
      sales,
      ex,
      cogs,
      unmatched: num(r.units_unmatched),
    };
  });
  const totalSales = rows.reduce((t, r) => t + r.sales, 0);
  const totalUnits = rows.reduce((t, r) => t + r.units, 0);
  const unmatched = rows.reduce((t, r) => t + r.unmatched, 0);
  const retail = rows.filter((r) => !r.ecom);
  const retailEx = retail.reduce((t, r) => t + (r.ex ?? 0), 0);
  const retailCogs = retail.reduce((t, r) => t + r.cogs, 0);

  const stores: StoreRow[] = rows
    .map((r) => {
      const gp = r.ex == null ? null : r.ex - r.cogs;
      return {
        location: r.location,
        name: r.name,
        channel: r.ecom ? ("ecom" as const) : ("retail" as const),
        bills: r.bills,
        units: Math.round(r.units),
        sales: Math.round(r.sales),
        share_pct: pct(r.sales, totalSales) ?? 0,
        atv: r.bills > 0 ? Math.round(r.sales / r.bills) : 0,
        asp: r.units > 0 ? Math.round(r.sales / r.units) : 0,
        upt: r.bills > 0 ? r2(r.units / r.bills) : 0,
        ex_gst: r.ex == null ? null : Math.round(r.ex),
        cogs: Math.round(r.cogs),
        gp: gp == null ? null : Math.round(gp),
        gm_pct: gp == null || r.ex == null ? null : pct(gp, r.ex),
      };
    })
    .sort((a, b) => b.sales - a.sales);

  const totals: SalesTotals = {
    sales: Math.round(totalSales),
    bills: rows.reduce((t, r) => t + r.bills, 0),
    units: Math.round(totalUnits),
    retail_sales: Math.round(retail.reduce((t, r) => t + r.sales, 0)),
    retail_ex_gst: Math.round(retailEx),
    retail_cogs: Math.round(retailCogs),
    retail_gp: Math.round(retailEx - retailCogs),
    retail_gm_pct: pct(retailEx - retailCogs, retailEx),
    ecom_sales: Math.round(rows.filter((r) => r.ecom).reduce((t, r) => t + r.sales, 0)),
    match_pct: totalUnits > 0 ? r2(((totalUnits - unmatched) / totalUnits) * 100) : 100,
  };
  return { stores, totals };
}

export function shapeCategories(raw: CategoryRaw[]): CategoryRow[] {
  const rows = raw
    .map((r) => ({
      category: text(r.category, "(unmapped)"),
      bills: Math.round(num(r.bills)),
      units: num(r.units),
      sales: num(r.sales),
      retail_sales: num(r.retail_sales),
      retail_ex_gst: num(r.retail_ex_gst),
      retail_cogs: num(r.retail_cogs),
    }))
    .sort((a, b) => b.sales - a.sales);
  const total = rows.reduce((t, r) => t + r.sales, 0);
  let cumulative = 0;
  return rows.map((r) => {
    const share = pct(r.sales, total) ?? 0;
    cumulative += share;
    const gp = r.retail_ex_gst - r.retail_cogs;
    return {
      category: r.category,
      bills: r.bills,
      units: Math.round(r.units),
      sales: Math.round(r.sales),
      share_pct: share,
      cumulative_share_pct: r2(cumulative),
      asp: r.units > 0 ? Math.round(r.sales / r.units) : 0,
      tier: cumulative <= 60 ? "Core" : cumulative <= 90 ? "Supporting" : "Long tail",
      retail_sales: Math.round(r.retail_sales),
      retail_ex_gst: Math.round(r.retail_ex_gst),
      retail_cogs: Math.round(r.retail_cogs),
      retail_gp: Math.round(gp),
      retail_gm_pct: pct(gp, r.retail_ex_gst),
    };
  });
}
