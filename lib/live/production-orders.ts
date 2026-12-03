import { gtechBatch } from "@/lib/api/gtech";

/**
 * Live equivalent of finance-dashboard/tools/refresh_production.ps1.
 *
 * Every purchase order of the last 400 days (tblPurOrdDesignMst / Dtl) with its
 * receipts (tblReceiveFinishMst / Dtl) matched on PO + design + colour, the two
 * approval stamps GTech records on the PO, and the month's deliveries.
 * No rates, amounts or costs are selected anywhere - by design.
 */

const WINDOW_DAYS = 400;
const FRESH_MS = 60_000;

export type SizeQty = { size: string; qty: number };

export type OrderColour = {
  color: string;
  color_name: string;
  style: string;
  pcs: number;
  received: number;
  remaining: number;
  sizes: SizeQty[];
  comment: string;
};

export type OrderDesign = {
  design_no: string;
  design_desc: string;
  category: string;
  cobrand: string;
  pcs: number;
  received: number;
  colours: OrderColour[];
};

export type OrderStamp = { done: boolean; date: string; user: string };

export type PurchaseOrder = {
  po_no: string;
  po_date: string;
  supplier: string;
  eta: string;
  etd: string;
  description: string;
  generated_by: string;
  status: string;
  overdue: boolean;
  finalized: boolean;
  finalize_date: string;
  closed: boolean;
  closed_date: string;
  cancel: boolean;
  cancel_remarks: string;
  approval: string;
  first_approval: OrderStamp;
  second_approval: OrderStamp;
  approved_by: string;
  ordered: number;
  received: number;
  remaining: number;
  last_receipt: string;
  designs: OrderDesign[];
};

export type OrderSummary = {
  open_pos: number;
  open_qty: number;
  overdue_pos: number;
  overdue_qty: number;
  upcoming_this_month: number;
  delivered_this_month: number;
  delivered_last_month: number;
  delivered_this_month_receipts: number;
  delivered_this_month_production: number;
  awaiting_first_approval: number;
  awaiting_second_approval: number;
  approved: number;
  cancelled: number;
  closed: number;
};

export type OrdersPack = {
  generated: string;
  window: number;
  month: string;
  month_end: string;
  summary: OrderSummary;
  delivered_this_month_by_supplier: { supplier: string; qty: number; receipts: number }[];
  pos: PurchaseOrder[];
};

type Raw = Record<string, unknown>;

const HEADS = `
SELECT m.PoNo, m.PoDate, ISNULL(s.Name, m.Supplier) supplier, ISNULL(m.SizeSet,'') sizeset, m.ETA, m.ETD, ISNULL(m.Description,'') descr,
       ISNULL(m.Finalized,0) finalized, m.FinalizeDate, ISNULL(m.Closed,0) closed, m.ClosedDate, ISNULL(m.Cancel,0) cancel, ISNULL(m.CancelRemarks,'') cancel_remarks,
       ISNULL(m.GeneratedBy,'') generated_by, ISNULL(m.ApprovedBy,'') approved_by,
       ISNULL(m.FirstApproval,0) fa, m.FirstApprovalDate fa_date, ISNULL(m.FirstApprovalUser,'') fa_user,
       ISNULL(m.SecondApproval,0) sa, m.SecondApprovalDate sa_date, ISNULL(m.SecondApprovalUser,'') sa_user
FROM tblPurOrdDesignMst m LEFT JOIN tblSupplier s ON s.Code = m.Supplier
WHERE m.PoDate >= DATEADD(DAY, -${WINDOW_DAYS}, CAST(GETDATE() AS DATE))
ORDER BY m.PoDate DESC, m.PoNo DESC`;

const LINES = `
SELECT d.PoNo, d.DesignNo, ISNULL(d.DesignDesc,'') design_desc, ISNULL(d.Color,'') color, ISNULL(d.Style,'') style, CAST(ISNULL(d.TotalPcs,0) AS int) pcs, ISNULL(d.Comment,'') comment,
       ISNULL(d.Size1,0) s1, ISNULL(d.Size2,0) s2, ISNULL(d.Size3,0) s3, ISNULL(d.Size4,0) s4, ISNULL(d.Size5,0) s5, ISNULL(d.Size6,0) s6, ISNULL(d.Size7,0) s7, ISNULL(d.Size8,0) s8, ISNULL(d.Size9,0) s9, ISNULL(d.Size10,0) s10,
       ISNULL(d.Size11,0) s11, ISNULL(d.Size12,0) s12, ISNULL(d.Size13,0) s13, ISNULL(d.Size14,0) s14, ISNULL(d.Size15,0) s15, ISNULL(d.Size16,0) s16, ISNULL(d.Size17,0) s17, ISNULL(d.Size18,0) s18, ISNULL(d.Size19,0) s19,
       ISNULL(md.ColorName,'') color_name, ISNULL(md.CategoryName,'') category, ISNULL(md.CoBrandName,'') cobrand
FROM tblPurOrdDesignDtl d JOIN tblPurOrdDesignMst m ON m.PoNo = d.PoNo
LEFT JOIN (SELECT DesignNo, Color, MAX(ISNULL(ColorName,'')) ColorName, MAX(ISNULL(CategoryName,'')) CategoryName, MAX(ISNULL(CoBrandName,'')) CoBrandName FROM MasterData GROUP BY DesignNo, Color) md ON md.DesignNo = d.DesignNo AND md.Color = d.Color
WHERE m.PoDate >= DATEADD(DAY, -${WINDOW_DAYS}, CAST(GETDATE() AS DATE))
ORDER BY d.PoNo, d.Seq`;

