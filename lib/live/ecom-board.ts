// E-com Ops board: the "Do this now" clocks, every work card with the full list of orders behind its number, and the
// courier cards. Port of finance-dashboard api/_lib/ecomops.js + api/ecomops/board.js (origin/main, 2026-12-02 clocks).
//
// Why a port and not the old files: the old board read data/ecom_ops_orders.json, ecom_ops_postex.json and
// courier_shipments.json, written by hourly scripts. When a script did not run, the courier cards showed old numbers next
// to live Shopify orders (the "sync issue"). Here every input is read live, on the server, when the board is built:
//   - Shopify orders of the last 60 days (kept in memory; after the first pull only orders updated since are re-read).
//     The work cards use the last 35 days, like the old desk; the courier cards use all 60.
//   - PostEx (lib/live/ecom-postex-desk.ts): every parcel booked in the window, step history and payment state.
//   - GTech tblGoodsDeliveryMst: e-com dispatches (any courier) and posted sales returns, last 60 days.
//   - Network stock by barcode (lib/live/stock-lookup-feed.ts) for "item out of stock".
//   - The desk's own call outcomes (app_ecom_outcomes).
// Read-only everywhere. The delivery name and phone are read for the desk that calls the customer (no address); the
// saved copy of the board (app_feed_cache) is readable only with the service key.
import { gtechBatch, dbConfigured } from "@/lib/api/gtech";
import { shopifyConfigured, shopifyGraph } from "@/lib/api/shopify";
import { cached } from "@/lib/services/cache";
import { deskState, type Outcome } from "@/lib/records/ecom-desk";
import { getStockLookup } from "./stock-lookup-feed";
import {
  detailProgress,
  historyOf,
  payOf,
  postexDeskConfigured,
  pxTime,
  PX_ACTIVE,
  readDeskPostex,
  refreshDetails,
  type DeskParcel,
  type PxHistory,
} from "./ecom-postex-desk";

const DAY = 864e5;
const HOUR = 3600e3;
const STORE_DAYS = 60; // Shopify, PostEx and GTech window (courier cards)
const BOARD_DAYS = 35; // orders the work cards look at (old desk: 35 days)
const STORE_REFRESH_MS = 2 * 60_000;
// the first build waits for the per-parcel PostEx reads (about 3,000 payment states take ~30 s); with 8 s the money
// tiles showed Rs 0 "owed" until a later build, and on Vercel the rest never ran. The page itself waits 25 s and the
// build goes on behind it.
const DETAIL_WAIT_MS = 60_000;

// Thresholds and clocks: DEFAULT_CONFIG of the old desk (Ata 2026-11-25 and 2026-12-02).
export const CFG = {
  confirm_window_days: 7,
  late_dispatch_hours: 24,
  stuck_transit_days: 5,
  return_not_posted_days: 15,
  cod_owed_days: 5,
  big_order_rs: 10000,
  big_order_qty: 5,
  high_return_cities: ["Hyderabad", "Peshawar", "Quetta", "Sukkur", "Larkana", "Mardan", "Dera Ghazi Khan", "Rahim Yar Khan"],
  paid_social: /facebook|instagram|\bfb\b|\big\b|meta|tiktok|snapchat/i,
  confirm_hours: 12,
  book_hours: 24,
  pickup_hours: 24,
  rescue_call_hours: 2,
  failed_call_hours: 24,
  hub_call_hours: 24,
  return_back_days: 5,
  return_post_hours: 48,
};

export const CARDS = [
  ["to_confirm", "To confirm (cash on delivery)", "Call or WhatsApp before XStak dispatches. First orders, ad orders and high-return cities first."],
  ["to_book", "Confirmed - book with PostEx", "Confirmed (or paid online) and not booked yet. Book within 24 hours of the order: late bookings come back far more often."],
  ["cancel_not_done", "Customer cancelled - stop it in XStak", "Marked cancel / do not ship here but still open in Shopify. Cancel it in XStak before it ships."],
  ["no_stock", "Open orders with an item out of stock", "The network shows zero for at least one item. Offer another size or colour, or cancel."],
  ["late_dispatch", "Not dispatched after 24 hours", "Chase XStak or the picking shop."],
  ["not_handed", "PostEx slip made, parcel not picked up", "Booked in PostEx over a day ago but PostEx has not collected it. Check the shop or rider pickup."],
  ["rescue", "Rescue now: delivery failed, return not started", "PostEx tried once and will send it back within hours. Call the customer now, then ask PostEx to re-attempt."],
  ["out_today", "Out for delivery today", "On the van or waiting at the city hub. Call risky customers (first order, ad orders, high-return cities) before the rider arrives."],
  ["hub_wait", "Waiting at the city hub over 24 hours", "PostEx has not taken it out for delivery. Call the customer to confirm, chase PostEx."],
  ["failed", "Failed delivery attempt (PostEx: Attempted)", "Call the customer today, then ask PostEx to re-attempt or return."],
  ["stuck", "In transit more than 5 days", "Track on PostEx; call the customer."],
  ["returning", "Coming back (PostEx: return in transit)", "On the way back to us. Post the return in GTech when the parcel arrives."],
  ["return_not_posted", "Returned by PostEx, not posted in GTech", "PostEx shows the parcel returned but GTech has no sales return. The warehouse checks it in and posts the return."],
  ["cod_owed", "Delivered, PostEx has not paid yet", "Delivered and booked 5+ days ago, no PostEx settlement yet. For finance: follow up with PostEx."],
] as const;
export type CardKey = (typeof CARDS)[number][0];
export const CARD_KEYS = CARDS.map((c) => c[0]) as CardKey[];

