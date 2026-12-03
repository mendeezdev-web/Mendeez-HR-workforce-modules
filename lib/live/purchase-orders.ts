import { gtechBatch, gtechRows } from "@/lib/api/gtech";

/**
 * Live equivalent of finance-dashboard/tools/refresh_purchase_orders.ps1.
 *
 * fabric[]  FOW- orders (tblPurOrdFabricMst/Dtl) with receipts from tblGRNFabricDtl
 *           by PO + article + colour, shared over the PO's lines of that article.
 * trims[]   POW-/POP- orders (tblPurOrdProductMst/Dtl) with receipts from
 *           tblGRNProductDtl by PO + product, shared over that product's lines in order.
 * No rates, amounts, tax or advance are selected anywhere - by design.
 * The dashboard's own approve / hold / reject decision is a separate store.
 */

const WINDOW_DAYS = 400;
const FRESH_MS = 60_000;

export type PurchaseLine = {
  code: string;
  name: string;
  type: string;
  style: string;
  colour: string;
  size: string;
  uom: string;
  qty: number;
  received: number;
  balance: number;
};

export type GtechStamp = { done: boolean; user: string; date: string };

export type LivePurchaseOrder = {
  po_no: string;
  po_date: string;
  supplier: string;
  supplier_code: string;
  department: string;
  currency: string;
  eta: string;
  etd: string;
  description: string;
  generated_by: string;
  po_type: string;
  gtech: {
    finalized: boolean;
    first: GtechStamp;
    second: GtechStamp;
    closed: boolean;
    closed_date: string;
    cancel: boolean;
    cancel_remarks: string;
  };
  gtech_approval: string;
  ordered: number;
  received: number;
  remaining: number;
  units: string[];
  last_receipt: string;
  status: string;
  overdue: boolean;
  lines: PurchaseLine[];
};

export type PurchasePack = {
  generated: string;
  window: number;
  fabric: LivePurchaseOrder[];
  trims: LivePurchaseOrder[];
};

type Raw = Record<string, unknown>;

const HDR = `m.PoNo, m.Supplier AS sup_code, s.Name AS supplier, dp.Name AS dept, cu.Name AS currency, m.ETA, m.ETD, m.Description, m.GeneratedBy,
  m.Finalized, m.FirstApproval, m.FirstApprovalUser, m.FirstApprovalDate, m.SecondApproval, m.SecondApprovalUser, m.SecondApprovalDate,
  m.Closed, m.ClosedDate, m.Cancel, m.CancelRemarks`;

const FABRIC_HEADS = `
SELECT ${HDR}, m.PODate AS po_date, m.POType AS po_type
FROM tblPurOrdFabricMst m LEFT JOIN tblSupplier s ON s.Code=m.Supplier LEFT JOIN tblDepartment dp ON dp.Code=m.Department LEFT JOIN tblCurrency cu ON cu.Code=m.Currency
WHERE m.PODate >= DATEADD(day,-${WINDOW_DAYS},CAST(GETDATE() AS date))
ORDER BY m.PODate DESC, m.PoNo DESC`;

const FABRIC_LINES = `
SELECT d.PoNo, d.Article, ISNULL(a.Name,'') AS art_name, ISNULL(a.Type,'') AS art_type, ISNULL(a.Uom,'') AS uom, ISNULL(d.Style,'') AS style, ISNULL(d.Color,'') AS color, CAST(SUM(d.Qty) AS float) AS qty
FROM tblPurOrdFabricDtl d JOIN tblPurOrdFabricMst m ON m.PoNo=d.PoNo LEFT JOIN tblArticleFile a ON a.Code=d.Article
WHERE m.PODate >= DATEADD(day,-${WINDOW_DAYS},CAST(GETDATE() AS date))
GROUP BY d.PoNo, d.Article, a.Name, a.Type, a.Uom, d.Style, d.Color`;

const FABRIC_GRN = `
SELECT g.PoNo, g.Article, ISNULL(g.Color,'') AS color, CAST(SUM(g.Qty) AS float) AS qty, MAX(gm.GRNDate) AS last_grn
FROM tblGRNFabricDtl g JOIN tblGRNFabricMst gm ON gm.GRNNo=g.GRNNo
WHERE g.PoNo IN (SELECT PoNo FROM tblPurOrdFabricMst WHERE PODate >= DATEADD(day,-${WINDOW_DAYS},CAST(GETDATE() AS date)))
GROUP BY g.PoNo, g.Article, ISNULL(g.Color,'')`;

const TRIMS_HEADS = `
SELECT ${HDR}, m.PoDate AS po_date, m.PoType AS po_type
FROM tblPurOrdProductMst m LEFT JOIN tblSupplier s ON s.Code=m.Supplier LEFT JOIN tblDepartment dp ON dp.Code=m.Department LEFT JOIN tblCurrency cu ON cu.Code=m.Currency
WHERE m.PoDate >= DATEADD(day,-${WINDOW_DAYS},CAST(GETDATE() AS date))
ORDER BY m.PoDate DESC, m.PoNo DESC`;

