// PostEx's own receipts (CPRs), for the PostEx Bank in Finance > Bank > Cash flow (bug doc, PostEx numbers in cash flow).
//
// GTech books each PostEx receipt as one receipt voucher of the gross COD into the PostEx Bank, about a day after PostEx
// pays it, and only once someone posts it; PostEx's fees and tax on it are not in the bank vouchers at all. So the cash
// flow came out short (receipts not posted yet) and never showed the charges. Here each receipt is read from PostEx
// itself: the payment state of every delivered parcel (saved in app_postex_detail by the E-com Ops board) joined to the
// parcel's COD and charges from the PostEx order list.
//
// Complete only for receipts paid in the last STORE_DAYS days: the board reads payment states for parcels booked
// STORE_DAYS + PX_RECEIPT_LEAD_DAYS back, which covers every parcel such a receipt paid. `since` says where that starts.
//
// READ-ONLY. No customer names, phones or addresses are kept.
import { PX_RECEIPT_LEAD_DAYS, STORE_DAYS } from "@/lib/constants";
import { dbSelect } from "@/lib/api/db";
import { postexConfigured, postexOrders } from "@/lib/api/postex";
import { cached } from "@/lib/services/cache";
import { addDays, pktToday } from "@/lib/services/dates";

export type PostexReceipt = { cpr: string; date: string; parcels: number; cod: number; charges: number; net: number };
export type PostexReceipts = { since: string; receipts: PostexReceipt[] };

type PayRow = { cn: string; doc: { settle?: boolean; sdate?: string; cpr?: string } | null };

const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

/** Every PostEx receipt paid since the complete span began, up to today. Cached 10 minutes. Throws if PostEx is not set up. */
export function postexReceipts(): Promise<PostexReceipts> {
  if (!postexConfigured()) return Promise.reject(new Error("PostEx is not set up"));
  const today = pktToday();
  return cached(`postex:receipts:${today}`, 600, async () => {
    const since = addDays(today, -STORE_DAYS);
    const [orders, pays] = await Promise.all([
      postexOrders(addDays(today, -(STORE_DAYS + PX_RECEIPT_LEAD_DAYS)), today),
      dbSelect<PayRow>("app_postex_detail", `select=cn,doc&kind=eq.pay&doc->>sdate=gte.${since}&order=cn.asc`),
    ]);
    const byCn = new Map(orders.map((o) => [String(o.trackingNumber ?? "").trim(), o]));
    const out = new Map<string, PostexReceipt>();
    for (const p of pays) {
      const d = p.doc;
      if (!d?.settle || !d.sdate) continue;
      const o = byCn.get(p.cn);
      if (!o) continue;
      const k = d.cpr || "(no receipt no.)";
      const r = out.get(k) ?? { cpr: k, date: d.sdate, parcels: 0, cod: 0, charges: 0, net: 0 };
      r.parcels++;
      r.cod += num(o.invoicePayment);
      r.charges += num(o.transactionFee) + num(o.transactionTax);
      if (d.sdate > r.date) r.date = d.sdate;
      out.set(k, r);
    }
    const receipts = [...out.values()]
      .map((r) => ({ ...r, cod: Math.round(r.cod), charges: Math.round(r.charges), net: Math.round(r.cod - r.charges) }))
      .sort((a, b) => a.date.localeCompare(b.date));
    return { since, receipts };
  });
}