// The step each card is timed on, and who does it (CLOCK_STEPS of the old desk).
const CLOCK_STEPS: Partial<Record<CardKey, [string, string]>> = {
  to_confirm: ["Confirm", "e-com team"],
  to_book: ["Book with PostEx", "e-com team"],
  late_dispatch: ["Book with PostEx", "e-com team"],
  not_handed: ["PostEx pickup", "warehouse"],
  rescue: ["Call the customer", "e-com team"],
  failed: ["Call + re-attempt", "e-com team"],
  hub_wait: ["Call the customer", "e-com team"],
  stuck: ["Delivered", "e-com team"],
  returning: ["Back with us", "warehouse"],
  return_not_posted: ["Post return in GTech", "warehouse"],
  cod_owed: ["Paid by PostEx", "finance"],
};
const OWNER: Partial<Record<CardKey, string>> = { cod_owed: "finance", not_handed: "warehouse", returning: "warehouse", return_not_posted: "warehouse" };
export function ownerOf(k: CardKey) {
  return OWNER[k] ?? "e-com team";
}

const STAGES: Record<string, string> = {
  new: "New", confirmed: "Confirmed", cancel_asked: "Cancel asked", do_not_ship: "Do not ship", not_handed: "Slip made, not picked up",
  in_transit: "In transit", failed: "Failed attempt", delivered: "Delivered", returning: "Coming back", returned: "Returned",
  courier_cancelled: "Cancelled at PostEx", cancelled: "Cancelled", other: "-",
};

// ---------- Shopify order store ----------
type Ff = { at: string; up: string; st: string; co: string; cn: string };
type Ord = {
  n: string;
  at: string; // ISO UTC
  cx: boolean;
  fin: string;
  ful: string;
  tot: number;
  ref: number;
  cod: boolean;
  tags: string[];
  city: string;
  cname: string; // delivery name
  cphone: string; // delivery phone
  idx: number | null; // customer's order number (1 = first order)
  src: string;
  items: { sku: string; q: number; nm: string }[];
  ff: Ff[];
};
type Node = {
  name: string;
  createdAt: string;
  cancelledAt: string | null;
  displayFinancialStatus: string | null;
  displayFulfillmentStatus: string | null;
  totalPriceSet: { shopMoney: { amount: string } | null } | null;
  totalRefundedSet: { shopMoney: { amount: string } | null } | null;
  paymentGatewayNames: string[] | null;
  tags: string[] | null;
  shippingAddress: { city: string | null; name: string | null; phone: string | null } | null;
  customerJourneySummary: { customerOrderIndex: number | null; firstVisit: { source: string | null; sourceType: string | null; utmParameters: { source: string | null; medium: string | null } | null } | null } | null;
  lineItems: { nodes: { sku: string | null; quantity: number; name: string | null }[] };
  fulfillments: { createdAt: string; updatedAt: string; displayStatus: string | null; trackingInfo: { company: string | null; number: string | null }[] }[] | null;
};
type Page = { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: Node[] } };

const QUERY = `query($q:String!,$n:Int!,$after:String){ orders(first:$n, after:$after, query:$q, sortKey:UPDATED_AT, reverse:true){
  pageInfo{ hasNextPage endCursor } nodes{
  name createdAt cancelledAt displayFinancialStatus displayFulfillmentStatus
  totalPriceSet{ shopMoney{ amount } } totalRefundedSet{ shopMoney{ amount } } paymentGatewayNames tags
  shippingAddress{ city name phone }
  customerJourneySummary{ customerOrderIndex firstVisit{ source sourceType utmParameters{ source medium } } }
  lineItems(first:15){ nodes{ sku quantity name } }
  fulfillments(first:3){ createdAt updatedAt displayStatus trackingInfo(first:1){ company number } } } } }`;

const amt = (m: { shopMoney: { amount: string } | null } | null) => Math.round(Number(m?.shopMoney?.amount ?? 0) || 0);

function compact(o: Node): Ord {
  const v = o.customerJourneySummary?.firstVisit;
  return {
    n: o.name,
    at: o.createdAt,
    cx: Boolean(o.cancelledAt),
    fin: o.displayFinancialStatus ?? "",
    ful: o.displayFulfillmentStatus ?? "",
    tot: amt(o.totalPriceSet),
    ref: amt(o.totalRefundedSet),
    cod: /cash on delivery|\bcod\b/i.test((o.paymentGatewayNames ?? []).join(" ")),
    tags: (o.tags ?? []).filter((t) => !/^oe-order-synced$/i.test(t)),
    city: (o.shippingAddress?.city ?? "").trim().slice(0, 40),
    cname: (o.shippingAddress?.name ?? "").trim().slice(0, 60),
    cphone: (o.shippingAddress?.phone ?? "").trim().slice(0, 20),
    idx: o.customerJourneySummary?.customerOrderIndex ?? null,
    src: [v?.source, v?.sourceType, v?.utmParameters?.source, v?.utmParameters?.medium].filter(Boolean).join(" / ").slice(0, 80),
    items: o.lineItems.nodes.map((l) => ({ sku: (l.sku ?? "").trim(), q: l.quantity, nm: (l.name ?? "").slice(0, 70) })),
    ff: (o.fulfillments ?? [])
      .map((f) => ({ at: f.createdAt, up: f.updatedAt, st: f.displayStatus ?? "", co: f.trackingInfo?.[0]?.company ?? "", cn: f.trackingInfo?.[0]?.number ?? "" }))
      .sort((a, b) => a.at.localeCompare(b.at)),
  };
}

