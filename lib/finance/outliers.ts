// Staff and shop outliers: abnormal discount given and abnormal returns. Port of finance-dashboard/tools/refresh_exceptions.ps1.
// Robust median + MAD, no fixed percentage: z = (v - median) / (1.4826 * MAD); "watch" from z 2, "high" from z 3.
// A salesperson or shop with sales under the floor (the larger of Rs 50,000 and the median sales) is left out as too small to judge.

export type PersonSales = { name: string; code: string; store: string; gross: number; discount: number; returns: number; bills: number };
export type ShopSales = { code: string; name: string; gross: number; returns: number };
export type Flag = "ok" | "watch" | "high";

export const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  if (!s.length) return 0;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

export function zScores(values: number[]): { z: number[]; median: number } {
  const med = median(values);
  const mad = median(values.map((v) => Math.abs(v - med)));
  return { z: values.map((v) => (mad <= 0 ? 0 : (v - med) / (1.4826 * mad))), median: med };
}

export const flagOf = (z: number): Flag => (z >= 3 ? "high" : z >= 2 ? "watch" : "ok");
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

export type Exceptions = {
  floor: number;
  people: number;
  medianDiscountPct: number;
  medianReturnPct: number;
  discount: { name: string; store: string; pct: number; z: number; flag: Flag; gross: number }[];
  returns: { name: string; store: string; pct: number; z: number; flag: Flag; gross: number }[];
  shopReturns: { name: string; pct: number; z: number; flag: Flag }[];
  medianShopReturnPct: number;
};

export function buildExceptions(people: PersonSales[], shops: ShopSales[]): Exceptions {
  const floor = Math.max(50000, median(people.map((p) => p.gross)));
  const kept = people.filter((p) => p.gross >= floor);
  const dPct = kept.map((p) => (p.gross + p.discount > 0 ? (p.discount / (p.gross + p.discount)) * 100 : 0));
  const rPct = kept.map((p) => (p.gross > 0 ? (p.returns / p.gross) * 100 : 0));
  const d = zScores(dPct);
  const r = zScores(rPct);
  const rows = kept.map((p, i) => ({ p, dPct: dPct[i], rPct: rPct[i], dz: d.z[i], rz: r.z[i] }));
  const bigShops = shops.filter((s) => s.gross >= floor);
  const sPct = bigShops.map((s) => (s.gross > 0 ? (s.returns / s.gross) * 100 : 0));
  const s = zScores(sPct);
  return {
    floor: Math.round(floor),
    people: kept.length,
    medianDiscountPct: round(d.median, 1),
    medianReturnPct: round(r.median, 1),
    discount: rows.filter((x) => x.dz >= 2).sort((a, b) => b.dz - a.dz).map((x) => ({ name: x.p.name, store: x.p.store, pct: round(x.dPct, 1), z: round(x.dz, 2), flag: flagOf(x.dz), gross: Math.round(x.p.gross) })),
    returns: rows.filter((x) => x.rz >= 2).sort((a, b) => b.rz - a.rz).map((x) => ({ name: x.p.name, store: x.p.store, pct: round(x.rPct, 1), z: round(x.rz, 2), flag: flagOf(x.rz), gross: Math.round(x.p.gross) })),
    shopReturns: bigShops.map((x, i) => ({ name: x.name, pct: round(sPct[i], 1), z: round(s.z[i], 2), flag: flagOf(s.z[i]) })).filter((x) => x.z >= 2).sort((a, b) => b.z - a.z),
    medianShopReturnPct: round(s.median, 1),
  };
}
