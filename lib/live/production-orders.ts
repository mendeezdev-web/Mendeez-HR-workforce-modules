import { FRESH_MS_1_MIN, HEADS, MONTH_BY_SUPPLIER, MONTH_RECEIPTS, PRODUCTION_ORDERS_LINES, PRODUCTION_ORDERS_RECEIPTS, SERVE_STALE, SIZE_SETS, WINDOW_DAYS_400 } from "@/lib/constants";
import type { OrderDesign, OrderSummary, OrdersPack, PurchaseOrder, RawRecord, SizeQty } from "@/lib/types";
import { gtechBatch } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";

/**
 * Live equivalent of finance-dashboard/tools/refresh_production.ps1.
 *
 * Every purchase order of the last 400 days (tblPurOrdDesignMst / Dtl) with its
 * receipts (tblReceiveFinishMst / Dtl) matched on PO + design + colour, the two
 * approval stamps GTech records on the PO, and the month's deliveries.
 * No rates, amounts or costs are selected anywhere - by design.
 */

function pktNow() {
  return new Date(Date.now() + 5 * 3600 * 1000);
}

function pktStamp(date: Date) {
  const iso = date.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

function text(value: unknown, max = 200) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function flag(value: unknown) {
  return num(value) !== 0;
}

/**
 * GTech keeps design numbers in mixed case: tblPurOrdDesignDtl carries 'uw-0002-009'
 * while tblReceiveFinishDtl carries 'UW-0002-009'. SQL Server's collation makes them
 * equal; a JS Map does not, so every receipt key is folded to upper case.
 */
function key(po: string, design: string, colour: string) {
  return `${po}|${design}|${colour}`.toUpperCase();
}

/** mssql hands back Date objects in UTC for date/datetime columns. */
function dateStr(value: unknown) {
  if (value === null || value === undefined || value === "") return "";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime()) || value.getUTCFullYear() < 1901) return "";
    return value.toISOString().slice(0, 10);
  }
  const raw = String(value);
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10);
}