let store: { at: number; pulledFrom: string; byName: Map<string, Ord> } | null = null;
let storeInflight: Promise<Map<string, Ord>> | null = null;

async function pull(q: string, into: Map<string, Ord>) {
  let after: string | null = null;
  let n = 100;
  for (let pages = 0; pages < 400; ) {
    let page: Page;
    try {
      page = await shopifyGraph<Page>(QUERY, { q, n, after });
    } catch (e) {
      if (n > 25) {
        n = Math.floor(n / 2); // a smaller page when Shopify rejects the query cost
        continue;
      }
      throw e;
    }
    pages++;
    for (const node of page.orders.nodes) into.set(node.name, compact(node));
    if (!page.orders.pageInfo.hasNextPage) break;
    after = page.orders.pageInfo.endCursor;
  }
}

async function readOrders(): Promise<Map<string, Ord>> {
  if (store && Date.now() - store.at < STORE_REFRESH_MS) return store.byName;
  if (!storeInflight) {
    storeInflight = (async () => {
      const startedAt = Date.now();
      const from = new Date(Date.now() - STORE_DAYS * DAY).toISOString().slice(0, 10);
      const byName = new Map(store?.byName ?? []);
      if (!store) await pull(`created_at:>=${from}`, byName);
      else await pull(`updated_at:>='${new Date(store.at - 2 * 60_000).toISOString()}'`, byName);
      const cut = Date.parse(from + "T00:00:00Z");
      for (const [k, o] of byName) if (Date.parse(o.at) < cut) byName.delete(k);
      store = { at: startedAt, pulledFrom: from, byName };
      return byName;
    })().finally(() => {
      storeInflight = null;
    });
  }
  return storeInflight;
}

// ---------- GTech dispatches and returns ----------
export type Ship = { dc: string; date: string; order: string; courier: string; cn: string; retDc: string; retDate: string };
const str = (v: unknown) => (v == null ? "" : String(v).replace(/\s+/g, " ").trim());
const cnKey = (v: unknown) => {
  const c = String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^(DOESNOTEXIST|NA|NONE|NULL|NIL|0+)$/.test(c) ? "" : c;
};
const orderKey = (v: unknown) => {
  const t = String(v ?? "").toUpperCase().replace(/\s/g, "");
  const m = t.match(/MND-?(\d{4,})/);
  return m ? "MND-" + m[1] : t;
};

// Same tables and matching as refresh_courier.ps1: return matched by RefInvNo, then CN, then order no.
async function readShipments(): Promise<Ship[]> {
  const from = new Date(Date.now() + 5 * HOUR - STORE_DAYS * DAY).toISOString().slice(0, 10);
  const [ships = [], rets = []] = await gtechBatch(`
SELECT d.DCNo dc, CONVERT(varchar(10), d.Dated, 23) dt, ISNULL(d.OrderNo,'') order_no, ISNULL(d.CourierName,'') courier, ISNULL(d.CNNumber,'') cn
FROM tblGoodsDeliveryMst d
WHERE d.Dated >= '${from}' AND ISNULL(d.SalesReturn,0) = 0 AND d.DCNo LIKE 'ONV%' AND ISNULL(d.Cancel,0) = 0;
SELECT r.DCNo ret_dc, CONVERT(varchar(10), r.Dated, 23) ret_date, ISNULL(r.OrderNo,'') order_no, ISNULL(r.RefInvNo,'') ref_dc, ISNULL(r.CNNumber,'') cn
FROM tblGoodsDeliveryMst r
WHERE r.Dated >= '${from}' AND ISNULL(r.SalesReturn,0) = 1 AND r.DCNo LIKE 'ONV%';`, 90_000);
  const byDc = new Map<string, { dc: string; date: string }>();
  const byCn = new Map<string, { dc: string; date: string }>();
  const byOrd = new Map<string, { dc: string; date: string }>();
  for (const r of rets) {
    const row = { dc: str(r.ret_dc), date: str(r.ret_date) };
    const d = str(r.ref_dc);
    if (d && !byDc.has(d)) byDc.set(d, row);
    const c = cnKey(r.cn);
    if (c && !byCn.has(c)) byCn.set(c, row);
    const o = orderKey(r.order_no);
    if (o && !byOrd.has(o)) byOrd.set(o, row);
  }
  return ships.map((s) => {
    const dc = str(s.dc);
    const cn = cnKey(s.cn) ? str(s.cn) : "";
    const order = str(s.order_no);
    const ret = byDc.get(dc) ?? (cn ? byCn.get(cnKey(cn)) : undefined) ?? (order ? byOrd.get(orderKey(order)) : undefined);
    return { dc, date: str(s.dt), order, courier: str(s.courier) || "(blank)", cn, retDc: ret?.dc ?? "", retDate: ret?.date ?? "" };
  });
}

function getShipments() {
  return cached("ecom-board-gtech", 300, readShipments, { staleSeconds: 1_800, persist: true });
}

