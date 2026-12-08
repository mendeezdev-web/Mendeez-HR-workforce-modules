// Shop reconciliation (finance writeup "Daily Shop-wise Sales & Sales Return Reconciliation"). Pure, so it can be checked
// on its own.
//
// Shops, checked on live data (Dec 2026): the sales module is SalesBI. Finance posts each shop-day as an internal invoice
// (tblInvoiceInternalMst, document INVI, voucher type Invoice) and, separately, a sales return (tblInvoiceReturnInternalMst,
// document SRBI, voucher type SRB). The client on those documents is the shop's location code. Sales and returns are
// compared on their own: a return netted into the invoice shows up as a sale difference and a return difference.
//
// E-commerce is outside that writeup. Those customers (PostEx, Dex, Advance Customer, Staff Sale) post to one GL sector,
// MENDEEZ ECOMM, under Trade Debtors - Local Customers (01020030010001): sales as debits, returns as credits.

export const DEBTORS_GL = "01020030010001";
/** Within this many rupees a day counts as matched (per-bill rounding). */
export const TOLERANCE = 10;

export type LedgerAccount = {
  gtech: string; // GTech customer code as finance knows it, e.g. 60015
  client: string; // the code in GTech's client master, e.g. 0060015
  gtechName: string;
  name: string; // dashboard name
  kind: "shop" | "ecom";
  location?: string; // SalesBI / POS location of a shop
  sector: string; // GL sector the customer posts to
};

export const LEDGER_ACCOUNTS: LedgerAccount[] = [
  { gtech: "60002", client: "0060002", gtechName: "Badar Commercial", name: "Badar Commercial", kind: "shop", location: "00100010002", sector: "THE WAREHOUSE (Badar Commercial)" },
  { gtech: "60015", client: "0060015", gtechName: "Dolmen Mall Tariq Road", name: "Dolmen Mall", kind: "shop", location: "00100010023", sector: "Dolmen Mall Tariq Road" },
  { gtech: "60003", client: "0060003", gtechName: "Khadda Market (Shop-1)", name: "Khadda Market (DHA)", kind: "shop", location: "00100010001", sector: "DHA CRICKET STADIUM" },
  { gtech: "60016", client: "0060016", gtechName: "Ocean Mall – Shop", name: "Ocean Mall", kind: "shop", location: "00100010003", sector: "Ocean Mall - Shop" },
  { gtech: "60014", client: "0060014", gtechName: "SAFA Mall Kiosk - Malir Cant", name: "Malir Cantt", kind: "shop", location: "00100010018", sector: "Safa Mall - Malir Cantt" },
  { gtech: "60013", client: "0060013", gtechName: "Squar One", name: "Square One", kind: "shop", location: "00100010017", sector: "Square One" },
  { gtech: "60001", client: "0060001", gtechName: "Atrium Mall Shop", name: "Atrium Mall", kind: "shop", location: "00100010004", sector: "MENDEEZ ATRIUM MALL" },
  { gtech: "60007", client: "0060007", gtechName: "Tariq Road Shop", name: "Tariq Road", kind: "shop", location: "00100010008", sector: "TARIQ ROAD" },
  { gtech: "60004", client: "0060004", gtechName: "Lucky One Kiosk", name: "Lucky One", kind: "shop", location: "00100010009", sector: "LUCKY ONE MALL" },
  { gtech: "10019", client: "0010019", gtechName: "Advance Customer", name: "Advance Customer", kind: "ecom", sector: "MENDEEZ ECOMM" },
  { gtech: "10017", client: "0010017", gtechName: "PostEx", name: "Ecommerce", kind: "ecom", sector: "MENDEEZ ECOMM" },
  { gtech: "70017", client: "0070017", gtechName: "Dex courier", name: "Ecommerce", kind: "ecom", sector: "MENDEEZ ECOMM" },
  { gtech: "10005", client: "0010005", gtechName: "Staff Sale", name: "Staff Sales", kind: "ecom", sector: "MENDEEZ ECOMM" },
];

export const ECOM_SECTOR = "MENDEEZ ECOMM";

/** One side's figures for a day. Sales and returns are both positive amounts. */
export type DaySales = { sales: number; returns: number; cash?: number; card?: number; bills?: number };
export type DayLedger = { debit: number; credit: number };

export type Status = "matched" | "mismatch" | "missing" | "additional" | "none";