async function build(): Promise<OrdersPack> {
  const now = pktNow();
  const today = now.toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);

  const sets = await gtechBatch(
    `${HEADS};\n${PRODUCTION_ORDERS_LINES};\n${SIZE_SETS};\n${PRODUCTION_ORDERS_RECEIPTS};\n${MONTH_RECEIPTS};\n${MONTH_BY_SUPPLIER}`,
    240_000,
  );
  const [heads, lines, sizeRows, receipts, monthRows, supplierRows] = sets;

  const sizeNames = new Map<string, string[]>();
  for (const row of (sizeRows || []) as RawRecord[]) {
    const names: string[] = [];
    for (let i = 1; i <= 19; i += 1) names.push(text(row[`Size${i}`], 12));
    sizeNames.set(text(row.Code, 30), names);
  }

  const receiptKey = new Map<string, RawRecord>();
  for (const row of (receipts || []) as RawRecord[]) {
    receiptKey.set(key(text(row.PoNo, 30), text(row.DesignNo, 40), text(row.color, 40)), row);
  }

  const linesByPo = new Map<string, RawRecord[]>();
  for (const row of (lines || []) as RawRecord[]) {
    const key = text(row.PoNo, 30);
    const list = linesByPo.get(key);
    if (list) list.push(row);
    else linesByPo.set(key, [row]);
  }

  const summary: OrderSummary = {
    open_pos: 0,
    open_qty: 0,
    overdue_pos: 0,
    overdue_qty: 0,
    upcoming_this_month: 0,
    delivered_this_month: 0,
    delivered_last_month: 0,
    delivered_this_month_receipts: 0,
    delivered_this_month_production: 0,
    awaiting_first_approval: 0,
    awaiting_second_approval: 0,
    approved: 0,
    cancelled: 0,
    closed: 0,
  };

  const pos: PurchaseOrder[] = [];

  for (const head of (heads || []) as RawRecord[]) {
    const po = text(head.PoNo, 30);
    const names = sizeNames.get(text(head.sizeset, 30));
    const designs = new Map<string, OrderDesign>();
    let ordered = 0;
    let received = 0;
    let lastReceipt = "";

    for (const line of linesByPo.get(po) || []) {
      const designNo = text(line.DesignNo, 40);
      const colour = text(line.color, 40);
      const pcs = num(line.pcs);

      const hit = receiptKey.get(key(po, designNo, colour));
      const got = hit ? num(hit.qty) : 0;
      if (hit) {
        const last = dateStr(hit.last_rec);
        if (last > lastReceipt) lastReceipt = last;
      }

      const sizes: SizeQty[] = [];
      for (let i = 1; i <= 19; i += 1) {
        const qty = num(line[`s${i}`]);
        if (qty <= 0) continue;
        const size = (names && names[i - 1]) || `S${i}`;
        sizes.push({ size, qty });
      }

      let design = designs.get(designNo);
      if (!design) {
        design = {
          design_no: designNo,
          design_desc: text(line.design_desc, 160),
          category: text(line.category, 80),
          cobrand: text(line.cobrand, 80),
          pcs: 0,
          received: 0,
          colours: [],
        };
        designs.set(designNo, design);
      }

      design.colours.push({
        color: colour,
        color_name: text(line.color_name, 60),
        style: text(line.style, 60),
        pcs,
        received: got,
        remaining: Math.max(0, pcs - got),
        sizes,
        comment: text(line.comment, 200),
      });
      design.pcs += pcs;
      design.received += got;
      ordered += pcs;
      received += got;
    }

    const remaining = Math.max(0, ordered - received);
    const eta = dateStr(head.ETA);

    let status = "open";
    if (flag(head.cancel)) status = "cancelled";
    else if (flag(head.closed)) status = "closed";
    else if (ordered > 0 && received >= ordered) status = "received";
    else if (received > 0) status = "partly received";

    const overdue = (status === "open" || status === "partly received") && Boolean(eta) && eta < today;

    const fa = flag(head.fa);
    const sa = flag(head.sa);
    const approval = sa ? "approved" : fa ? "awaiting second approval" : "awaiting first approval";

    if (status === "cancelled") summary.cancelled += 1;
    else if (status === "closed") summary.closed += 1;
    else if (status === "open" || status === "partly received") {
      summary.open_pos += 1;
      summary.open_qty += remaining;
      if (overdue) {
        summary.overdue_pos += 1;
        summary.overdue_qty += remaining;
      }
      if (eta && eta <= monthEnd) summary.upcoming_this_month += remaining;
    }

    if (status !== "cancelled") {
      if (approval === "awaiting first approval") summary.awaiting_first_approval += 1;
      else if (approval === "awaiting second approval") summary.awaiting_second_approval += 1;
      else summary.approved += 1;
    }

    pos.push({
      po_no: po,
      po_date: dateStr(head.PoDate),
      supplier: text(head.supplier, 120),
      eta,
      etd: dateStr(head.ETD),
      description: text(head.descr, 300),
      generated_by: text(head.generated_by, 80),
      status,
      overdue,
      finalized: flag(head.finalized),
      finalize_date: dateStr(head.FinalizeDate),
      closed: flag(head.closed),
      closed_date: dateStr(head.ClosedDate),
      cancel: flag(head.cancel),
      cancel_remarks: text(head.cancel_remarks, 300),
      approval,
      first_approval: { done: fa, date: dateStr(head.fa_date), user: text(head.fa_user, 80) },
      second_approval: { done: sa, date: dateStr(head.sa_date), user: text(head.sa_user, 80) },
      approved_by: text(head.approved_by, 80),
      ordered,
      received,
      remaining,
      last_receipt: lastReceipt,
      designs: [...designs.values()],
    });
  }

  for (const row of (monthRows || []) as RawRecord[]) {
    if (text(row.period, 10) === "this") {
      summary.delivered_this_month = num(row.qty);
      summary.delivered_this_month_receipts = num(row.receipts);
      summary.delivered_this_month_production = num(row.production_qty);
    } else {
      summary.delivered_last_month = num(row.qty);
    }
  }

  const bySupplier = ((supplierRows || []) as RawRecord[])
    .map((row) => ({
      supplier: text(row.supplier, 120),
      qty: num(row.qty),
      receipts: num(row.receipts),
    }))
    .filter((row) => row.qty > 0 || row.receipts > 0);

  return {
    generated: pktStamp(now),
    window: WINDOW_DAYS_400,
    month,
    month_end: monthEnd,
    summary,
    delivered_this_month_by_supplier: bySupplier,
    pos,
  };
}

export async function getProductionOrders(): Promise<OrdersPack> {
  return cached("feed:production-orders", FRESH_MS_1_MIN / 1000, build, SERVE_STALE);
}