// ---------- the board ----------
export type Clock = { step: string; who: string; due: string; left_h: number };
export type BoardRow = {
  n: string;
  placed: string; // PKT "YYYY-MM-DD HH:MM"
  age_h: number;
  tot: number;
  pay: string; // COD / Prepaid
  fin: string;
  city: string;
  customer: string;
  contact: string; // delivery name
  phone: string; // delivery phone
  items: string;
  stage: string;
  courier: string;
  cn: string;
  courierStatus: string;
  booked: string;
  daysOnRoad: number | null;
  gtech: string; // dispatch challan + date
  gtechReturn: string;
  attempt: string; // last failed attempt: when + reason
  lastStep: string; // PostEx last step
  paid: string; // PostEx settlement
  cod: number | null;
  flags: string[];
  outcome: Outcome | "";
  noStock: string[];
  clock: Clock | null;
  owner: string;
  dispatchLagH?: number;
};
export type CardOut = { key: CardKey; title: string; help: string; owner: string; n: number; late: number; soon: number; timed: boolean; partial: boolean; rows: BoardRow[] };
/** `contact` and `phone`: the delivery name and phone of the Shopify order (blank when the order is outside the 60-day pull). */
export type CourierShip = Ship & { status: string; state: CourierState; days: number; amount: number | null; shopify: string; contact: string; phone: string };
export type CourierState = "delivered" | "returned" | "coming_back" | "not_posted" | "in_transit" | "missing";
export type CourierCard = {
  courier: string;
  dispatched: number;
  delivered: number;
  returned: number;
  coming_back: number;
  not_posted: number;
  in_transit: number;
  missing: number;
  missing_value: number;
  return_rate: number | null;
  first: string;
  last: string;
  source: string;
};
export type PostexMoney = {
  parcels: number;
  statuses: { st: string; n: number }[];
  unsettled: { n: number; cod: number; net: number; over7: number; over7_net: number };
  settled: { n: number; net: number };
  unknown: number; // delivered, payment state not read yet
  charges: { delivered: number; returns: number; per_delivered: number | null };
  returns: { n: number; rate_pct: number | null };
  receipts: { cpr: string; date: string; n: number; net: number }[];
};
export type Board = {
  built: string;
  ordersInWindow: number;
  sources: { shopify: string; postex: string; gtech: string; stock: string; postexLive: boolean };
  progress: ReturnType<typeof detailProgress> | null;
  kpi: { within24Pct: number | null; p50h: number | null; dispatched: number; late: BoardRow[] };
  cards: CardOut[];
  couriers: CourierCard[];
  courierShips: CourierShip[];
  postex: PostexMoney | null;
  window: { board: string; couriers: string; from: string };
};

const pktText = (ms: number) => new Date(ms + 5 * HOUR).toISOString().slice(0, 16).replace("T", " ");
const r1 = (x: number) => Math.round(x * 10) / 10;

function networkStock(variants: { sizes: Record<string, string>; loc: Record<string, { sz: Record<string, number> }> }[]) {
  const m = new Map<string, number>();
  for (const v of variants) for (const loc of Object.values(v.loc || {})) for (const [sz, q] of Object.entries(loc.sz || {})) {
    const bc = v.sizes?.[sz];
    if (bc) m.set(bc, (m.get(bc) ?? 0) + (Number(q) || 0));
  }
  return m;
}

function flagsFor(o: Ord, noStock: string[]) {
  const f: string[] = [];
  if (o.idx != null && o.idx <= 1) f.push("First order");
  if (CFG.paid_social.test(o.src)) f.push(/paid|cpc|ads?\b|utm/i.test(o.src) ? "From a paid social ad" : "From social media");
  const city = o.city.toLowerCase();
  if (city && CFG.high_return_cities.some((c) => city.includes(c.toLowerCase()))) f.push("High-return city");
  const qty = o.items.reduce((a, i) => a + (i.q || 0), 0);
  if (o.tot >= CFG.big_order_rs || qty >= CFG.big_order_qty) f.push("Big order");
  if (o.tags.some((t) => /large discount/i.test(t))) f.push("Large discount");
  if (noStock.length) f.push("Item with no stock");
  return f;
}

type Px = DeskParcel & { h: PxHistory | null; settle: boolean | null; sdate: string; cpr: string };

function clockFor(k: CardKey, o: Ord, px: Px | null, lf: Ff | null, now: number): Clock | null {
  const step = CLOCK_STEPS[k];
  if (!step) return null;
  const H = px?.h ?? null;
  const at = Date.parse(o.at);
  const booked = px ? pxTime(px.at) : lf ? Date.parse(lf.at) : NaN;
  // when PostEx's current status started: the last step in its history, when read
  const since = H?.last ? pxTime(H.last.at) : NaN;
  let due = NaN;
  if (k === "to_confirm") due = at + CFG.confirm_hours * HOUR;
  else if (k === "to_book" || k === "late_dispatch") due = at + CFG.book_hours * HOUR;
  else if (k === "not_handed") due = booked + CFG.pickup_hours * HOUR;
  else if (k === "rescue") due = pxTime(H?.att_at) + CFG.rescue_call_hours * HOUR;
  else if (k === "failed") due = (pxTime(H?.att_at) || since) + CFG.failed_call_hours * HOUR;
  else if (k === "hub_wait") due = pxTime(H?.last?.at) + CFG.hub_call_hours * HOUR;
  else if (k === "stuck") due = booked + CFG.stuck_transit_days * DAY;
  else if (k === "returning") due = (pxTime(H?.ret_at) || since) + CFG.return_back_days * DAY;
  else if (k === "return_not_posted") due = (px?.st === "Return" && isFinite(since) ? since : booked + CFG.return_not_posted_days * DAY) + CFG.return_post_hours * HOUR;
  else if (k === "cod_owed") due = booked + CFG.cod_owed_days * DAY;
  if (!isFinite(due)) return null;
  return { step: step[0], who: step[1], due: pktText(due), left_h: r1((due - now) / HOUR) };
}

function courierName(raw: string) {
  const t = raw.toLowerCase();
  if (t.includes("postex")) return "PostEx";
  if (t.includes("blue")) return "blueEX";
  if (t.includes("m&p") || t.includes("m & p") || t.includes("mnp")) return "M&P";
  if (t.includes("dex")) return "Dex courier";
  if (t.includes("leopard")) return "Leopards";
  if (t.includes("tcs")) return "TCS";
  return raw.replace(/\s+/g, " ").trim() || "(blank)";
}