export type ReconRow = {
  day: string;
  key: string; // shop location, or "ecom"
  sales: number;
  returns: number;
  net: number; // what the ledger should hold
  ledger: number; // what it holds: debit - credit
  debit: number;
  credit: number;
  difference: number; // ledger - net
  status: Status;
  cash?: number;
  card?: number;
  bills?: number;
};

const r0 = (n: number) => Math.round(n);

/** One side of a shop-day. `difference` is the sales module minus finance (A − B, or C − D). */
export type Side = { module: number; finance: number; difference: number; status: Status };

export type ShopDay = {
  day: string;
  key: string; // shop location
  sale: Side;
  ret: Side;
};

/**
 * Sales module against one finance voucher type. Missing: the sales module has the amount and finance has no document.
 * Additional: a finance document on a day the sales module has nothing. Mismatch: both, and they differ by more than
 * the tolerance.
 */
export function compareSide(moduleAmount: number, financeAmount: number): Side {
  const a = r0(moduleAmount);
  const b = r0(financeAmount);
  const hasA = a !== 0;
  const hasB = b !== 0;
  let status: Status;
  if (!hasA && !hasB) status = "none";
  else if (hasA && !hasB) status = "missing";
  else if (!hasA && hasB) status = "additional";
  else status = Math.abs(a - b) <= TOLERANCE ? "matched" : "mismatch";
  return { module: a, finance: b, difference: a - b, status };
}

/** One shop's day: sales against the Invoice document, returns against the SRB document. */
export function compareShop(day: string, key: string, sales: number, returns: number, invoice: number, srb: number): ShopDay {
  return { day, key, sale: compareSide(sales, invoice), ret: compareSide(returns, srb) };
}

export function shopOpen(row: ShopDay) {
  return row.sale.status !== "none" || row.ret.status !== "none";
}

const sideProblem = (s: Side) => s.status === "mismatch" || s.status === "missing" || s.status === "additional";

export function summariseShops(rows: ShopDay[]) {
  const count = (pick: (r: ShopDay) => Status, s: Status) => rows.filter((r) => pick(r) === s).length;
  const diffOf = (pick: (r: ShopDay) => Side) => rows.filter((r) => sideProblem(pick(r))).reduce((a, r) => a + pick(r).difference, 0);
  return {
    days: rows.length,
    saleMatched: count((r) => r.sale.status, "matched"),
    saleProblem: rows.filter((r) => sideProblem(r.sale)).length,
    saleDiff: diffOf((r) => r.sale),
    retMatched: count((r) => r.ret.status, "matched"),
    retProblem: rows.filter((r) => sideProblem(r.ret)).length,
    retDiff: diffOf((r) => r.ret),
    clear: rows.filter((r) => !sideProblem(r.sale) && !sideProblem(r.ret)).length,
  };
}

/**
 * One e-commerce day's net. Missing: sales but nothing in the ledger. Additional: ledger movement with no sales.
 * Mismatch: both, but the amounts differ by more than the tolerance.
 */
export function compareDay(day: string, key: string, sales: DaySales | undefined, ledger: DayLedger | undefined): ReconRow {
  const s = sales?.sales ?? 0;
  const ret = sales?.returns ?? 0;
  const net = r0(s - ret);
  const debit = r0(ledger?.debit ?? 0);
  const credit = r0(ledger?.credit ?? 0);
  const posted = debit - credit;
  const hasSales = Math.abs(s) > 0 || Math.abs(ret) > 0;
  const hasLedger = debit !== 0 || credit !== 0;
  let status: Status;
  if (!hasSales && !hasLedger) status = "none";
  else if (hasSales && !hasLedger) status = "missing";
  else if (!hasSales && hasLedger) status = "additional";
  else status = Math.abs(posted - net) <= TOLERANCE ? "matched" : "mismatch";
  return {
    day, key, sales: r0(s), returns: r0(ret), net, ledger: posted, debit, credit, difference: posted - net, status,
    cash: sales?.cash == null ? undefined : r0(sales.cash), card: sales?.card == null ? undefined : r0(sales.card), bills: sales?.bills,
  };
}

/** Every day in [from, to] (YYYY-MM-DD, inclusive). */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(from + "T00:00:00Z");
  const end = new Date(to + "T00:00:00Z");
  while (d <= end && out.length < 400) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}
