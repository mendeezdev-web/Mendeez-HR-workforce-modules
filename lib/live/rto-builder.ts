// Live builders for the three returns feeds on the Ecom report (Returns view):
//   rto_by_channel.json  - courier RTO split by Shopify acquisition channel
//   rto_report.json      - Returns & Optimisation report (cuts, combos, levers, other optimisations)
//   courier_summary.json - courier card: PostEx live, plus the GTech reconciliation (returns not posted, missing parcels)
//
// Port of finance-dashboard/tools/pull_orders_journey.mjs, build_rto_by_channel.mjs, build_rto_report.mjs and the PostEx
// part of build_ecom_recon.mjs / ecom_recon_couriers.mjs. Same rules: settled = dispatched 105+ days ago; the join universe
// starts 7 days after the Shopify pull window; 50% join coverage gate; rows under 50 hidden; under 100 flagged low n.
//
// Sources (all read-only, GET or SELECT only):
//   - Shopify Admin GraphQL orders, 240 days, with customerJourneySummary, through shopifyGraph. Pulled incrementally, kept
//     and saved for other servers (the first pull is slow, so the page shows nothing for these feeds until it answers).
//   - PostEx delivery status per parcel through readPostex() (lib/live/postex-rto.ts).
//   - GTech tblGoodsDeliveryMst: PostEx dispatches and every posted return since 2024-12-01.
//   - The GTech headline (rto_metrics, from lib/live/ecom-returns.ts) for the settled month rates and the reconciliation.
//   - cost_per_return_pkr from the app_config row ecom_targets (readAppConfig). If it is not set, the returns report is
//     not shown (its rupee figures would be invented), with the reason.
//
// Deviation from the legacy builders: the outcome of each parcel is PostEx's own status (Return / Delivered), as the Ecom
// report spec asks, not the GTech return posting. PostEx carries only PostEx parcels, so the RTO universe is PostEx only.
// The contribution margin (poas.json) is not in mendeez-live, so a saved return is valued at the cost per return alone.
//
// No snapshot fallback. A feed that cannot be read live is null and marks itself with markFallback() (the reason shows as
// a banner) until a live read works. BlueEx and M&P have no live feed, so they are not on the courier card.
import { gtechBatch } from "@/lib/api/gtech";
import { shopifyConfigured, shopifyGraph } from "@/lib/api/shopify";
import { cached, SERVE_STALE, TTL } from "@/lib/services/cache";
import { readAppConfig } from "./app-config";
import { clearFallback, markFallback } from "./fallback-state";
import { PX_FROM, readPostex, type PostexParcel, type PostexRead } from "./postex-rto";
import type { CourierSummary, RtoByChannel, RtoCut, RtoMetrics, RtoReport } from "./ecom-returns";

const KEY_BY_CHANNEL = "rto_by_channel.json";
const KEY_REPORT = "rto_report.json";
const KEY_COURIERS = "courier_summary.json";

const DAY_MS = 864e5;
const WINDOW_DAYS = 240; // Shopify pull window (legacy pull_orders_journey.mjs)
const REFETCH_DAYS = 2; // incremental pulls re-read this many days before the newest stored order
const MAX_ORDER_PAGES = 1000;
const RESOLVE_LAG_DAYS = 105; // a parcel is settled once ~all its returns have posted (rto_adjust.mjs)
const EDGE_DAYS = 7; // the join universe starts this long after the Shopify window starts
const GATE_PCT = 50;
const MIN_ROW_N = 50; // rows under this are hidden
const LOW_N = 100; // rows under this are flagged low n
const MIN_CHANNEL_N = 100;
const MIN_PAIR_N = 50;
const FREE_SHIP_PKR = 2499; // mendeez.com free-delivery line
const FREE_SHIP_BAND_PKR = 500; // the "just under" band
const RECON_FROM = "2024-12-01"; // legacy START for the GTech reconciliation
const LOAD_DEADLINE_MS = 15_000; // past this the page gets nothing for that feed yet; the read keeps going
const CHANNEL_RULE =
  "v=lastVisit||firstVisit||unknown; utm mergn->mergn; else class(source) || class(utm_source) || (source==direct ? direct : other); class: mergn|meta(facebook/instagram/fb/ig/meta)|snapchat|tiktok|google(not Gmail app).";
const UNSHIPPED = /^(Unbooked|Cancelled)$/;

// ---------- small helpers ----------
const str = (v: unknown) => (v == null ? "" : String(v).trim());
const N = (s: unknown) => String(s ?? "").toUpperCase().replace(/\s/g, "");
const low = (v: unknown) => (v == null ? "" : String(v).toLowerCase().trim());
const pktNow = () => new Date(Date.now() + 5 * 3600e3);
const pktStamp = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ");
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const pktDay = (ms: number) => isoDay(ms + 5 * 3600e3);
const addDays = (day: string, k: number) => isoDay(Date.parse(day + "T00:00:00Z") + k * DAY_MS);
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY_MS;
const pc = (a: number, b: number): number | null => (b ? +((100 * a) / b).toFixed(1) : null);
const ri = (x: number | null | undefined): number | null => (x == null || !isFinite(x) ? null : Math.round(x));
const r1 = (x: number | null | undefined): number | null => (x == null || !isFinite(x) ? null : Math.round(x * 10) / 10);
const mean = (arr: number[]): number | null => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
const title = (s: unknown) => String(s || "").replace(/\b[a-z]/g, (c) => c.toUpperCase());

