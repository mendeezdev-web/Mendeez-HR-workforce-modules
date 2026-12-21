// Courier money for the couriers that have no payment feed (BlueEx, M&P, TCS, Leopards, Dex ...). PostEx money is read from
// PostEx itself; for the others the only record of what was paid is the payment statements finance saves. This sets the
// delivered cash-on-delivery parcels GTech dispatched against those statements: what each courier has paid, what it
// still owes, and the mistakes (paid twice, paid a different amount, paid for a parcel that came back, a statement line
// GTech has no parcel for). Port of reconcileCouriers() in the old dashboard (tools/ecom_recon_couriers.mjs), limited to
// the money side. Pure: the same inputs always give the same answer.
//
// What this cannot see that the old one could: Shopify and PostEx. A parcel counts as delivered when a statement paid it
// or the courier's own file says delivered, and every delivered parcel is taken as cash on delivery for its GTech
// challan value. A prepaid order on a courier file marked delivered would be counted as owed; finance marks those
// "paid outside the statements".

import type { CourierCat, Shipment } from "@/lib/types";

export const MONEY_DUE_DAYS = 14;
export const MONEY_MISSING_DAYS = 30;
export const MARK_STATES = { claimed: "Claimed with the courier", written_off: "Written off", paid_elsewhere: "Paid outside the statements" } as const;
export type MarkState = keyof typeof MARK_STATES;
export type Mark = { state: MarkState; note: string; by: string; by_name: string; at: string };
export type MoneySettings = Record<string, { charge_per_parcel?: number }>;

/** Shopify's word on an order: [cod 1/0, order total, paid 1/0, cancelled 1/0, delivered 1/0, failed 1/0], keyed MND-123456. */
export type ShopifyOrders = Record<string, [number, number, number, number, number, number]>;

export type StatementMoneyLine = { courier: string; cn: string; order: string; cod: number; charges: number; paid: number; date: string; ref: string; upload: number; file: string };