const SIZE_SETS = `SELECT Code, Size1, Size2, Size3, Size4, Size5, Size6, Size7, Size8, Size9, Size10, Size11, Size12, Size13, Size14, Size15, Size16, Size17, Size18, Size19 FROM tblSizeSet`;

const RECEIPTS = `
SELECT rm.PoNo, rd.DesignNo, ISNULL(rd.Color,'') color, CAST(SUM(rd.Qty) AS int) qty, MIN(rm.RecDate) first_rec, MAX(rm.RecDate) last_rec
FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
WHERE rm.ReceiveType = 'Receive' AND rm.PoNo IN (SELECT PoNo FROM tblPurOrdDesignMst WHERE PoDate >= DATEADD(DAY, -${WINDOW_DAYS}, CAST(GETDATE() AS DATE)))
GROUP BY rm.PoNo, rd.DesignNo, rd.Color`;

const MONTH_RECEIPTS = `
SELECT CASE WHEN rm.RecDate >= DATEADD(DAY, 1 - DAY(GETDATE()), CAST(GETDATE() AS date)) THEN 'this' ELSE 'last' END period,
       CAST(SUM(rd.Qty) AS int) qty, COUNT(DISTINCT rm.RecNo) receipts,
       CAST(SUM(CASE WHEN rm.PoNo LIKE 'CND%' THEN rd.Qty ELSE 0 END) AS int) production_qty
FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
WHERE rm.ReceiveType = 'Receive'
  AND rm.RecDate >= DATEADD(MONTH, -1, DATEADD(DAY, 1 - DAY(GETDATE()), CAST(GETDATE() AS date)))
  AND rm.RecDate < DATEADD(DAY, 1, CAST(GETDATE() AS date))
GROUP BY CASE WHEN rm.RecDate >= DATEADD(DAY, 1 - DAY(GETDATE()), CAST(GETDATE() AS date)) THEN 'this' ELSE 'last' END`;

const MONTH_BY_SUPPLIER = `
SELECT ISNULL(s.Name, ISNULL(rm.Supplier,'')) supplier, CAST(SUM(rd.Qty) AS int) qty, COUNT(DISTINCT rm.RecNo) receipts
FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo LEFT JOIN tblSupplier s ON s.Code = rm.Supplier
WHERE rm.ReceiveType = 'Receive'
  AND rm.RecDate >= DATEADD(DAY, 1 - DAY(GETDATE()), CAST(GETDATE() AS date))
  AND rm.RecDate < DATEADD(DAY, 1, CAST(GETDATE() AS date))
GROUP BY ISNULL(s.Name, ISNULL(rm.Supplier,'')) ORDER BY SUM(rd.Qty) DESC`;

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

type Pack = { at: number; data: OrdersPack };
let cache: Pack | null = null;

async function build(): Promise<OrdersPack> {
  const now = pktNow();
  const today = now.toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);

  const sets = await gtechBatch(
    `${HEADS};\n${LINES};\n${SIZE_SETS};\n${RECEIPTS};\n${MONTH_RECEIPTS};\n${MONTH_BY_SUPPLIER}`,
    240_000,
  );
  const [heads, lines, sizeRows, receipts, monthRows, supplierRows] = sets;

  const sizeNames = new Map<string, string[]>();
  for (const row of (sizeRows || []) as Raw[]) {
    const names: string[] = [];
    for (let i = 1; i <= 19; i += 1) names.push(text(row[`Size${i}`], 12));
    sizeNames.set(text(row.Code, 30), names);
  }

  const receiptKey = new Map<string, Raw>();
  for (const row of (receipts || []) as Raw[]) {
    receiptKey.set(key(text(row.PoNo, 30), text(row.DesignNo, 40), text(row.color, 40)), row);
  }

  const linesByPo = new Map<string, Raw[]>();
  for (const row of (lines || []) as Raw[]) {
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

  for (const head of (heads || []) as Raw[]) {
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

  for (const row of (monthRows || []) as Raw[]) {
    if (text(row.period, 10) === "this") {
      summary.delivered_this_month = num(row.qty);
      summary.delivered_this_month_receipts = num(row.receipts);
      summary.delivered_this_month_production = num(row.production_qty);
    } else {
      summary.delivered_last_month = num(row.qty);
    }
  }

  const bySupplier = ((supplierRows || []) as Raw[])
    .map((row) => ({
      supplier: text(row.supplier, 120),
      qty: num(row.qty),
      receipts: num(row.receipts),
    }))
    .filter((row) => row.qty > 0 || row.receipts > 0);

  return {
    generated: pktStamp(now),
    window: WINDOW_DAYS,
    month,
    month_end: monthEnd,
    summary,
    delivered_this_month_by_supplier: bySupplier,
    pos,
  };
}

export async function getProductionOrders(): Promise<OrdersPack> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache.data;
  const data = await build();
  cache = { at: Date.now(), data };
  return data;
}
