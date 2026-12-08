// Shop ledger reconciliation (finance spec "Shop recon DB 4"): each shop's daily sales and returns in its GTech customer
// ledger, checked against the sales data. Pure, so it can be checked on its own.
//
// How GTech posts (checked on live data, Dec 2026): every shop's customer sits under the control account Trade Debtors -
// Local Customers (01020030010001), and the GL splits that account by sector, one sector per shop. A shop's day is posted
// as one debit, the day's sales net of returns, incl. GST. The trial balance for a single day therefore gives each shop's
// ledger posting for that day. The e-commerce customers (PostEx, Dex, Advance Customer, Staff Sale) all post to the one
// sector MENDEEZ ECOMM: sales as debits, returns as credits.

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

/**
 * One account's day. Missing: sales but nothing in the ledger. Additional: ledger movement with no sales. Mismatch: both,
 * but the amounts differ by more than the tolerance.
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

export function summarise(rows: ReconRow[]) {
  const count = (s: Status) => rows.filter((r) => r.status === s).length;
  return {
    matched: count("matched"),
    mismatch: count("mismatch"),
    missing: count("missing"),
    additional: count("additional"),
    net: rows.reduce((a, r) => a + r.net, 0),
    ledger: rows.reduce((a, r) => a + r.ledger, 0),
    missingAmount: rows.filter((r) => r.status === "missing").reduce((a, r) => a + r.net, 0),
    additionalAmount: rows.filter((r) => r.status === "additional").reduce((a, r) => a + r.ledger, 0),
    mismatchAmount: rows.filter((r) => r.status === "mismatch").reduce((a, r) => a + r.difference, 0),
  };
}