const N = (v: unknown) => String(v ?? "").toUpperCase().replace(/\s/g, "");
const cnOf = (v: unknown) => { const c = String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, ""); return /^(DOESNOTEXIST|NA|NONE|NULL|NIL|0+)$/.test(c) ? "" : c; };
/** MND-182623, mnd182623 and #182623_1 are one Shopify order. */
export const ordOf = (v: unknown) => {
  const t = N(v);
  let m = t.match(/MND-?(\d{5,})/);
  if (m) return `MND-${m[1]}`;
  m = t.match(/^#?(\d{5,7})(_\d+)?$/);
  return m ? `MND-${m[1]}` : "";
};
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 864e5;
const r0 = (n: number) => Math.round(n);

export function courierName(raw: unknown): string {
  const t = String(raw ?? "").toLowerCase();
  if (/postex/.test(t)) return "PostEx";
  if (/blue ?ex/.test(t)) return "BlueEx";
  if (/m ?& ?p|mnp/.test(t)) return "M&P";
  if (/leopard/.test(t)) return "Leopards";
  if (/\btcs\b/.test(t)) return "TCS";
  if (/\bdex\b/.test(t)) return "Dex"; // Dex courier: no payment feed, paid by statement (bug doc tab 93)
  if (/staff/.test(t)) return "Staff sale";
  if (/advance|self|test|manual/.test(t)) return "Other";
  return t.trim() ? "Other" : "No courier";
}

/** The key a mark is kept under: courier + CN, else order, else challan. */
export const markKey = (courier: string, g: { cn: string; order: string; dc: string }) =>
  `${courier}|${cnOf(g.cn).replace(/[^A-Z0-9-]/g, "") || ordOf(g.order) || N(g.dc).replace(/[^A-Z0-9-]/g, "")}`;

export type MoneyRow = { courier: string; order: string; cn: string; sent: string; days: number; value: number; key: string; mark: MarkState | ""; note: string };
export type MoneyIssue = { courier: string; order: string; cn: string; sent: string; value: number; paid?: number; courier_cod?: number; diff?: number; stmt: string; ret_dc?: string };
export type CourierMoney = {
  courier: string; dispatched: number; delivered: number; returned: number; missing: number; missing_value: number; in_flight: number;
  cod_delivered: number; stmt_parcels: number; stmt_paid: number; stmt_charges: number; stmt_cod: number; stmt_from: string; stmt_to: string;
  unpaid_parcels: number; unpaid_cod: number; marked: Partial<Record<MarkState, number>>; marked_cod: number;
  charge_per_parcel: number | null; owed_est: number; paid_known: boolean; return_rate: number | null;
};
export type MoneyResult = {
  couriers: CourierMoney[];
  unpaid: MoneyRow[];
  paid_twice: MoneyIssue[];
  amount_mismatch: MoneyIssue[];
  paid_for_returned: MoneyIssue[];
  returned_after_delivery: MoneyIssue[];
  not_in_gtech: MoneyIssue[];
  statements: number;
  /** false when Shopify could not be read, so cash on delivery was assumed for every delivered parcel */
  shopify_known: boolean;
};

export function courierMoney(input: {
  shipments: Shipment[];
  /** the courier's own latest word per CN (key = CN) or per order (key = "O:" + order), from the saved courier files */
  fileCat: Map<string, CourierCat>;
  lines: StatementMoneyLine[];
  marks: Record<string, Mark>;
  settings: MoneySettings;
  today: string;
  /** null when Shopify could not be read: every delivered parcel is then taken as cash on delivery */
  shopify?: ShopifyOrders | null;
}): MoneyResult {
  const { shipments, fileCat, marks, settings, today } = input;
  const shop = input.shopify ?? null;
  const lines = input.lines.map((l) => ({ ...l, courier: courierName(l.courier), used: false }));
  const byKey = new Map<string, typeof lines>();
  const seenLine = new Set<string>();
  const kept: typeof lines = [];
  for (const l of lines) {
    const cn = N(l.cn), ord = ordOf(l.order);
    if (!cn && !ord) continue;
    // the same line on the same statement uploaded again counts once
    const dk = `${l.courier}|${cn || ord}|${N(l.ref)}|${Math.round(l.paid)}`;
    if (seenLine.has(dk)) continue;
    seenLine.add(dk);
    kept.push(l);
    for (const k of [cn, ord]) if (k) byKey.set(k, [...(byKey.get(k) || []), l]);
  }
  const payOf = (c: string, g: Shipment, o: string) => {
    for (const k of [N(g.cn), o]) {
      const a = k ? byKey.get(k) : undefined;
      const m = a?.filter((l) => l.courier === c || l.courier === "Other");
      if (m && m.length) return m;
    }
    return null;
  };
  const fileOf = (g: Shipment, o: string) => fileCat.get(cnOf(g.cn)) ?? (o ? fileCat.get(`O:${o}`) : undefined);

  const C = new Map<string, CourierMoney>();
  const K = (c: string): CourierMoney => {
    let k = C.get(c);
    if (!k) { k = { courier: c, dispatched: 0, delivered: 0, returned: 0, missing: 0, missing_value: 0, in_flight: 0, cod_delivered: 0, stmt_parcels: 0, stmt_paid: 0, stmt_charges: 0, stmt_cod: 0, stmt_from: "", stmt_to: "", unpaid_parcels: 0, unpaid_cod: 0, marked: {}, marked_cod: 0, charge_per_parcel: null, owed_est: 0, paid_known: false, return_rate: null }; C.set(c, k); }
    return k;
  };
  const out: MoneyResult = { couriers: [], unpaid: [], paid_twice: [], amount_mismatch: [], paid_for_returned: [], returned_after_delivery: [], not_in_gtech: [], statements: new Set(kept.map((l) => l.upload)).size, shopify_known: !!shop };
  const moneySeen = new Set<string>();
  const cashSeen = new Set<string>();

  for (const g of shipments) {
    if (g.cancelled) continue;
    const c = courierName(g.courier);
    if (c === "Staff sale" || c === "PostEx") continue;
    const o = ordOf(g.order);
    const k = K(c);
    k.dispatched++;
    // an order split over two challans with the same CN carries its value once
    const s = shop && o ? shop[o] : undefined;
    const isCod = s ? s[0] === 1 : true;
    let value = Number(s ? s[1] : g.net) || 0;
    const mk = `${o || g.dc}|${cnOf(g.cn)}`;
    if (moneySeen.has(mk)) value = 0; else moneySeen.add(mk);
    const pl = payOf(c, g, o);
    if (pl) pl.forEach((l) => { l.used = true; });
    const cat = fileOf(g, o);
    // Shopify marks a cash-on-delivery order paid when the courier reports it delivered
    const cDelivered = !!(pl && pl.some((l) => l.paid > 0 || l.cod > 0)) || cat === "delivered" || !!(s && ((s[0] === 1 && s[2] === 1) || s[4] === 1));
    // the courier's own file speaks first; failing that, Shopify's fulfilment saying every attempt failed
    const cReturned = cat === "returned" || (!cat && !!s && s[5] === 1);
    const hasReturn = !!g.ret_dc;
    // the courier delivered it but GTech holds a return: a customer return after delivery, or a return keyed on the wrong parcel
    if (hasReturn && cDelivered && !cReturned) out.returned_after_delivery.push({ courier: c, order: o, cn: g.cn, sent: g.date, value, ret_dc: g.ret_dc, stmt: pl ? (pl[0].ref || pl[0].file) : "" });
    if (cDelivered && !cReturned) {
      // an order's cash is counted once, on its first delivered parcel
      if (o) { if (cashSeen.has(o)) value = 0; else cashSeen.add(o); }
      k.delivered++;
      if (isCod) k.cod_delivered += value;
      if (isCod && c !== "Other" && c !== "No courier" && value > 0) {
        if (pl) {
          k.stmt_parcels++;
          k.stmt_paid += pl.reduce((a, l) => a + l.paid, 0);
          k.stmt_charges += pl.reduce((a, l) => a + l.charges, 0);
          k.stmt_cod += pl[0].cod;
          if (pl.length > 1) out.paid_twice.push({ courier: c, order: o, cn: g.cn, sent: g.date, value, paid: pl.reduce((a, l) => a + l.paid, 0), stmt: pl.map((l) => l.ref || `#${l.upload}`).join(" + ") });
          if (pl[0].cod > 0 && Math.abs(pl[0].cod - value) > 5) out.amount_mismatch.push({ courier: c, order: o, cn: g.cn, sent: g.date, value, courier_cod: pl[0].cod, diff: pl[0].cod - value, stmt: pl[0].ref || pl[0].file });
        } else if (days(g.date, today) > MONEY_DUE_DAYS) {
          const key = markKey(c, g);
          const mark = marks[key];
          const row: MoneyRow = { courier: c, order: o, cn: g.cn, sent: g.date, days: Math.round(days(g.date, today)), value, key, mark: mark?.state ?? "", note: mark?.note ?? "" };
          if (mark && mark.state !== "claimed") { k.marked[mark.state] = (k.marked[mark.state] || 0) + 1; k.marked_cod += value; }
          else { k.unpaid_parcels++; k.unpaid_cod += value; }
          out.unpaid.push(row);
        }
      }
    } else if (hasReturn || cReturned) {
      k.returned++;
      if (pl) out.paid_for_returned.push({ courier: c, order: o, cn: g.cn, sent: g.date, value, paid: pl.reduce((a, l) => a + l.paid, 0), ret_dc: g.ret_dc, stmt: pl[0].ref || pl[0].file });
    } else if (days(g.date, today) > MONEY_MISSING_DAYS) {
      k.missing++;
      k.missing_value += value;
    } else k.in_flight++;
  }
  for (const l of kept) if (!l.used) out.not_in_gtech.push({ courier: l.courier, order: l.order, cn: l.cn, sent: l.date, value: l.paid, courier_cod: l.cod, stmt: l.ref || l.file });
  for (const l of kept) {
    const k = C.get(l.courier);
    if (!k) continue;
    if (l.date && (!k.stmt_from || l.date < k.stmt_from)) k.stmt_from = l.date;
    if (l.date > k.stmt_to) k.stmt_to = l.date;
    k.paid_known = true;
  }
  for (const k of C.values()) {
    const cpp = Number(settings[k.courier]?.charge_per_parcel) || 0;
    k.charge_per_parcel = cpp || null;
    // what the courier still owes: cash it collected on parcels no statement covers, less its charges at finance's rate
    k.owed_est = k.unpaid_parcels ? r0(k.unpaid_cod - cpp * k.unpaid_parcels) : 0;
    k.return_rate = k.delivered + k.returned ? Math.round((1000 * k.returned) / (k.delivered + k.returned)) / 10 : null;
    for (const f of ["cod_delivered", "missing_value", "unpaid_cod", "stmt_paid", "stmt_charges", "stmt_cod", "marked_cod"] as const) k[f] = r0(k[f]);
  }
  out.couriers = [...C.values()].sort((a, b) => b.dispatched - a.dispatched);
  const newest = (a: { sent: string }, b: { sent: string }) => String(b.sent).localeCompare(String(a.sent));
  out.unpaid.sort(newest);
  for (const list of [out.paid_twice, out.amount_mismatch, out.paid_for_returned, out.returned_after_delivery, out.not_in_gtech]) list.sort(newest);
  return out;
}
