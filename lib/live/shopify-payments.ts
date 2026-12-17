// Which Shopify orders were cash on delivery, and what each was worth, since the courier files began (Dec 2024). Courier
// money needs it: a prepaid order a courier delivered collected no cash, so it is never owed. Read month by month, four
// months at a time, and saved with the other heavy feeds; the schedule keeps it fresh.
import { FEED_FROM } from "@/lib/constants";
import { shopifyGraph } from "@/lib/api/shopify";
import { cached } from "@/lib/services/cache";
import { addDays, pktToday } from "@/lib/services/dates";
import { SERVE_STALE } from "@/lib/constants";
import { ordOf } from "@/lib/courier-money";

/** [cod 1/0, total, paid 1/0, cancelled 1/0, delivered 1/0, failed 1/0] per order, keyed MND-123456. */
export type ShopifyPayments = { at: number; from: string; orders: Record<string, [number, number, number, number, number, number]> };

type Node = { fulfillments: { displayStatus: string | null }[] | null; name: string; cancelledAt: string | null; displayFinancialStatus: string | null; totalPriceSet: { shopMoney: { amount: string } | null } | null; paymentGatewayNames: string[] | null };
const isCod = (g: string[] | null) => (g || []).some((x) => /cash on delivery|\bcod\b/i.test(x));

async function readRange(from: string, to: string, into: ShopifyPayments["orders"]) {
  let cursor: string | null = null;
  for (let page = 0; page < 80; page++) {
    const data: { orders: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: Node[] } } = await shopifyGraph(
      `query($cur:String){ orders(first:250, after:$cur, sortKey:CREATED_AT, query:${JSON.stringify(`created_at:>=${from} created_at:<${to}`)}){ pageInfo{ hasNextPage endCursor } nodes{ name cancelledAt fulfillments{ displayStatus } displayFinancialStatus totalPriceSet{shopMoney{amount}} paymentGatewayNames } } }`,
      { cur: cursor },
    );
    for (const o of data.orders.nodes) {
      const k = ordOf(o.name);
      if (!k) continue;
      const ff = (o.fulfillments || []).map((f) => String(f.displayStatus || ""));
      into[k] = [
        isCod(o.paymentGatewayNames) ? 1 : 0, Math.round(Number(o.totalPriceSet?.shopMoney?.amount) || 0), /^(PAID|PARTIALLY_REFUNDED|REFUNDED)$/.test(o.displayFinancialStatus || "") ? 1 : 0, o.cancelledAt ? 1 : 0,
        ff.some((x) => /DELIVERED/.test(x) && !/NOT_DELIVERED/.test(x)) ? 1 : 0, ff.length && ff.every((x) => /NOT_DELIVERED|FAILURE/.test(x)) ? 1 : 0,
      ];
    }
    if (!data.orders.pageInfo.hasNextPage) return;
    cursor = data.orders.pageInfo.endCursor;
  }
  throw new Error(`Shopify orders ${from} to ${to} ran past 80 pages`);
}

async function build(): Promise<ShopifyPayments> {
  const today = pktToday();
  const months: [string, string][] = [];
  for (let m = FEED_FROM.slice(0, 7) + "-01"; m <= today; ) {
    const [y, mo] = m.split("-").map(Number);
    const next = mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, "0")}-01`;
    months.push([m, next > addDays(today, 1) ? addDays(today, 1) : next]);
    m = next;
  }
  const orders: ShopifyPayments["orders"] = {};
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < months.length) {
      const [a, b] = months[i++];
      await readRange(a, b, orders);
    }
  }));
  return { at: Date.now(), from: FEED_FROM, orders };
}

/** null when Shopify is not set up or could not be read: the caller says so instead of guessing. */
export async function getShopifyPayments(): Promise<ShopifyPayments | null> {
  try {
    return await cached("shopify:payments", 6 * 3600, build, SERVE_STALE);
  } catch {
    return null;
  }
}