const TRIMS_LINES = `
SELECT d.PoNo, d.ProductCode, ISNULL(pm.ProductName,'') AS pname, ISNULL(pg.ProductName,'') AS pgroup, ISNULL(pm.UoM,'') AS uom, ISNULL(d.Color,'') AS color, ISNULL(d.Sizes,'') AS sizes, CAST(SUM(d.Qty) AS float) AS qty
FROM tblPurOrdProductDtl d JOIN tblPurOrdProductMst m ON m.PoNo=d.PoNo LEFT JOIN tblProductMaster pm ON pm.ProductCode=d.ProductCode LEFT JOIN tblProductMaster pg ON pg.ProductCode=pm.GroupProduct
WHERE m.PoDate >= DATEADD(day,-${WINDOW_DAYS},CAST(GETDATE() AS date))
GROUP BY d.PoNo, d.ProductCode, pm.ProductName, pg.ProductName, pm.UoM, d.Color, d.Sizes
ORDER BY d.PoNo, d.ProductCode, d.Color, d.Sizes`;

const TRIMS_GRN = `
SELECT g.PoNo, g.ProductCode, CAST(SUM(g.Qty) AS float) AS qty, MAX(gm.GRNDate) AS last_grn
FROM tblGRNProductDtl g JOIN tblGRNProductMst gm ON gm.GRNNo=g.GRNNo
WHERE g.PoNo IN (SELECT PoNo FROM tblPurOrdProductMst WHERE PoDate >= DATEADD(day,-${WINDOW_DAYS},CAST(GETDATE() AS date)))
GROUP BY g.PoNo, g.ProductCode`;

function text(value: unknown, max = 200) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? round2(n) : 0;
}

function flag(value: unknown) {
  return num(value) !== 0;
}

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

