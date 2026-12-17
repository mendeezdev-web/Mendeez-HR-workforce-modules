// The open-orders feed: every purchase-order line not yet fully received (GTech, last 400 days), the open production
// cards, and the receipts that have no order to be checked against. Live equivalent of
// finance-dashboard/tools/refresh_open_orders.ps1. Read-only on GTech.

import { FRESH_MS_10_MIN, OPEN_ORDERS_NO_PO_SQL, OPEN_ORDERS_ORPHAN_SQL, OPEN_ORDERS_PO_SQL, PO_CONFIRM_KEY, SERVE_STALE } from "@/lib/constants";
import type { OpenOrderLine, OpenOrdersFeed, PoConfirmDoc, RawRecord } from "@/lib/types";
import { gtechBatch } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";
import { readAppConfig } from "@/lib/live/app-config";
import { getProductionCards } from "@/lib/live/production-cards";
import { confirmDoc } from "@/lib/open-orders";

const text = (value: unknown, max = 200) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const whole = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
};
const day = (value: unknown) => (/^\d{4}-\d{2}-\d{2}/.test(String(value ?? "")) ? String(value).slice(0, 10) : "");

async function build(): Promise<OpenOrdersFeed> {
  const [sets, cardPack] = await Promise.all([
    gtechBatch(`${OPEN_ORDERS_PO_SQL};\n${OPEN_ORDERS_NO_PO_SQL};\n${OPEN_ORDERS_ORPHAN_SQL}`, 240_000),
    getProductionCards(),
  ]);
  const [poRows, noPoRows, orphanRows] = sets as RawRecord[][];
  const orders: OpenOrderLine[] = [];
  for (const r of poRows || []) {
    const designNo = text(r.DesignNo, 40);
    const desc = text(r.design_desc, 200);
    // B-grade and reject designs are never produced to order
    if (/-B\s*$/i.test(desc) || /\dB$/.test(designNo)) continue;
    const remaining = whole(r.remaining);
    if (remaining <= 0) continue;
    orders.push({
      po_no: text(r.PoNo, 40),
      kind: "po",
      po_date: day(r.po_date),
      age_days: whole(r.age_days),
      supplier: text(r.supplier_name, 120),
      design_no: designNo,
      design_desc: desc,
      category: text(r.category, 80),
      pcs: whole(r.pcs),
      received: whole(r.received),
      remaining,
      amount_pkr: whole(r.amount),
      first_receipt: day(r.first_rec),
      last_receipt: day(r.last_rec),
    });
  }
  for (const c of cardPack.cards) {
    orders.push({
      po_no: c.po_no,
      kind: "production",
      po_date: c.po_date,
      age_days: c.age_days,
      supplier: c.supplier,
      design_no: c.design_no,
      design_desc: c.design_desc,
      category: c.category,
      colour: c.colour,
      pcs: c.pcs,
      received: c.received,
      remaining: c.remaining,
      amount_pkr: 0,
      first_receipt: c.first_receipt,
      last_receipt: c.last_receipt,
      wop_no: c.wop_no || null,
    });
  }
  const iso = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
  return {
    generated: `${iso.slice(0, 10)} ${iso.slice(11, 16)}`,
    orders,
    receipts_without_po: (noPoRows || []).map((r) => ({ rec_no: text(r.RecNo, 40), rec_date: day(r.rec_date), supplier: text(r.supplier, 120), design_no: text(r.DesignNo, 40), design_desc: text(r.design_desc, 200), category: text(r.category, 80), qty: whole(r.qty) })),
    receipts_orphan_po: (orphanRows || []).map((r) => ({ rec_no: text(r.RecNo, 40), po_no: text(r.PoNo, 40), rec_date: day(r.rec_date), supplier: text(r.supplier, 120), qty: whole(r.qty) })),
  };
}

export async function getOpenOrdersFeed(): Promise<OpenOrdersFeed> {
  return cached("feed:open-orders", FRESH_MS_10_MIN / 1000, build, SERVE_STALE);
}

/** The answers of record, with every part present. */
export async function readPoConfirmations(): Promise<PoConfirmDoc> {
  return confirmDoc(await readAppConfig<PoConfirmDoc>(PO_CONFIRM_KEY));
}
