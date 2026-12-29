// The one place that says what every ads-performance figure means and how it is worked out. The Overview, the Cockpit,
// the scoreboard, the trend and the new-customer ceiling all call these functions, and the page prints FIGURES, so the
// words and the sums cannot drift apart. No server imports: safe to read anywhere.
//
// Two different units are used, and they must never be compared with each other:
//   ROAS = rupees of SALES per rupee of ads.   Break-even is 1 ÷ margin (about 1.8 at a 55% margin).
//   POAS = rupees of PROFIT per rupee of ads.  Break-even is always exactly 1.
// The old cockpit compared delivered POAS (a profit figure) with break-even ROAS × 1.3 (a sales figure). That asked for
// about 2.35 where 1.3 was meant, so it called a healthy month a loss-making one. Here each side stays in its own unit.

export type AdFigure = { key: string; label: string; meaning: string };

export const FIGURES: AdFigure[] = [
  { key: "revenue", label: "Shopify revenue", meaning: "Gross sales less discounts, plus delivery charges, on the day the order was placed. Before returns." },
  { key: "product_sales", label: "Product sales", meaning: "Gross sales less discounts. No delivery charges, before returns. Every profit figure starts from this." },
  { key: "spend", label: "Ad spend", meaning: "What the ad platforms charged, in rupees. An account in another currency is converted at one rate, the same everywhere; if there is no rate the channel is left out and named." },
  { key: "platform_revenue", label: "Platform revenue and orders", meaning: "What each platform says its ads sold. Platforms can claim the same order, so they add up to more than the shop took." },
  { key: "last_click", label: "Shopify last click", meaning: "Shopify revenue by the visit that brought the order. Google includes unpaid search." },
  { key: "blended_roas", label: "Blended ROAS", meaning: "Shopify revenue ÷ ad spend of every channel with figures. All sales count, not only sales from ads." },
  { key: "margin", label: "Margin", meaning: "(Online net sale − product cost) ÷ online net sale, last 90 days, from GTech. Couriers, COD fees and overheads are not taken off, so it is an upper limit." },
  { key: "delivered", label: "Delivered share", meaning: "The share of shipped online orders that couriers did not bring back, from orders old enough to have settled." },
  { key: "delivered_roas", label: "Delivered ROAS", meaning: "Product sales × delivered share ÷ ad spend." },
  { key: "break_even_roas", label: "Break-even ROAS", meaning: "1 ÷ margin. The delivered ROAS at which product profit only just pays for the ads. Compare it with delivered ROAS, never with POAS." },
  { key: "delivered_poas", label: "Profit per Rs 1 of ads (delivered POAS)", meaning: "Product sales × delivered share × margin ÷ ad spend. Break-even is 1.00." },
  { key: "target_poas", label: "Target profit per Rs 1", meaning: "1 + the safety buffer set in E-com targets (30% gives 1.30)." },
  { key: "profit_after_ads", label: "Profit after ads", meaning: "Product sales × delivered share × margin − ad spend." },
  { key: "ceiling", label: "New-customer ceiling", meaning: "Average first order × margin: the most an ad may cost per delivered new customer before the first order loses money. Up to 50% over is marked watch." },
];

export type Num = number | null | undefined;
const ok = (...v: Num[]): boolean => v.every((n) => n != null && Number.isFinite(n));

/** 1 ÷ margin. A sales-per-rupee figure: compare it with delivered ROAS only. */
export function breakEvenRoas(marginPct: Num): number | null {
  return ok(marginPct) && marginPct! > 0 ? 100 / marginPct! : null;
}

export function deliveredRoas(productSales: Num, spend: Num, deliveredShare: Num): number | null {
  return ok(productSales, spend, deliveredShare) && spend! > 0 ? (productSales! * deliveredShare!) / spend! : null;
}

/** Profit per rupee of ads. A profit-per-rupee figure: break-even is 1. */
export function deliveredPoas(productSales: Num, spend: Num, deliveredShare: Num, marginPct: Num): number | null {
  const roas = deliveredRoas(productSales, spend, deliveredShare);
  return roas != null && ok(marginPct) ? (roas * marginPct!) / 100 : null;
}

export const BREAK_EVEN_POAS = 1;

export function targetPoas(bufferPct: Num): number | null {
  return ok(bufferPct) ? BREAK_EVEN_POAS * (1 + bufferPct! / 100) : null;
}

export function profitAfterAds(productSales: Num, spend: Num, deliveredShare: Num, marginPct: Num): number | null {
  return ok(productSales, spend, deliveredShare, marginPct) ? (productSales! * deliveredShare! * marginPct!) / 100 - spend! : null;
}

export function newCustomerCeiling(firstOrderAvg: Num, marginPct: Num): number | null {
  return ok(firstOrderAvg, marginPct) && marginPct! > 0 ? (firstOrderAvg! * marginPct!) / 100 : null;
}

export const CEILING_WATCH = 1.5;
/** Fewer new customers than this is too few to judge a cost by. */
export const MIN_NEW_CUSTOMERS = 10;

export function ceilingStatus(costPerDeliveredNew: Num, newCustomers: number, ceiling: Num): "good" | "watch" | "over" | "low_n" | null {
  if (newCustomers < MIN_NEW_CUSTOMERS) return "low_n";
  if (!ok(costPerDeliveredNew, ceiling)) return null;
  return costPerDeliveredNew! <= ceiling! ? "good" : costPerDeliveredNew! <= ceiling! * CEILING_WATCH ? "watch" : "over";
}