function pktStamp(date: Date) {
  const iso = date.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

/** GTech keys are matched case-insensitively by SQL Server; JS maps are not. */
function key(...parts: string[]) {
  return parts.join("|").toUpperCase();
}

type Header = {
  po: string;
  date: string;
  supplier: string;
  supplierCode: string;
  department: string;
  currency: string;
  eta: string;
  etd: string;
  description: string;
  generatedBy: string;
  poType: string;
  finalized: boolean;
  first: GtechStamp;
  second: GtechStamp;
  closed: boolean;
  closedDate: string;
  cancel: boolean;
  cancelRemarks: string;
};

function header(row: Raw): Header {
  return {
    po: text(row.PoNo, 30),
    date: dateStr(row.po_date),
    supplier: text(row.supplier, 120),
    supplierCode: text(row.sup_code, 40),
    department: text(row.dept, 60),
    currency: text(row.currency, 20),
    eta: dateStr(row.ETA),
    etd: dateStr(row.ETD),
    description: text(row.Description, 300),
    generatedBy: text(row.GeneratedBy, 80),
    poType: text(row.po_type, 20),
    finalized: flag(row.Finalized),
    first: { done: flag(row.FirstApproval), user: text(row.FirstApprovalUser, 80), date: dateStr(row.FirstApprovalDate) },
    second: { done: flag(row.SecondApproval), user: text(row.SecondApprovalUser, 80), date: dateStr(row.SecondApprovalDate) },
    closed: flag(row.Closed),
    closedDate: dateStr(row.ClosedDate),
    cancel: flag(row.Cancel),
    cancelRemarks: text(row.CancelRemarks, 300),
  };
}

function finish(head: Header, lines: PurchaseLine[], lastReceipt: string, today: string): LivePurchaseOrder {
  const ordered = round2(lines.reduce((sum, line) => sum + line.qty, 0));
  const received = round2(lines.reduce((sum, line) => sum + Math.min(line.received, line.qty), 0));
  let status = "open";
  if (head.cancel) status = "cancelled";
  else if (head.closed) status = "closed";
  else if (ordered > 0 && received >= ordered - 0.005) status = "received";
  else if (received > 0) status = "partly received";
  const overdue = (status === "open" || status === "partly received") && Boolean(head.eta) && head.eta < today;
  const approval = head.second.done
    ? "approved"
    : head.first.done
      ? "awaiting second approval"
      : "awaiting first approval";
  return {
    po_no: head.po,
    po_date: head.date,
    supplier: head.supplier,
    supplier_code: head.supplierCode,
    department: head.department,
    currency: head.currency,
    eta: head.eta,
    etd: head.etd,
    description: head.description,
    generated_by: head.generatedBy,
    po_type: head.poType,
    gtech: {
      finalized: head.finalized,
      first: head.first,
      second: head.second,
      closed: head.closed,
      closed_date: head.closedDate,
      cancel: head.cancel,
      cancel_remarks: head.cancelRemarks,
    },
    gtech_approval: approval,
    ordered,
    received,
    remaining: round2(Math.max(0, ordered - received)),
    units: [...new Set(lines.map((line) => line.uom).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    last_receipt: lastReceipt,
    status,
    overdue,
    lines,
  };
}

type Pool = Map<string, number>;

function collect(pool: Pool, last: Map<string, string>, rows: Raw[], parts: (row: Raw) => string[]) {
  for (const row of rows) {
    const po = text(row.PoNo, 30);
    pool.set(key(...parts(row)), num(row.qty));
    const date = dateStr(row.last_grn);
    const before = last.get(po);
    if (date && (!before || date > before)) last.set(po, date);
  }
}

function take(pool: Pool, id: string, want: number) {
  const avail = pool.get(id) || 0;
  const got = round2(Math.min(want, avail));
  if (pool.has(id)) pool.set(id, round2(Math.max(0, avail - got)));
  return got;
}

type Pack = { at: number; data: PurchasePack };
let cache: Pack | null = null;

async function build(): Promise<PurchasePack> {
  const now = new Date(Date.now() + 5 * 3600 * 1000);
  const today = now.toISOString().slice(0, 10);

  const [sets, colourRows] = await Promise.all([
    gtechBatch(`${FABRIC_HEADS};\n${FABRIC_LINES};\n${FABRIC_GRN};\n${TRIMS_HEADS};\n${TRIMS_LINES};\n${TRIMS_GRN}`, 240_000),
    gtechRows("SELECT Code, Name FROM tblColor", 30_000).catch(() => [] as Raw[]),
  ]);
  const [fabricHeads, fabricLines, fabricGrn, trimHeads, trimLines, trimGrn] = sets;

  const colourName = new Map<string, string>();
  for (const row of colourRows as Raw[]) colourName.set(text(row.Code, 30).toUpperCase(), text(row.Name, 60));
  const colour = (code: string) => colourName.get(code.toUpperCase()) || code;

  // ---- fabric: a receipt is shared over the PO's lines of that article + colour
  const fPool: Pool = new Map();
  const fLast = new Map<string, string>();
  collect(fPool, fLast, (fabricGrn || []) as Raw[], (row) => [text(row.PoNo, 30), text(row.Article, 40), text(row.color, 40)]);

  const fLines = new Map<string, PurchaseLine[]>();
  for (const row of (fabricLines || []) as Raw[]) {
    const po = text(row.PoNo, 30);
    const article = text(row.Article, 40);
    const colourCode = text(row.color, 40);
    const qty = num(row.qty);
    const got = take(fPool, key(po, article, colourCode), qty);
    const line: PurchaseLine = {
      code: article,
      name: text(row.art_name, 120),
      type: text(row.art_type, 60),
      style: text(row.style, 60),
      colour: colour(colourCode),
      size: "",
      uom: text(row.uom, 20),
      qty,
      received: got,
      balance: round2(Math.max(0, qty - got)),
    };
    const list = fLines.get(po);
    if (list) list.push(line);
    else fLines.set(po, [line]);
  }

  const fabric = ((fabricHeads || []) as Raw[]).map((row) => {
    const head = header(row);
    return finish(head, fLines.get(head.po) || [], fLast.get(head.po) || "", today);
  });

  // ---- trims: GTech receives a product per PO, shared over its lines in query order
  const tPool: Pool = new Map();
  const tLast = new Map<string, string>();
  collect(tPool, tLast, (trimGrn || []) as Raw[], (row) => [text(row.PoNo, 30), text(row.ProductCode, 40)]);

  const tLines = new Map<string, PurchaseLine[]>();
  for (const row of (trimLines || []) as Raw[]) {
    const po = text(row.PoNo, 30);
    const code = text(row.ProductCode, 40);
    const qty = num(row.qty);
    const got = take(tPool, key(po, code), qty);
    const line: PurchaseLine = {
      code,
      name: text(row.pname, 120),
      type: text(row.pgroup, 60),
      style: "",
      colour: colour(text(row.color, 40)),
      size: text(row.sizes, 60),
      uom: text(row.uom, 20),
      qty,
      received: got,
      balance: round2(Math.max(0, qty - got)),
    };
    const list = tLines.get(po);
    if (list) list.push(line);
    else tLines.set(po, [line]);
  }

  const trims = ((trimHeads || []) as Raw[]).map((row) => {
    const head = header(row);
    return finish(head, tLines.get(head.po) || [], tLast.get(head.po) || "", today);
  });

  return { generated: pktStamp(now), window: WINDOW_DAYS, fabric, trims };
}

export async function getPurchaseOrderPack(): Promise<PurchasePack> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache.data;
  const data = await build();
  cache = { at: Date.now(), data };
  return data;
}