// Same parser as build_ecom_recon.mjs: 'MND-182623', 'mnd182623' and the old '#182623_1' are one Shopify order.
export function ordOf(s: unknown): string {
  const t = N(s);
  let m = t.match(/MND-?(\d{5,})/);
  if (m) return "MND-" + m[1];
  m = t.match(/^#?(\d{5,7})(_\d+)?$/);
  return m ? "MND-" + m[1] : "";
}
const orderKey = (s: unknown) => ordOf(s) || N(s).replace(/^\*/, "");
// Same normaliser as refresh_courier.ps1: letters and digits only; placeholder consignments count as blank.
function cnKey(v: unknown) {
  const c = String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^(DOESNOTEXIST|NA|NONE|NULL|NIL|0+)$/.test(c) ? "" : c;
}

// ---------- Shopify orders (customerJourneySummary) ----------
type Money = { shopMoney: { amount: string } | null } | null;
type Visit = { source: string | null; sourceType: string | null; utmParameters: { source: string | null } | null };
type OrderNode = {
  name: string;
  createdAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  paymentGatewayNames: string[] | null;
  discountCodes: string[] | null;
  totalPriceSet: Money;
  subtotalPriceSet: Money;
  totalDiscountsSet: Money;
  shippingAddress: { city: string | null } | null;
  customerJourneySummary: {
    customerOrderIndex: number | null;
    firstVisit: Visit | null;
    lastVisit: Visit | null;
  } | null;
  lineItems: { edges: { node: { quantity: number; product: { productType: string | null } | null } }[] } | null;
};
type OrdersPage = {
  orders: { edges: { node: OrderNode }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
};

// Read-only. Same fields as tools/pull_orders_journey.mjs (schema 3), without the attributes the reports do not use.
const ORDERS_QUERY = `query($q:String!,$n:Int!,$after:String){ orders(first:$n, sortKey:CREATED_AT, reverse:true, query:$q, after:$after){
  edges{ node{ name createdAt cancelledAt cancelReason paymentGatewayNames discountCodes
    totalPriceSet{ shopMoney{ amount } } subtotalPriceSet{ shopMoney{ amount } } totalDiscountsSet{ shopMoney{ amount } }
    shippingAddress{ city }
    customerJourneySummary{ customerOrderIndex
      firstVisit{ source sourceType utmParameters{ source } }
      lastVisit{ source sourceType utmParameters{ source } } }
    lineItems(first:8){ edges{ node{ quantity product{ productType } } } } } }
  pageInfo{ hasNextPage endCursor } } }`;

export type Journey = {
  name: string;
  created: string; // PKT calendar day
  channel: string;
  has_journey: boolean;
  source_type: string | null;
  idx: number | null; // 1 = that customer's first order
  pay: string; // cod | prepaid | unknown
  codes: string[];
  total: number | null;
  sub: number | null; // merchandise after discounts
  disc: number | null;
  city: string | null;
  cancelled: boolean;
  cancel_reason: string | null;
  units: number;
  types: string[];
};

type JourneyStore = { windowFrom: string; newest: string; byName: Map<string, Journey>; pulled: string; pages: number; fetched: number };
let journeyStore: JourneyStore | null = null;

const cls = (s: string): string | null =>
  !s
    ? null
    : /mergn/.test(s)
      ? "mergn"
      : /facebook|instagram|\bfb\b|\big\b|\bmeta\b/.test(s)
        ? "meta"
        : /snap/.test(s)
          ? "snapchat"
          : /tiktok/.test(s)
            ? "tiktok"
            : /google/.test(s) && !/android\.gm\b/.test(s)
              ? "google"
              : null;
const money = (m: Money | undefined) => {
  const x = Number(m?.shopMoney?.amount);
  return Number.isFinite(x) ? Math.round(x) : null;
};

function toJourney(node: OrderNode): Journey {
  const j = node.customerJourneySummary;
  const v = j?.lastVisit ?? j?.firstVisit ?? null;
  const src = low(v?.source);
  const utm = low(v?.utmParameters?.source);
  const channel = !v ? "unknown" : cls(utm) === "mergn" ? "mergn" : cls(src) || cls(utm) || (src === "direct" ? "direct" : "other");
  const gw = (node.paymentGatewayNames ?? []).map(low).filter(Boolean);
  const pay = !gw.length ? "unknown" : gw.some((g) => /cash on delivery|\bcod\b/.test(g)) ? "cod" : "prepaid";
  const items = (node.lineItems?.edges ?? []).map((e) => e.node);
  const types = [...new Set(items.map((i) => i.product?.productType ?? "").filter(Boolean))];
  return {
    name: node.name,
    created: pktDay(Date.parse(node.createdAt)),
    channel,
    has_journey: !!v,
    source_type: v?.sourceType ?? null,
    idx: j?.customerOrderIndex == null ? null : Number(j.customerOrderIndex),
    pay,
    codes: (node.discountCodes ?? []).map((c) => String(c).toUpperCase().slice(0, 24)).slice(0, 3),
    total: money(node.totalPriceSet),
    sub: money(node.subtotalPriceSet),
    disc: money(node.totalDiscountsSet),
    city: low(node.shippingAddress?.city).replace(/\s+/g, " ") || null,
    cancelled: !!node.cancelledAt,
    cancel_reason: node.cancelReason ?? null,
    units: items.reduce((t, i) => t + (Number(i.quantity) || 0), 0),
    types,
  };
}

// Full pull on the first run, then only the newest orders on each refresh (merged into the store by order name).
async function pullOrderJourneys(): Promise<JourneyStore> {
  if (!shopifyConfigured()) throw new Error("SHOPIFY_API_KEY is not set");
  const today = pktDay(Date.now());
  const windowFrom = addDays(today, -WINDOW_DAYS);
  const prev = journeyStore;
  const overlap = prev && prev.newest ? addDays(prev.newest, -REFETCH_DAYS) : windowFrom;
  const fetchFrom = overlap > windowFrom ? overlap : windowFrom;

  const got = new Map<string, Journey>();
  let after: string | null = null;
  let n = 100;
  let pages = 0;
  for (;;) {
    let page: OrdersPage;
    try {
      page = await shopifyGraph<OrdersPage>(ORDERS_QUERY, { q: `created_at:>=${fetchFrom}`, n, after });
    } catch (e) {
      if (n > 25) {
        n = Math.floor(n / 2); // smaller pages when Shopify rejects the query cost
        continue;
      }
      throw e;
    }
    pages++;
    for (const { node } of page.orders.edges) {
      const j = toJourney(node);
      got.set(orderKey(j.name), j);
    }
    if (!page.orders.pageInfo.hasNextPage || pages >= MAX_ORDER_PAGES) break;
    after = page.orders.pageInfo.endCursor;
  }

  const byName = new Map<string, Journey>();
  if (prev) for (const [k, v] of prev.byName) if (v.created >= windowFrom) byName.set(k, v);
  for (const [k, v] of got) byName.set(k, v);
  let newest = "";
  for (const v of byName.values()) if (v.created > newest) newest = v.created;
  journeyStore = { windowFrom, newest, byName, pulled: pktStamp(pktNow()), pages, fetched: got.size };
  return journeyStore;
}

// ---------- GTech: PostEx dispatches and every posted return ----------
type Dispatch = { dc: string; date: string; order: string; cn: string; cancelled: boolean };
type ReturnRow = { dc: string; date: string; order: string; refDc: string; cn: string };
type Recon = { dispatches: Dispatch[]; returns: ReturnRow[] };

// Read-only. Same tables and filters as tools/refresh_courier.ps1 and pull_ecom_recon_gtech.ps1; dispatches limited to PostEx.
const RECON_SQL = `
SELECT d.DCNo AS dc, CONVERT(varchar(10), d.Dated, 23) AS dt, ISNULL(d.OrderNo,'') AS order_no, ISNULL(d.CNNumber,'') AS cn, ISNULL(d.Cancel,0) AS cancel
FROM tblGoodsDeliveryMst d
WHERE d.Dated >= '${RECON_FROM}' AND ISNULL(d.SalesReturn,0) = 0 AND d.DCNo LIKE 'ONV%' AND LOWER(ISNULL(d.CourierName,'')) LIKE '%postex%';
SELECT r.DCNo AS ret_dc, CONVERT(varchar(10), r.Dated, 23) AS ret_date, ISNULL(r.OrderNo,'') AS order_no, ISNULL(r.RefInvNo,'') AS ref_dc, ISNULL(r.CNNumber,'') AS cn
FROM tblGoodsDeliveryMst r
WHERE r.Dated >= '${RECON_FROM}' AND ISNULL(r.SalesReturn,0) = 1 AND r.DCNo LIKE 'ONV%';`;

async function readRecon(): Promise<Recon> {
  const sets = await gtechBatch(RECON_SQL, 90_000);
  const dRows = sets[0] ?? [];
  const rRows = sets[1] ?? [];
  return {
    dispatches: dRows.map((r) => ({
      dc: str(r.dc),
      date: str(r.dt),
      order: str(r.order_no),
      cn: str(r.cn),
      cancelled: Number(r.cancel) !== 0,
    })),
    returns: rRows.map((r) => ({
      dc: str(r.ret_dc),
      date: str(r.ret_date),
      order: str(r.order_no),
      refDc: str(r.ref_dc),
      cn: str(r.cn),
    })),
  };
}

// ---------- courier card ----------
type PostexLive = Extract<PostexRead, { live: true }>;

// Returns not posted and missing parcels for PostEx, from GTech dispatches (same rules as ecom_recon_couriers.mjs):
//   delivered   = PostEx says Delivered
//   returned    = PostEx says Return (any Return*) or a GTech return is posted
//   returned, no GTech return posted = returns not posted
//   missing     = neither, 30+ days after dispatch
// missing_value is the COD on the matched PostEx parcel (legacy used the Shopify total, which this feed does not carry).
function postexRecon(parcels: PostexParcel[], recon: Recon, today: string) {
  const pByCn = new Map<string, PostexParcel>();
  const pByOrd = new Map<string, PostexParcel>();
  for (const p of parcels) {
    const c = cnKey(p.cn);
    if (c) pByCn.set(c, p);
    const o = orderKey(p.ref);
    if (o) pByOrd.set(o, p);
  }
  const rByDc = new Map<string, ReturnRow>();
  const rByCn = new Map<string, ReturnRow>();
  const rByOrd = new Map<string, ReturnRow>();
  for (const r of recon.returns) {
    if (r.refDc && !rByDc.has(r.refDc)) rByDc.set(r.refDc, r);
    const c = cnKey(r.cn);
    if (c && !rByCn.has(c)) rByCn.set(c, r);
    const o = orderKey(r.order);
    if (o && !rByOrd.has(o)) rByOrd.set(o, r);
  }
  let returnsNotPosted = 0;
  let missing = 0;
  let missingValue = 0;
  for (const d of recon.dispatches) {
    if (d.cancelled || !d.date || d.date < PX_FROM) continue;
    const p = pByCn.get(cnKey(d.cn)) ?? pByOrd.get(orderKey(d.order)) ?? null;
    const r = rByDc.get(d.dc) ?? rByCn.get(cnKey(d.cn)) ?? rByOrd.get(orderKey(d.order)) ?? null;
    const delivered = p?.st === "Delivered";
    const returned = !!p && /^Return/.test(p.st);
    if (delivered && !returned) continue;
    if (r || returned) {
      if (returned && !r) returnsNotPosted++;
      continue;
    }
    if (daysBetween(d.date, today) > 30) {
      missing++;
      missingValue += p?.cod ?? 0;
    }
  }
  return { returnsNotPosted, missing, missingValue: Math.round(missingValue) };
}

// Live courier card: PostEx only. Unknown figures are null (shown as "not read"), never a copied old number.
// Paid and still-owed need one PostEx payment-status call per parcel, which is not read here.
function buildCourierCard(px: PostexLive, recon: Recon | null, reconWhy: string | null, today: string): CourierSummary {
  const live = recon ? postexRecon(px.parcels, recon, today) : null;
  const postexRow: CourierSummary["couriers"][number] = {
    courier: "PostEx",
    first: px.row.first,
    last: px.row.last,
    dispatched: px.row.dispatched,
    delivered: px.row.delivered,
    returned: px.row.returned,
    return_rate: px.row.return_rate,
    recent_return_rate: px.row.recent_return_rate,
    returns_not_posted: live ? live.returnsNotPosted : null,
    missing: live ? live.missing : null,
    missing_value: live ? live.missingValue : null,
    cod_collected: px.row.cod_collected,
    paid: null,
    paid_known: false,
    still_owed: null,
    still_owed_parcels: null,
    owed_basis: "Paid and still owed are not read here: PostEx needs one payment-status call per parcel.",
  };
  const reconNote = live ? " + GTech reconciliation" : ` · GTech reconciliation not read (${reconWhy ?? "not run"})`;
  return {
    generated: `${px.at} PKT · PostEx live${reconNote} · BlueEx and M&P have no live feed, so they are not shown`,
    from: px.from,
    to: px.to,
    recent_months: px.recent_months,
    couriers: [postexRow],
  };
}

// ---------- settled universe ----------
// Shipped PostEx parcels dispatched in [from, cut] whose status is final by now (Delivered or Return).
// Parcels still moving are left out and counted as open.
function settledParcels(parcels: PostexParcel[], from: string, cut: string) {
  const settled: PostexParcel[] = [];
  let open = 0;
  for (const p of parcels) {
    if (!p.date || UNSHIPPED.test(p.st) || p.date < from || p.date > cut) continue;
    if (p.st === "Delivered" || p.st === "Return") settled.push(p);
    else open++;
  }
  return { settled, open };
}

type Row = { ret: boolean; o: Journey | null };
type JRow = { ret: boolean; o: Journey };
const rateRet = (rs: { ret: boolean }[]) => {
  const n = rs.length;
  const ret = rs.filter((r) => r.ret).length;
  return { n, ret, rto_pct: pc(ret, n) };
};
const merch = (o: Journey) => (o.sub != null ? o.sub : o.total);
const rateO = (rs: JRow[]) => {
  const base = rateRet(rs);
  const avgs = rs.map((r) => merch(r.o)).filter((x): x is number => x != null);
  return { ...base, avg_order: ri(mean(avgs)) };
};

// ---------- RTO by channel ----------
function buildByChannel(
  parcels: PostexParcel[],
  orders: Map<string, Journey>,
  uniFrom: string,
  cut: string,
  today: string,
  rm: RtoMetrics | null,
): RtoByChannel {
  const { settled, open } = settledParcels(parcels, uniFrom, cut);
  const rows = settled.map((p) => {
    const o = orders.get(orderKey(p.ref)) ?? null;
    const channel = !o ? "not_in_pull" : o.has_journey ? o.channel : "unknown";
    return { ret: p.st === "Return", o, channel };
  });
  const known = rows.filter((r) => r.channel !== "unknown" && r.channel !== "not_in_pull");
  const coverage = pc(known.length, rows.length);
  const available = coverage != null && coverage >= GATE_PCT;

  const groups = new Map<string, Row[]>();
  for (const r of known) {
    const list = groups.get(r.channel) ?? [];
    list.push(r);
    groups.set(r.channel, list);
  }
  const by_channel = [...groups].map(([channel, rs]) => ({
    channel,
    ...rateRet(rs),
    share_pct: pc(rs.length, rows.length),
    low_n: rs.length < MIN_CHANNEL_N,
  }));
  by_channel.sort((a, b) => b.n - a.n);
  const by_channel_courier = [...groups]
    .map(([channel, rs]) => ({ channel, courier: "PostEx", ...rateRet(rs) }))
    .filter((x) => x.n >= MIN_PAIR_N)
    .sort((a, b) => a.channel.localeCompare(b.channel) || b.n - a.n);

  const noJourney = rows.filter((r) => r.channel === "unknown");
  const notInPull = rows.filter((r) => r.channel === "not_in_pull");
  const blended = rateRet(rows);
  const headline = rm ? rm.rto_pct : null;
  const gap = headline != null && blended.rto_pct != null ? r1(blended.rto_pct - headline) : null;
  const universeWindow = `${uniFrom}..${cut}`;

  return {
    generated: pktStamp(pktNow()),
    as_of: today,
    available,
    reason: available ? null : `journey coverage ${coverage ?? 0}% is under the ${GATE_PCT}% gate`,
    settled_cut: cut,
    universe_window: universeWindow,
    universe_n: rows.length,
    known_channel_n: known.length,
    open_n: open,
    coverage_pct: coverage ?? 0,
    min_channel_n: MIN_CHANNEL_N,
    by_channel,
    by_channel_courier,
    unattributed: {
      share_pct: pc(rows.length - known.length, rows.length) ?? 0,
      no_journey: { ...rateRet(noJourney), meaning: "order in the Shopify pull but customerJourneySummary empty (draft, phone or app order, or blocked trackers)" },
      not_in_pull: { ...rateRet(notInPull), meaning: "PostEx order reference not found in the Shopify pull (non-MND references, or created before the window)" },
    },
    reconciliation: {
      join_universe: universeWindow,
      join_blended_rto_pct: blended.rto_pct,
      join_n: blended.n,
      headline_rto_pct: headline,
      headline_window: rm?.settled_window ?? null,
      gap_points: gap,
      explanation:
        gap == null
          ? "The GTech headline is not available, so there is nothing to compare with."
          : Math.abs(gap) <= 2
            ? "Within 2 points of the GTech headline."
            : `The PostEx universe is PostEx parcels only; the GTech headline covers every courier (${rm?.settled_window ?? "?"}). A gap of ${gap} points is expected from the courier mix and the window. Do not read it as courier performance.`,
    },
    channel_rule: CHANNEL_RULE,
    caveat:
      (available ? "" : `NOT AVAILABLE FOR DECISIONS: journey coverage ${coverage ?? 0}% is under the ${GATE_PCT}% gate. Numbers below are shown only so the gap is visible. `) +
      "Channel = Shopify last-click acquisition source of the order (lastVisit, else firstVisit), not platform-reported conversions. RTO = PostEx Return status on settled parcels only (dispatched " +
      RESOLVE_LAG_DAYS +
      "+ days ago and Delivered or Return by now). BlueEx and M&P are not in this universe: they have no per-parcel status feed here. Channels under " +
      MIN_CHANNEL_N +
      " settled parcels are low n and must not be quoted as a rate.",
  };
}

// ---------- Returns & Optimisation report ----------
const CH: Record<string, string> = {
  meta: "Meta",
  google: "Google",
  direct: "Direct",
  mergn: "Mergn (CRM)",
  snapchat: "Snapchat",
  tiktok: "TikTok",
  other: "Other referrers",
  unknown: "Unattributed",
};
const PAY: Record<string, string> = { cod: "COD", prepaid: "Prepaid", unknown: "Unknown" };
const custOf = (o: Journey) => (o.idx == null ? "Unknown" : o.idx <= 1 ? "First order" : "Repeat customer");
const band = (v: number | null) =>
  v == null ? null : v < 2000 ? "Under Rs 2,000" : v < 3500 ? "Rs 2,000-3,499" : v < 5000 ? "Rs 3,500-4,999" : "Rs 5,000+";
const unitsOf = (o: Journey) => (o.units == null ? null : o.units <= 1 ? "1 unit" : o.units === 2 ? "2 units" : "3+ units");
const cityOf = (o: Journey) => (o.city ? title(o.city) : null);
const isExchange = (o: Journey) => o.codes.some((c) => /EXCHANGE/.test(c));
const paidSocial = (o: Journey) => ["meta", "snapchat", "tiktok"].includes(o.channel);
const ymMinus = (ym: string, k: number) => {
  let [y, m] = ym.split("-").map(Number);
  m -= k;
  while (m <= 0) {
    m += 12;
    y--;
  }
  return `${y}-${String(m).padStart(2, "0")}`;
};

type CutOpts = { order?: string[]; top?: number; note?: string };
function cutBy(label: string, keyFn: (o: Journey) => string | string[] | null, joined: JRow[], opts: CutOpts = {}): RtoCut {
  const g = new Map<string, JRow[]>();
  for (const r of joined) {
    const k0 = keyFn(r.o);
    const ks = Array.isArray(k0) ? k0 : [k0];
    for (const k of ks) {
      if (k == null || k === "") continue;
      const list = g.get(k) ?? [];
      list.push(r);
      g.set(k, list);
    }
  }
  let rows = [...g].map(([k, rs]) => ({
    label: k,
    ...rateO(rs),
    share_pct: pc(rs.length, joined.length),
    low_n: rs.length < LOW_N,
  }));
  rows = rows.filter((r) => r.n >= MIN_ROW_N);
  if (opts.order) {
    const order = opts.order;
    rows.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
  } else {
    rows.sort((a, b) => b.n - a.n);
  }
  if (opts.top) rows = rows.slice(0, opts.top);
  return { label, note: opts.note ?? "", rows };
}

type LeverDef = {
  title: string;
  action: string;
  owner?: string;
  segLabel: string;
  seg: (o: Journey) => boolean;
  ref?: (o: Journey) => boolean;
  refLabel?: string;
  share?: number;
  method?: string;
};
type LeverOut = RtoReport["levers"][number];
type LeverRec = { lever: LeverOut; signal: boolean; n: number };

function buildReport(args: {
  orders: Journey[];
  universe: Row[];
  uniFrom: string;
  cut: string;
  today: string;
  rm: RtoMetrics | null;
  byChannel: RtoByChannel;
  costRet: number;
  costBasis: string;
  returnsPosted30: number;
}): RtoReport {
  const { orders, universe, uniFrom, cut, today, rm, costRet, costBasis, returnsPosted30 } = args;
  // A saved return is valued at the cost per return alone: the contribution margin (poas.json) is not in mendeez-live.
  const valueOf = (_avgOrder: number | null) => costRet;
  const d30 = addDays(today, -30);
  const d90 = addDays(today, -90);

  const joined: JRow[] = universe.filter((r): r is JRow => r.o != null);
  const coverage = pc(joined.length, universe.length);
  const available = coverage != null && coverage >= GATE_PCT;
  const blended = rateRet(universe);
  const bl = blended.rto_pct ?? 0;

  // cuts
  const cuts: Record<string, RtoCut> = {
    channel: cutBy("Acquisition channel", (o) => CH[o.channel] ?? title(o.channel), joined, {
      note: "Shopify last-click source of the order (lastVisit, else firstVisit). Platforms claim more orders than last-click gives them, so a channel with few last-click parcels is not proof it drives few orders.",
    }),
    payment: cutBy("Payment", (o) => PAY[o.pay] ?? "Unknown", joined, {
      order: ["COD", "Prepaid", "Unknown"],
      note: "From the Shopify payment gateway on the order (Cash on Delivery against card, wallet or bank).",
    }),
    customer: cutBy("Customer", (o) => custOf(o), joined, {
      order: ["First order", "Repeat customer", "Unknown"],
      note: "Shopify's customer order index at the time of the order: 1 = that customer's first order.",
    }),
    courier: cutBy("Courier", () => "PostEx", joined, {
      note: "PostEx is the only courier with a per-parcel status feed here, so this universe is PostEx parcels only.",
    }),
    city: cutBy("City", (o) => cityOf(o), joined, {
      top: 14,
      note: "Top cities by settled parcels; cities under " + MIN_ROW_N + " parcels are not shown. City as typed at checkout, lightly normalised.",
    }),
    category: cutBy("Category", (o) => o.types, joined, {
      note: "An order counts in every category it contains (first 8 line items read), so the rows overlap.",
    }),
    value: cutBy("Order value", (o) => band(merch(o)), joined, {
      order: ["Under Rs 2,000", "Rs 2,000-3,499", "Rs 3,500-4,999", "Rs 5,000+"],
      note: "Merchandise after discounts, before the delivery fee.",
    }),
    units: cutBy("Units", (o) => unitsOf(o), joined, { order: ["1 unit", "2 units", "3+ units"] }),
    discount: cutBy("Discount code", (o) => (o.codes.length ? "Code used" : "No code"), joined, {
      order: ["Code used", "No code"],
      note: "Automatic discounts (B2G1 etc.) carry no code and sit under No code.",
    }),
  };

  // combos: channel x payment x customer
  const cg = new Map<string, JRow[]>();
  for (const r of joined) {
    const o = r.o;
    if (!CH[o.channel] || o.channel === "unknown" || o.channel === "other" || o.pay === "unknown" || o.idx == null) continue;
    const k = `${CH[o.channel]} · ${PAY[o.pay] ?? "Unknown"} · ${custOf(o).toLowerCase()}`;
    const list = cg.get(k) ?? [];
    list.push(r);
    cg.set(k, list);
  }
  const combos = [...cg]
    .map(([label, rs]) => ({ label, ...rateO(rs) }))
    .filter((c) => c.n >= MIN_ROW_N)
    .sort((a, b) => (b.rto_pct ?? 0) - (a.rto_pct ?? 0))
    .slice(0, 10);

  // recent volume (last 30 days, not cancelled, exchanges excluded)
  const recentAll = orders.filter((o) => !o.cancelled && o.created >= d30 && o.created <= today);
  const recent = recentAll.filter((o) => !isExchange(o));
  const exchange30 = recentAll.length - recent.length;

  // levers (upper bounds, ranked by Rs per month)
  const levers: LeverRec[] = [];
  const lever = (def: LeverDef): LeverRec => {
    const seg = rateO(joined.filter((r) => def.seg(r.o)));
    const ref = def.ref ? rateO(joined.filter((r) => def.ref?.(r.o))) : { ...blended, avg_order: null };
    const n30 = recent.filter((o) => def.seg(o)).length;
    const gap = seg.rto_pct != null && ref.rto_pct != null ? r1(seg.rto_pct - ref.rto_pct) : null;
    const share = def.share ?? 1;
    const avoid = gap != null && gap > 0 ? (n30 * share * gap) / 100 : 0;
    const val = valueOf(seg.avg_order);
    return {
      signal: gap != null && gap > 0,
      n: seg.n,
      lever: {
        rank: 0,
        title: def.title,
        action: def.action,
        owner: def.owner ?? "",
        segment: def.segLabel,
        rto_pct: seg.rto_pct,
        reference: def.refLabel ?? "all settled parcels",
        reference_pct: ref.rto_pct,
        orders_per_month: n30,
        avoidable_returns_per_month: r1(avoid),
        rs_per_month_upper: ri(avoid * val) ?? 0,
        low_n: seg.n < LOW_N || (def.ref ? ref.n < LOW_N : false),
        method:
          def.method ??
          "orders/month in the segment x (segment RTO - reference RTO) x (cost per return + margin x the segment's average order)",
      },
    };
  };
  levers.push(
    lever({
      title: "Confirm first-order COD parcels from paid social before dispatch",
      segLabel: "COD · first order · acquired by Meta / Snapchat / TikTok",
      seg: (o) => o.pay === "cod" && o.idx === 1 && paidSocial(o),
      action: "WhatsApp or call confirmation before the parcel leaves; hold unconfirmed orders 24h, then cancel. An ops step, not an ad change.",
      owner: "ops",
    }),
  );
  const prepaidObs = lever({
    title: "Prepaid parcels return far less than COD - but prepaid customers self-select",
    segLabel: "COD parcels",
    seg: (o) => o.pay === "cod",
    ref: (o) => o.pay === "prepaid",
    refLabel: "prepaid parcels",
    share: 0.1,
    action: "Prepaid incentive at checkout (extra Rs 100-150 off, or free delivery for card, wallet or bank). Shown for every 10% of COD orders that move.",
    owner: "e-com / Shopify",
    method: "10% of COD orders/month x (COD RTO - prepaid RTO) x (cost per return + margin x average COD order).",
  });
  const hotCities = cuts.city.rows.filter((r) => r.n >= MIN_ROW_N && r.rto_pct != null && r.rto_pct >= bl + 5);
  if (hotCities.length) {
    let avoid = 0;
    let n30 = 0;
    let rsv = 0;
    for (const c of hotCities) {
      const m = recent.filter((o) => cityOf(o) === c.label).length;
      n30 += m;
      const a = (m * ((c.rto_pct ?? 0) - bl)) / 100;
      avoid += a;
      rsv += a * valueOf(c.avg_order);
    }
    const n = hotCities.reduce((t, c) => t + c.n, 0);
    const ret = hotCities.reduce((t, c) => t + c.ret, 0);
    levers.push({
      signal: true,
      n,
      lever: {
        rank: 0,
        title: "High-return cities: " + hotCities.map((c) => `${c.label} ${c.rto_pct}%`).join(", "),
        action: "Confirmation call or prepaid-only for these cities; check which courier serves them and whether the address is complete.",
        owner: "ops",
        segment: `${hotCities.length} cities at 5+ pts over the blended rate`,
        rto_pct: pc(ret, n),
        reference: "all settled parcels",
        reference_pct: bl,
        orders_per_month: n30,
        avoidable_returns_per_month: r1(avoid),
        rs_per_month_upper: ri(rsv) ?? 0,
        low_n: hotCities.some((c) => c.low_n),
        method: "per city: orders/month x (city RTO - blended RTO) x (cost per return + margin x the city's average order), summed",
      },
    });
  }
  const hotCats = cuts.category.rows.filter((r) => r.n >= LOW_N && r.rto_pct != null && r.rto_pct >= bl + 4);
  if (hotCats.length) {
    let avoid = 0;
    let n30 = 0;
    let rsv = 0;
    for (const c of hotCats) {
      const m = recent.filter((o) => o.types.includes(c.label)).length;
      n30 += m;
      const a = (m * ((c.rto_pct ?? 0) - bl)) / 100;
      avoid += a;
      rsv += a * valueOf(c.avg_order);
    }
    const n = hotCats.reduce((t, c) => t + c.n, 0);
    const ret = hotCats.reduce((t, c) => t + c.ret, 0);
    levers.push({
      signal: true,
      n,
      lever: {
        rank: 0,
        title: "High-return categories: " + hotCats.map((c) => `${c.label} ${c.rto_pct}%`).join(", "),
        action: "Find what is refused at the door for these: size guide, true-to-photo colour, fit notes on the product page; confirm before dispatch when the basket is only these.",
        owner: "e-com / merchandising",
        segment: `${hotCats.length} categories at 4+ pts over the blended rate`,
        rto_pct: pc(ret, n),
        reference: "all settled parcels",
        reference_pct: bl,
        orders_per_month: n30,
        avoidable_returns_per_month: r1(avoid),
        rs_per_month_upper: ri(rsv) ?? 0,
        low_n: hotCats.some((c) => c.low_n),
        method: "per category: orders containing it/month x (category RTO - blended RTO) x (cost per return + margin x average order), summed; orders with two hot categories count twice",
      },
    });
  }
  const u3 = cuts.units.rows.find((r) => r.label === "3+ units");
  if (u3 && u3.n >= LOW_N && (u3.rto_pct ?? 0) >= bl + 4) {
    levers.push(
      lever({
        title: "Confirm 3+ unit orders before dispatch",
        segLabel: "orders with 3+ units",
        seg: (o) => o.units >= 3,
        action: "Confirmation step for big baskets: more refusals at the door when the bill is large, and COD cannot be part-delivered.",
        owner: "ops",
      }),
    );
  }
  const leversOut = levers
    .filter((l) => l.signal)
    .sort((a, b) => b.lever.rs_per_month_upper - a.lever.rs_per_month_upper)
    .map((l, i) => ({ ...l.lever, rank: i + 1 }));
  const noSignal = levers
    .filter((l) => !l.signal)
    .map((l) => `${l.lever.title} (${l.lever.rto_pct ?? "?"}% vs ${l.lever.reference_pct ?? "?"}% - no excess returns)`);

  // other optimisations (last 30 days, not cancelled)
  const withSub = recent.filter((o) => merch(o) != null);
  const under = withSub.filter((o) => (merch(o) ?? 0) >= FREE_SHIP_PKR - FREE_SHIP_BAND_PKR && (merch(o) ?? 0) < FREE_SHIP_PKR);
  const gapAvg = mean(under.map((o) => FREE_SHIP_PKR - (merch(o) ?? 0)));
  const free_shipping = {
    threshold_pkr: FREE_SHIP_PKR,
    band_pkr: FREE_SHIP_BAND_PKR,
    orders_n: under.length,
    orders_30d_n: withSub.length,
    share_pct: pc(under.length, withSub.length) ?? 0,
    avg_gap_pkr: ri(gapAvg) ?? 0,
    upside_if_half_cross_pkr: ri(0.5 * under.length * (gapAvg ?? 0)) ?? 0,
    note: `Orders whose merchandise landed within Rs ${FREE_SHIP_BAND_PKR} under the Rs ${FREE_SHIP_PKR.toLocaleString("en-US")} free-delivery line. Upside = half of them adding just enough to cross (merchandise only; the delivery fee on those orders is given up). A cart bar "add Rs X for free delivery" is the usual fix.`,
  };
  const coded = recent.filter((o) => o.codes.length > 0);
  const discAny = recent.filter((o) => (o.disc ?? 0) > 0);
  const sumDisc = recent.reduce((t, o) => t + (o.disc ?? 0), 0);
  const sumGross = recent.reduce((t, o) => t + (merch(o) ?? 0) + (o.disc ?? 0), 0);
  const codeG = new Map<string, { code: string; n: number; disc: number }>();
  for (const o of coded) {
    const c = String(o.codes[0]).trim();
    const g = codeG.get(c) ?? { code: c, n: 0, disc: 0 };
    g.n++;
    g.disc += o.disc ?? 0;
    codeG.set(c, g);
  }
  const discounts = {
    orders_with_code_pct: pc(coded.length, recent.length),
    orders_discounted_pct: pc(discAny.length, recent.length),
    discount_rate_pct: pc(sumDisc, sumGross),
    discount_pkr: ri(sumDisc) ?? 0,
    auto_only_n: Math.max(0, discAny.length - coded.length),
    top_codes: [...codeG.values()]
      .sort((a, b) => b.n - a.n)
      .slice(0, 8)
      .map((c) => ({ code: c.code, n: c.n, disc_pkr: ri(c.disc) ?? 0 })),
    note: `Last 30 days, not cancelled; ${exchange30} exchange orders (EXCHANGE ORDER codes, 100% off) excluded. Discount rate = discounts / (merchandise + discounts). Orders discounted with no code = automatic discounts.`,
  };
  const months = [5, 4, 3, 2, 1, 0].map((k) => ymMinus(today.slice(0, 7), k));
  const prepaid_by_month = months.map((ym) => {
    const os = orders.filter((o) => o.created.slice(0, 7) === ym && !o.cancelled);
    const known = os.filter((o) => o.pay !== "unknown");
    return { ym, n: os.length, prepaid_pct: pc(known.filter((o) => o.pay === "prepaid").length, known.length) };
  });
  const repeat_by_month = months.map((ym) => {
    const os = orders.filter((o) => o.created.slice(0, 7) === ym && !o.cancelled);
    const known = os.filter((o) => o.idx != null);
    return { ym, n: os.length, repeat_pct: pc(known.filter((o) => (o.idx ?? 0) > 1).length, known.length) };
  });
  const avgOf = (f: (o: Journey) => boolean) => ri(mean(recent.filter(f).map((o) => merch(o)).filter((x): x is number => x != null))) ?? 0;
  const aov = {
    cod: avgOf((o) => o.pay === "cod"),
    prepaid: avgOf((o) => o.pay === "prepaid"),
    first_order: avgOf((o) => o.idx === 1),
    repeat: avgOf((o) => (o.idx ?? 0) > 1),
    all: avgOf(() => true),
  };
  const cancel_by_month = months.map((ym) => {
    const os = orders.filter((o) => o.created.slice(0, 7) === ym);
    const c = os.filter((o) => o.cancelled).length;
    return { ym, n: os.length, cancelled: c, pct: pc(c, os.length) };
  });
  const reasons = new Map<string, number>();
  for (const o of orders) {
    if (!o.cancelled || o.created < d90) continue;
    const k = o.cancel_reason || "UNSPECIFIED";
    reasons.set(k, (reasons.get(k) ?? 0) + 1);
  }
  const cancellations = {
    by_month: cancel_by_month,
    reasons_90d: [...reasons].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n),
    note: "Orders cancelled in Shopify (before or instead of dispatch): a different leak from courier returns. Reason as set by whoever cancelled. The first month shown may be partly outside the pull window.",
  };

  // headline
  const settledMonths = (rm?.by_month ?? []).filter((m) => m.settled);
  const latest = settledMonths[settledMonths.length - 1] ?? null;
  const prior = settledMonths[settledMonths.length - 2] ?? null;
  const recentPay = recent.filter((o) => o.pay !== "unknown");
  const created30 = orders.filter((o) => o.created >= d30 && o.created <= today);
  const canc30 = created30.filter((o) => o.cancelled);
  const costTotal = (n: number) => ri(n * costRet) ?? 0;
  const headline = {
    rto_pct: rm ? rm.rto_pct : bl,
    universe_rto_pct: bl,
    settled_window: rm?.settled_window ?? `${uniFrom}..${cut}`,
    latest_settled: latest ? { ym: latest.ym, rto_pct: latest.rto_pct ?? 0, n: latest.n } : null,
    prior_settled: prior ? { ym: prior.ym, rto_pct: prior.rto_pct ?? 0, n: prior.n } : null,
    returns_last_30d_n: returnsPosted30,
    returns_last_30d_cost_pkr: costTotal(returnsPosted30),
    cost_per_return_pkr: costRet,
    cost_basis: costBasis,
    prepaid_share_30d_pct: pc(recentPay.filter((o) => o.pay === "prepaid").length, recentPay.length),
    cod_share_30d_pct: pc(recentPay.filter((o) => o.pay === "cod").length, recentPay.length),
    orders_30d_n: recent.length,
    cancelled_30d_n: canc30.length,
    cancelled_30d_pct: pc(canc30.length, created30.length),
  };
  const trend = (rm?.by_month ?? []).map((m) => ({
    ym: m.ym,
    n: m.n,
    ret: m.ret,
    rto_pct: m.rto_pct ?? 0,
    settled: !!m.settled,
  }));

  const honesty = [
    `Courier RTO on settled PostEx parcels only (dispatched ${RESOLVE_LAG_DAYS}+ days ago and Delivered or Return by now; parcels still moving are left out): universe ${uniFrom}..${cut}, ${universe.length} parcels, ${coverage ?? 0}% joined to a Shopify order.`,
    `Rows under ${MIN_ROW_N} parcels are hidden; rows under ${LOW_N} are flagged low n and must not be quoted as a rate. Order values are the original Shopify amounts (not post-refund totals).`,
    "Levers are upper bounds: if this segment returned at the reference rate, applied to last-30-day order volume. Not a forecast; the real effect of a confirmation step or a prepaid incentive has to be measured.",
    `Cost per return Rs ${costRet} is ${costBasis === "ASSUMPTION" ? "an assumption (ecom_targets setting, returns.cost_per_return_pkr): replace it with the real two-way courier charge from finance" : costBasis === "unset" ? "not set (the ecom_targets setting is missing): values are shown at Rs 0 and are not money" : `from the ecom_targets setting (${costBasis})`}. The contribution margin is not available here, so a saved return is valued at the cost alone.`,
    "The returns count in the headline is every posted GTech return dated in the last 30 days, all couriers. Post-delivery refunds and exchanges are not in it.",
  ];

  return {
    generated: pktStamp(pktNow()),
    as_of: today,
    available,
    reason: available ? null : `journey coverage ${coverage ?? 0}% is under the ${GATE_PCT}% gate`,
    window: {
      universe: `${uniFrom}..${cut}`,
      settled_cut: cut,
      joined_n: joined.length,
      coverage_pct: coverage ?? 0,
      recent_30d: `${d30}..${today}`,
    },
    headline,
    trend,
    cuts,
    combos,
    levers: leversOut,
    levers_no_signal: noSignal,
    levers_note:
      "Ranked by the Rs an upper-bound fix is worth per month. Each lever names its segment, the reference it is compared to, the last-30-day volume and the calculation: read it before acting. A saved return is valued at the parcel cost not spent, which assumes the sale that then lands is incremental.",
    observations: [
      {
        title: prepaidObs.lever.title,
        text: `COD parcels return at ${prepaidObs.lever.rto_pct ?? "?"}% vs ${prepaidObs.lever.reference_pct ?? "?"}% for prepaid (settled, n ${prepaidObs.n} COD). This is not a lever with a predictable outcome: prepaid customers self-select, so a COD customer nudged into prepaying will not reach that rate, and an incentive costs margin and can lose the sale. If 10% of COD orders moved and behaved like today's prepaid customers it would be worth about Rs ${prepaidObs.lever.rs_per_month_upper.toLocaleString("en-US")} a month: a ceiling, not a forecast. Test any prepaid incentive on a small cohort and measure net margin.`,
      },
    ],
    data_age_warning: `Based on PostEx parcels dispatched ${uniFrom} to ${cut} (settled, 3.5 to 8 months old): campaigns, products, couriers and policies may have changed since. Lever values are upper bounds on last-30-day volumes at an assumed Rs ${costRet} per return.`,
    scope_note:
      "Covers courier refusals and undelivered parcels (RTO) and pre-dispatch cancellations only, for PostEx parcels. BlueEx and M&P have no per-parcel status feed here. Post-delivery returns and exchanges, and their reasons, are not analysed here yet.",
    cuts_note:
      "One-variable views can mislead: a city or a category can read high because of who buys there. Check the riskiest segments before acting on a single cut.",
    honesty,
    other: { free_shipping, discounts, prepaid_by_month, repeat_by_month, aov, cancellations },
  };
}

// ---------- configuration ----------
type ReturnsCfg = { cost_per_return_pkr?: number; basis?: string };
type Targets = { returns?: ReturnsCfg; next_month?: { month?: string; returns?: ReturnsCfg } };

// Same rule as _ecom_targets.mjs: the next_month block switches on from its month (PKT).
function activeReturnsCost(t: Targets | null): { costRet: number; costBasis: string } {
  const month = pktDay(Date.now()).slice(0, 7);
  const nm = t?.next_month;
  const ret = nm?.month && month >= nm.month && nm.returns ? nm.returns : t?.returns;
  return { costRet: Number(ret?.cost_per_return_pkr) || 0, costBasis: ret?.basis || "unset" };
}

// ---------- orchestration ----------
type Got<T> = { ok: true; value: T } | { ok: false; reason: string };

// Waits for a read up to LOAD_DEADLINE_MS. Never rejects. A read that misses the deadline keeps running in the background.
async function settle<T>(what: string, p: Promise<T>): Promise<Got<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Got<T>>((resolve) => {
    timer = setTimeout(
      () => resolve({ ok: false, reason: `${what} still answering after ${LOAD_DEADLINE_MS / 1000} s` }),
      LOAD_DEADLINE_MS,
    );
  });
  const done = p.then(
    (value): Got<T> => ({ ok: true, value }),
    (e: unknown): Got<T> => {
      console.warn(`[rto-builder] ${what} read failed:`, e instanceof Error ? e.name : "error");
      return { ok: false, reason: `${what} read failed` };
    },
  );
  try {
    return await Promise.race([done, late]);
  } finally {
    clearTimeout(timer);
  }
}