async function buildBoard(): Promise<Board> {
  const now = Date.now();
  const today = new Date(now + 5 * HOUR).toISOString().slice(0, 10);
  const from = new Date(now + 5 * HOUR - STORE_DAYS * DAY).toISOString().slice(0, 10);
  const boardFrom = now - BOARD_DAYS * DAY;

  const [ordersR, pxR, shipsR, stockR, deskR] = await Promise.allSettled([
    readOrders(),
    readDeskPostex(from),
    dbConfigured() ? getShipments() : Promise.reject(new Error("The GTech SQL login is not set")),
    getStockLookup(),
    deskState(),
  ]);
  if (ordersR.status === "rejected") throw ordersR.reason;
  const orders = ordersR.value;
  const pxRead = pxR.status === "fulfilled" ? pxR.value : { live: false as const, reason: "PostEx did not answer" };
  const ships = shipsR.status === "fulfilled" ? shipsR.value : null;
  const net = stockR.status === "fulfilled" ? networkStock(stockR.value.variants) : null;
  const outcomes = deskR.status === "fulfilled" ? deskR.value.outcomes : {};
  const parcels = pxRead.live ? pxRead.parcels : [];

  // GTech: latest challan per order (courierIndex)
  const gByOrder = new Map<string, Ship>();
  for (const s of ships ?? []) {
    if (!s.order) continue;
    const k = orderKey(s.order);
    const p = gByOrder.get(k);
    if (!p || s.date >= p.date) gByOrder.set(k, s);
  }

  // PostEx: which parcels need a step history - on the road, or returned with no GTech return
  const want = new Set<string>();
  for (const p of parcels) {
    if (PX_ACTIVE.test(p.st)) want.add(p.cn);
    else if (p.st === "Return" && p.ref && !gByOrder.get(p.ref)?.retDate) want.add(p.cn);
  }
  if (pxRead.live) {
    // the first time, wait a little for the per-parcel reads; afterwards they refresh behind the page without waiting
    const before = detailProgress(parcels, want);
    await refreshDetails(parcels, want, before.histRead || before.payRead ? 0 : DETAIL_WAIT_MS);
  }
  const pxFull: Px[] = parcels.map((p) => {
    const pay = payOf(p.cn);
    return { ...p, h: historyOf(p.cn), settle: pay ? pay.settle : null, sdate: pay?.sdate ?? "", cpr: pay?.cpr ?? "" };
  });
  const pxByOrder = new Map<string, Px>();
  const pxByCn = new Map<string, Px>();
  for (const p of pxFull) {
    pxByCn.set(cnKey(p.cn), p);
    if (!p.ref) continue;
    const q = pxByOrder.get(p.ref);
    if (!q || p.at >= q.at) pxByOrder.set(p.ref, p);
  }

  const buckets = new Map<CardKey, BoardRow[]>(CARD_KEYS.map((k) => [k, []]));
  const lag: number[] = [];
  const lateDispatchRows: BoardRow[] = [];
  let within24 = 0;
  let inWindow = 0;
  const FINAL = new Set(["confirmed", "cancel", "fake"]);

  for (const o of orders.values()) {
    if (Date.parse(o.at) < boardFrom) continue;
    inWindow++;
    const age = (now - Date.parse(o.at)) / HOUR;
    const lf = o.ff.length ? o.ff[o.ff.length - 1] : null;
    const key = orderKey(o.n);
    const g = gByOrder.get(key) ?? null;
    const px = pxByOrder.get(key) ?? null;
    const out = outcomes[o.n]?.s ?? null;
    const open = !o.cx && !lf && /UNFULFILLED|PARTIALLY|ON_HOLD|SCHEDULED|IN_PROGRESS|OPEN/i.test(o.ful);
    // stock_lookup lists only barcodes with stock somewhere, so a Mendeez barcode missing from it has none anywhere
    const noStock = open && net ? o.items.filter((i) => /^\d{6,8}$/.test(i.sku) && (net.get(i.sku) ?? 0) <= 0).map((i) => i.nm) : [];
    const pst = px?.st ?? "";
    // PostEx not read: a PostEx parcel's status is unknown, so it is left out of every card rather than guessed from
    // Shopify (Shopify's fulfilment status lags PostEx - the old board's "sync issue").
    const pxUnknown = !pxRead.live && !o.cx && (Boolean(g) || Boolean(lf)) && /postex/i.test(`${g?.courier ?? ""} ${lf?.co ?? ""}`);
    const bookedMs = px ? pxTime(px.at) : lf ? Date.parse(lf.at) : NaN;
    const bookedDays = isFinite(bookedMs) ? (now - bookedMs) / DAY : null;

    let stage = "other";
    if (o.cx) stage = "cancelled";
    else if (pst === "Return") stage = "returned";
    else if (pst === "Return In-Transit") stage = "returning";
    else if (pst === "Delivered") stage = "delivered";
    else if (pst === "Attempted") stage = "failed";
    else if (pst === "Unbooked") stage = "not_handed";
    else if (pst === "Cancelled") stage = "courier_cancelled";
    else if (pst) stage = "in_transit";
    else if (g?.retDate) stage = "returned";
    else if (lf && /DELIVERED/i.test(lf.st)) stage = "delivered";
    else if (lf && /ATTEMPT|FAIL/i.test(lf.st)) stage = "failed";
    else if (lf) stage = "in_transit";
    else if (open) stage = out === "cancel" ? "cancel_asked" : out === "fake" ? "do_not_ship" : out === "confirmed" ? "confirmed" : "new";

    let tags: CardKey[] = [];
    const stopped = out === "cancel" || out === "fake";
    if (open && !px && o.cod && (!out || !FINAL.has(out)) && age <= CFG.confirm_window_days * 24) tags.push("to_confirm");
    if (open && !px && age > CFG.late_dispatch_hours && !stopped) tags.push("late_dispatch");
    else if (open && !px && !stopped && (!o.cod || out === "confirmed")) tags.push("to_book");
    if (open && noStock.length) tags.push("no_stock");
    if (open && stopped) tags.push("cancel_not_done");
    if (stage === "not_handed" && bookedDays != null && bookedDays > 1) tags.push("not_handed");
    const H = px?.h ?? null;
    const hrs = (s: string | undefined) => (s ? (now - pxTime(s)) / HOUR : Infinity);
    if (H && H.attempts && !H.ret_at && !/Return|Delivered/.test(pst)) tags.push("rescue");
    else if (stage === "failed") tags.push("failed");
    if (H?.last && /^(0004|0038)$/.test(H.last.c) && !H.attempts && hrs(H.last.at) <= 30) tags.push("out_today");
    if (H?.last && H.last.c === "0038" && hrs(H.last.at) > 24 && !H.attempts) tags.push("hub_wait");
    if (stage === "in_transit" && bookedDays != null && bookedDays > CFG.stuck_transit_days) tags.push("stuck");
    if (stage === "returning") tags.push("returning");
    if (stage === "returned" && px && !g?.retDate) tags.push("return_not_posted");
    if (!px && stage === "in_transit" && bookedDays != null && bookedDays > CFG.return_not_posted_days && !g?.retDate) tags.push("return_not_posted");
    // PostEx payment: only once its payment state has been read (null = not read yet, counted in the progress note)
    if (stage === "delivered" && px && px.settle === false && bookedDays != null && bookedDays > CFG.cod_owed_days) tags.push("cod_owed");
    if (stage === "delivered" && !px && /PENDING|AUTHORIZED|PARTIALLY_PAID/i.test(o.fin) && bookedDays != null && bookedDays > CFG.cod_owed_days) tags.push("cod_owed");

    if (pxUnknown || (!pxRead.live && g)) tags = []; // without PostEx, a GTech-dispatched order is not "open" either

    const firstFf = o.ff[0];
    let lagH: number | undefined;
    if (firstFf && !o.cx) {
      const h = (Date.parse(firstFf.at) - Date.parse(o.at)) / HOUR;
      if (h >= 0) {
        lag.push(h);
        lagH = r1(h);
        if (h <= 24) within24++;
      }
    }
    if (!tags.length && !(lagH != null && lagH > 24)) continue;

    const base: BoardRow = {
      n: o.n,
      placed: pktText(Date.parse(o.at)),
      age_h: Math.round(age),
      tot: o.tot,
      pay: o.cod ? "COD" : "Prepaid",
      fin: o.fin.replace(/_/g, " ").toLowerCase(),
      city: o.city,
      customer: o.idx == null ? "" : o.idx <= 1 ? "First order" : `Repeat (order ${o.idx})`,
      contact: o.cname ?? "",
      phone: o.cphone ?? "",
      items: o.items.map((i) => `${i.q}× ${i.nm}${i.sku ? ` [${i.sku}]` : ""}`).join(", "),
      stage: STAGES[stage] ?? stage,
      courier: px ? "PostEx" : g ? courierName(g.courier) : lf?.co ?? "",
      cn: px?.cn ?? g?.cn ?? lf?.cn ?? "",
      courierStatus: px ? px.st : lf ? lf.st.replace(/_/g, " ").toLowerCase() : "",
      booked: px ? px.at.replace("T", " ").slice(0, 16) : lf ? pktText(Date.parse(lf.at)) : "",
      daysOnRoad: bookedDays == null ? null : r1(bookedDays),
      gtech: g ? `${g.dc} · ${g.date}` : "",
      gtechReturn: g?.retDate ? `${g.retDc} · ${g.retDate}` : "",
      attempt: H?.attempts ? `${H.att_at.replace("T", " ").slice(0, 16)} · ${H.att_reason}` : "",
      lastStep: H?.last ? `${H.last.at.replace("T", " ").slice(0, 16)} · ${H.last.m}` : "",
      paid: px && pst === "Delivered" ? (px.settle == null ? "not read yet" : px.settle ? `paid ${px.sdate}${px.cpr ? ` (${px.cpr})` : ""}` : "not paid yet") : "",
      cod: px ? px.cod : null,
      flags: flagsFor(o, noStock),
      outcome: out ?? "",
      noStock,
      clock: null,
      owner: "",
      dispatchLagH: lagH,
    };
    if (lagH != null && lagH > 24) lateDispatchRows.push({ ...base, owner: "e-com team" });
    for (const t of tags) buckets.get(t)!.push({ ...base, clock: clockFor(t, o, px, lf, now), owner: ownerOf(t) });
  }

  // order each card by what costs most to leave, then late first
  const score = (r: BoardRow) => r.flags.length * 10 + r.age_h / 24;
  buckets.get("to_confirm")!.sort((a, b) => score(b) - score(a) || a.placed.localeCompare(b.placed));
  for (const k of ["late_dispatch", "no_stock", "cancel_not_done"] as CardKey[]) buckets.get(k)!.sort((a, b) => b.age_h - a.age_h);
  for (const k of ["stuck", "failed", "return_not_posted", "cod_owed", "hub_wait"] as CardKey[]) buckets.get(k)!.sort((a, b) => (b.daysOnRoad ?? 0) - (a.daysOnRoad ?? 0));
  buckets.get("rescue")!.sort((a, b) => b.attempt.localeCompare(a.attempt));
  buckets.get("out_today")!.sort((a, b) => b.flags.length - a.flags.length);
  const lh = (r: BoardRow) => (r.clock ? r.clock.left_h : 1e9);
  const cards: CardOut[] = CARDS.map(([key, title, help]) => {
    const rows = buckets.get(key)!;
    let late = 0;
    let soon = 0;
    let timed = false;
    for (const r of rows) {
      if (!r.clock) continue;
      timed = true;
      if (r.clock.left_h < 0) late++;
      else if (r.clock.left_h <= 4) soon++;
    }
    if (timed) rows.sort((a, b) => ((lh(a) < 0) !== (lh(b) < 0) ? (lh(a) < 0 ? -1 : 1) : key === "to_confirm" ? 0 : lh(a) - lh(b)));
    return { key, title, help, owner: ownerOf(key), n: rows.length, late, soon, timed, partial: !pxRead.live, rows };
  });

  lag.sort((a, b) => a - b);
  lateDispatchRows.sort((a, b) => (b.dispatchLagH ?? 0) - (a.dispatchLagH ?? 0));

  // ---------- courier cards: every GTech e-com dispatch in the window, any courier ----------
  const courierShips: CourierShip[] = [];
  for (const s of ships ?? []) {
    // "Advance Customer" and "Staff Sale" are GTech entries in the courier column, not couriers (finance's courier
    // reconciliation leaves them out the same way)
    if (/advance|staff/i.test(s.courier)) continue;
    const name = courierName(s.courier);
    const o = orders.get(orderKey(s.order)) ?? orders.get(s.order) ?? null;
    const px = pxByCn.get(cnKey(s.cn)) ?? (name === "PostEx" ? pxByOrder.get(orderKey(s.order)) : undefined) ?? null;
    const lf = o?.ff.length ? o.ff[o.ff.length - 1] : null;
    const days = Math.round((Date.parse(today) - Date.parse(s.date)) / DAY);
    let status = "";
    let state: CourierState;
    if (px) status = `PostEx: ${px.st}`;
    else if (lf?.st) status = `Shopify: ${lf.st.replace(/_/g, " ").toLowerCase()}`;
    const courierReturned = px ? px.st === "Return" : false;
    const delivered = px ? px.st === "Delivered" : Boolean(lf && /DELIVERED/i.test(lf.st)) || Boolean(o && o.cod && /^PAID$/i.test(o.fin));
    if (s.retDate) state = "returned";
    else if (courierReturned) state = "not_posted";
    else if (px?.st === "Return In-Transit") state = "coming_back";
    else if (delivered) state = "delivered";
    else if (days > 30) state = "missing";
    else state = "in_transit";
    courierShips.push({ ...s, courier: name, status, state, days, amount: px ? px.cod : o ? o.tot : null, contact: o?.cname ?? "", phone: o?.cphone ?? "", shopify: o ? `${o.fin.replace(/_/g, " ").toLowerCase()} · ${o.ful.replace(/_/g, " ").toLowerCase()}` : "not in the 60-day Shopify pull" });
  }
  const byCourier = new Map<string, CourierCard>();
  for (const s of courierShips) {
    const c = byCourier.get(s.courier) ?? {
      courier: s.courier, dispatched: 0, delivered: 0, returned: 0, coming_back: 0, not_posted: 0, in_transit: 0, missing: 0, missing_value: 0,
      return_rate: null, first: s.date, last: s.date,
      source: s.courier !== "PostEx" ? "GTech dispatch + Shopify delivery status (no live courier feed)"
        : pxRead.live ? "GTech dispatch + PostEx live status" : "PostEx not read now: delivered and returned from Shopify and GTech only, so these lag",
    };
    c.dispatched++;
    c[s.state]++;
    if (s.state === "missing") c.missing_value += s.amount ?? 0;
    if (s.date < c.first) c.first = s.date;
    if (s.date > c.last) c.last = s.date;
    byCourier.set(s.courier, c);
  }
  const couriers = [...byCourier.values()]
    .map((c) => {
      const back = c.returned + c.not_posted;
      return { ...c, return_rate: c.delivered + back ? Math.round((1000 * back) / (c.delivered + back)) / 10 : null };
    })
    .sort((a, b) => b.dispatched - a.dispatched);

  // ---------- PostEx money (postexMoney of the old desk): owed, paid, charges ----------
  let postex: PostexMoney | null = null;
  if (pxRead.live) {
    const del = pxFull.filter((p) => p.st === "Delivered");
    const ret = pxFull.filter((p) => /^Return/.test(p.st));
    const uns = del.filter((p) => p.settle === false);
    const set = del.filter((p) => p.settle === true);
    const netOf = (a: Px[]) => Math.round(a.reduce((s, p) => s + p.cod - p.fee, 0));
    const ageDays = (p: Px) => (now - pxTime(p.at)) / DAY;
    const cprs = new Map<string, { cpr: string; date: string; n: number; net: number }>();
    for (const p of set) {
      const k = p.cpr || "(no receipt no.)";
      const c = cprs.get(k) ?? { cpr: k, date: p.sdate, n: 0, net: 0 };
      c.n++;
      c.net += p.cod - p.fee;
      if (p.sdate > c.date) c.date = p.sdate;
      cprs.set(k, c);
    }
    const st = new Map<string, number>();
    for (const p of pxFull) st.set(p.st || "(blank)", (st.get(p.st || "(blank)") ?? 0) + 1);
    const feeDel = del.reduce((s, p) => s + p.fee, 0);
    postex = {
      parcels: pxFull.length,
      statuses: [...st.entries()].map(([s, n]) => ({ st: s, n })).sort((a, b) => b.n - a.n),
      unsettled: {
        n: uns.length,
        cod: uns.reduce((s, p) => s + p.cod, 0),
        net: netOf(uns),
        over7: uns.filter((p) => ageDays(p) > 7).length,
        over7_net: netOf(uns.filter((p) => ageDays(p) > 7)),
      },
      settled: { n: set.length, net: netOf(set) },
      unknown: del.length - uns.length - set.length,
      charges: { delivered: Math.round(feeDel), returns: Math.round(ret.reduce((s, p) => s + p.rfee, 0)), per_delivered: del.length ? Math.round(feeDel / del.length) : null },
      returns: { n: ret.length, rate_pct: del.length + ret.length ? Math.round((1000 * ret.length) / (del.length + ret.length)) / 10 : null },
      receipts: [...cprs.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20).map((c) => ({ ...c, net: Math.round(c.net) })),
    };
  }

  const shopifyAt = store ? pktText(store.at) : "";
  return {
    built: pktText(now),
    ordersInWindow: inWindow,
    sources: {
      shopify: `live, read ${shopifyAt} PKT`,
      postex: pxRead.live ? `live, read ${pxRead.at} PKT` : postexDeskConfigured() ? `not read: ${pxRead.reason}` : "POSTEX_API_TOKEN is not set",
      gtech: ships ? `live, ${ships.length} e-com challans since ${from}` : `not read: ${shipsR.status === "rejected" && shipsR.reason instanceof Error ? shipsR.reason.message : "GTech did not answer"}`,
      stock: net ? "live network stock" : "not read, so the out-of-stock card is empty",
      postexLive: pxRead.live,
    },
    progress: pxRead.live ? detailProgress(parcels, want) : null,
    kpi: { within24Pct: lag.length ? Math.round((100 * within24) / lag.length) : null, p50h: lag.length ? r1(lag[lag.length >> 1]) : null, dispatched: lag.length, late: lateDispatchRows },
    cards,
    couriers,
    courierShips,
    postex,
    window: { board: `orders placed in the last ${BOARD_DAYS} days`, couriers: `GTech e-com dispatches since ${from}`, from },
  };
}

