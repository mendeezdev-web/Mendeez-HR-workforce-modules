import { deskState, type Outcome } from "@/lib/records/ecom-desk";
import { shopifyGraph } from "@/lib/api/shopify";

const FRESH_MS = 60_000;
const CITIES = ["hyderabad", "peshawar", "quetta", "sukkur", "larkana", "mardan", "dera ghazi khan", "rahim yar khan"];

export type OpsOrder = {
  name: string;
  at: string;
  ageHours: number;
  city: string;
  /** delivery name and phone from the Shopify order, for the desk that calls the customer */
  contact: string;
  phone: string;
  total: number;
  cod: boolean;
  fulfillment: string;
  financial: string;
  items: string;
  qty: number;
  flags: string[];
  outcome: Outcome | "";
};

type Node = {
  name: string;
  createdAt: string;
  cancelledAt: string | null;
  sourceName: string | null;
  displayFulfillmentStatus: string;
  displayFinancialStatus: string;
  paymentGatewayNames: string[];
  shippingAddress: { city?: string | null; name?: string | null; phone?: string | null } | null;
  totalPriceSet: { shopMoney: { amount: string } };
  lineItems: { nodes: { name: string; quantity: number; sku: string | null }[] };
};

let cache: { at: number; open: OpsOrder[]; refunds: OpsOrder[] } | null = null;

function n(v: string) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}
function cod(gates: string[]) {
  return gates.some((g) => /cash on delivery|\bcod\b/i.test(g));
}
function ageHours(iso: string) {
  return Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 3600e3));
}

async function pages(query: string, limit: number) {
  const out: Node[] = [];
  let cur: string | null = null;
  for (let i = 0; i < 4 && out.length < limit; i++) {
    const data: { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: Node[] } } = await shopifyGraph(
      `query($cur:String){ orders(first:50, after:$cur, sortKey:CREATED_AT, reverse:true, query:${JSON.stringify(query)}){ pageInfo{ hasNextPage endCursor } nodes{
        name createdAt cancelledAt sourceName displayFulfillmentStatus displayFinancialStatus paymentGatewayNames
        shippingAddress{ city name phone } totalPriceSet{ shopMoney{ amount } }
        lineItems(first:8){ nodes{ name quantity sku } }
      } } }`,
      { cur },
    );
    for (const node of data.orders.nodes) {
      if ((node.sourceName || "") === "shopify_draft_order") continue;
      out.push(node);
    }
    if (!data.orders.pageInfo.hasNextPage) break;
    cur = data.orders.pageInfo.endCursor;
  }
  return out;
}

function shape(node: Node, outcomes: Record<string, { s: Outcome }>): OpsOrder {
  const qty = node.lineItems.nodes.reduce((s, i) => s + i.quantity, 0);
  const total = n(node.totalPriceSet.shopMoney.amount);
  const city = node.shippingAddress?.city || "";
  const flags: string[] = [];
  if (city && CITIES.some((c) => city.toLowerCase().includes(c))) flags.push("High-return city");
  if (total >= 10000 || qty >= 5) flags.push("Big order");
  return {
    name: node.name,
    at: node.createdAt.slice(0, 16).replace("T", " "),
    ageHours: ageHours(node.createdAt),
    city,
    contact: (node.shippingAddress?.name || "").trim().slice(0, 60),
    phone: (node.shippingAddress?.phone || "").trim().slice(0, 20),
    total,
    cod: cod(node.paymentGatewayNames || []),
    fulfillment: node.displayFulfillmentStatus,
    financial: node.displayFinancialStatus,
    items: node.lineItems.nodes.map((i) => `${i.quantity}× ${i.name}`).join(", "),
    qty,
    flags,
    outcome: outcomes[node.name]?.s || "",
  };
}

export function postexConfigured() {
  return Boolean(process.env.POSTEX_API_TOKEN?.trim());
}

export async function getEcomOps() {
  const desk = await deskState();
  if (!cache || Date.now() - cache.at >= FRESH_MS) {
    const since = new Date(Date.now() - 21 * 864e5).toISOString().slice(0, 10);
    const [openNodes, refundNodes] = await Promise.all([
      pages("test:false fulfillment_status:unfulfilled status:open", 150),
      pages(`test:false (financial_status:refunded OR financial_status:partially_refunded) created_at:>=${since}`, 80),
    ]);
    cache = { at: Date.now(), open: openNodes.filter((o) => !o.cancelledAt).map((o) => shape(o, {})), refunds: refundNodes.map((o) => shape(o, {})) };
  }
  const outcomes = desk.outcomes;
  const apply = (rows: OpsOrder[]) => rows.map((o) => ({ ...o, outcome: outcomes[o.name]?.s || "" }));
  const open = apply(cache.open);
  const final = new Set(["confirmed", "cancel", "fake"]);
  return {
    generated: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
    postex: postexConfigured(),
    confirm: open.filter((o) => o.cod && o.ageHours <= 7 * 24 && !final.has(o.outcome)),
    dispatch: open.filter((o) => o.ageHours > 24 && o.outcome !== "cancel" && o.outcome !== "fake"),
    stop: open.filter((o) => o.outcome === "cancel" || o.outcome === "fake"),
    refunds: apply(cache.refunds),
    cod: open.filter((o) => o.cod && /PENDING|AUTHORIZED|PARTIALLY/i.test(o.financial) && o.ageHours > 5 * 24 && /FULFILLED|PARTIAL/i.test(o.fulfillment)),
    issues: desk.issues.filter((i) => i.open),
  };
}

export function clearEcomOps() {
  cache = null;
}