export type ReturnsFeeds = {
  report: RtoReport | null;
  byChannel: RtoByChannel | null;
  couriers: CourierSummary | null;
};

export async function loadReturnsFeeds(metricsP: Promise<RtoMetrics | null>): Promise<ReturnsFeeds> {
  const today = pktDay(Date.now());
  const [px, js, rc, targets] = await Promise.all([
    settle("PostEx", readPostex()),
    settle("Shopify orders", cached<JourneyStore>("rto:orders", TTL.ads, pullOrderJourneys, SERVE_STALE)),
    settle("GTech reconciliation", cached<Recon>("rto:gtech-recon", TTL.stock, readRecon, SERVE_STALE)),
    settle("ecom targets", readAppConfig<Targets>("ecom_targets")),
  ]);
  const rm = await metricsP;

  // PostEx status: a live read or a reason it is not.
  const pxLive: PostexLive | null = px.ok && px.value.live ? px.value : null;
  const pxWhy = !px.ok ? px.reason : px.value.live ? "" : px.value.reason;

  // ---- courier card ----
  let couriers: CourierSummary | null = null;
  if (!pxLive) {
    markFallback(KEY_COURIERS, `PostEx did not answer (${pxWhy}), so the courier card is not shown.`);
  } else {
    const reconWhy = rc.ok ? null : rc.reason;
    couriers = buildCourierCard(pxLive, rc.ok ? rc.value : null, reconWhy, today);
    if (rc.ok) clearFallback(KEY_COURIERS);
    else markFallback(KEY_COURIERS, `The GTech reconciliation did not answer (${rc.reason}), so returns not posted and missing parcels are not read.`);
  }

  // ---- RTO by channel and the report: PostEx parcels joined to Shopify orders ----
  const needWhy = !pxLive ? `PostEx did not answer (${pxWhy})` : !js.ok ? js.reason : null;
  if (!pxLive || !js.ok) {
    const why = needWhy ?? "the inputs did not load";
    markFallback(KEY_BY_CHANNEL, `${why}, so this feed is not shown.`);
    markFallback(KEY_REPORT, `${why}, so this report is not shown.`);
    return { report: null, byChannel: null, couriers };
  }

  const costs = activeReturnsCost(targets.ok ? targets.value : null);
  const orders = js.value;
  const cut = addDays(today, -RESOLVE_LAG_DAYS);
  const uniFrom = addDays(orders.windowFrom, EDGE_DAYS);
  const byChannel = buildByChannel(pxLive.parcels, orders.byName, uniFrom, cut, today, rm);
  clearFallback(KEY_BY_CHANNEL);

  if (!rc.ok) {
    const why = `the GTech reconciliation did not answer (${rc.reason})`;
    markFallback(KEY_REPORT, `${why}, so this report is not shown.`);
    return { report: null, byChannel, couriers };
  }

  // The report puts a rupee figure on every return. Without a saved cost per return that figure would be Rs 0 and look
  // real, so the report is not shown until the cost is set in the app's e-com targets.
  if (!(costs.costRet > 0)) {
    markFallback(KEY_REPORT, "The cost per return is not set in the app's e-com targets, so the returns report is not shown.");
    return { report: null, byChannel, couriers };
  }

  // Settled universe for the report: one row per settled PostEx parcel, with its Shopify order when it has one.
  const { settled } = settledParcels(pxLive.parcels, uniFrom, cut);
  const universe: Row[] = settled.map((p) => ({
    ret: p.st === "Return",
    o: orders.byName.get(orderKey(p.ref)) ?? null,
  }));
  const returnsPosted30 = rc.value.returns.filter((r) => r.date >= addDays(today, -30)).length;
  const report = buildReport({
    orders: [...orders.byName.values()],
    universe,
    uniFrom,
    cut,
    today,
    rm,
    byChannel,
    costRet: costs.costRet,
    costBasis: costs.costBasis,
    returnsPosted30,
  });
  clearFallback(KEY_REPORT);
  return { report, byChannel, couriers };
}