export function boardConfigured() {
  return shopifyConfigured();
}

/** The board, rebuilt at most every 2 minutes (older copy shown while a rebuild runs). Call outcomes clear it ("ecom:"). */
export function getBoard(): Promise<Board> {
  return cached("ecom:board", 120, buildBoard, { staleSeconds: 900, persist: true });
}

export const COURIER_STATES: { key: CourierState; label: string }[] = [
  { key: "delivered", label: "Delivered" },
  { key: "in_transit", label: "On the road" },
  { key: "coming_back", label: "Coming back" },
  { key: "returned", label: "Returned, posted in GTech" },
  { key: "not_posted", label: "Returned, not posted in GTech" },
  { key: "missing", label: "Missing (30+ days, not delivered or returned)" },
];

export function isCardKey(v: unknown): v is CardKey {
  return typeof v === "string" && (CARD_KEYS as string[]).includes(v);
}

/** Rows behind one card, optionally only late or due-soon ones. "dispatch_lag" is the KPI card. */
export function cardRows(board: Board, key: string, clock?: string): { title: string; help: string; owner: string; rows: BoardRow[] } | null {
  if (key === "dispatch_lag") {
    return { title: "Dispatched after 24 hours", help: "Orders in the window whose first Shopify fulfilment came more than 24 hours after the order. Slowest first.", owner: "e-com team", rows: board.kpi.late };
  }
  const c = board.cards.find((x) => x.key === key);
  if (!c) return null;
  let rows = c.rows;
  if (clock === "late") rows = rows.filter((r) => r.clock && r.clock.left_h < 0);
  else if (clock === "soon") rows = rows.filter((r) => r.clock && r.clock.left_h >= 0 && r.clock.left_h <= 4);
  return { title: (clock === "late" ? "LATE · " : clock === "soon" ? "Due in the next 4 h · " : "") + c.title, help: c.help, owner: c.owner, rows };
}

export function courierRows(board: Board, courier: string, state?: string) {
  return board.courierShips
    .filter((s) => s.courier === courier && (!state || s.state === state))
    .sort((a, b) => b.days - a.days);
}

export const BOARD_CSV_HEAD = [
  "order", "placed_pkt", "age_hours", "customer", "name", "phone", "city", "payment", "total_rs", "items", "stage", "courier", "cn", "courier_status", "booked",
  "days_on_road", "gtech_dispatch", "gtech_return", "last_failed_attempt", "postex_last_step", "postex_payment", "cod_rs", "flags", "desk_outcome",
  "clock_step", "clock_due_pkt", "hours_left", "owner",
];
export function boardCsvRow(r: BoardRow) {
  return [
    r.n, r.placed, r.age_h, r.customer, r.contact, r.phone, r.city, r.pay, r.tot, r.items, r.stage, r.courier, r.cn, r.courierStatus, r.booked, r.daysOnRoad ?? "",
    r.gtech, r.gtechReturn, r.attempt, r.lastStep, r.paid, r.cod ?? "", r.flags.join("; "), r.outcome, r.clock?.step ?? "", r.clock?.due ?? "",
    r.clock?.left_h ?? "", r.owner,
  ];
}
