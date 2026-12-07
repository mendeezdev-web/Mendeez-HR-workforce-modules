// Transport bills for finance: totals by month and by transporter, and paid bills matched to the bank statements.
// Pure. Nothing is estimated: a paid bill without a recorded amount is counted as "amount not recorded", never as its
// payable figure, and a bill without a payment record is never matched to the bank.

export type BillForTotals = {
  id: string;
  month: string;
  vendor: string;
  no: string;
  status: string;
  total: number;
  payable: number;
  paidOn: string;
  paidAmount: number | null;
  paidRef: string;
};

export type Totals = {
  bills: number;
  billed: number;
  /** what the trip check accepts, over every bill */
  payable: number;
  /** draft or disputed: not yet accepted by finance (billed amounts) */
  toCheck: number;
  toCheckBills: number;
  /** verified and not paid: the payable figure finance owes */
  owed: number;
  owedBills: number;
  /** recorded payments */
  paid: number;
  paidBills: number;
  /** paid bills marked before payments were recorded */
  paidNoAmount: number;
};

export type MonthTotals = Totals & { month: string; logged: number };
export type VendorTotals = Totals & { vendor: string };

function empty(): Totals {
  return { bills: 0, billed: 0, payable: 0, toCheck: 0, toCheckBills: 0, owed: 0, owedBills: 0, paid: 0, paidBills: 0, paidNoAmount: 0 };
}

function add(t: Totals, b: BillForTotals) {
  t.bills++;
  t.billed += b.total;
  t.payable += b.payable;
  if (b.status === "draft" || b.status === "disputed") {
    t.toCheck += b.total;
    t.toCheckBills++;
  } else if (b.status === "verified") {
    t.owed += b.payable;
    t.owedBills++;
  } else if (b.status === "paid") {
    t.paidBills++;
    if (b.paidAmount == null) t.paidNoAmount++;
    else t.paid += b.paidAmount;
  }
}

/** One row per month that has a bill or logged trip charges, newest first, and the grand total. */
export function transportByMonth(bills: BillForTotals[], logged: Record<string, number>): { months: MonthTotals[]; all: Totals & { logged: number } } {
  const by = new Map<string, MonthTotals>();
  const row = (month: string) => {
    let r = by.get(month);
    if (!r) {
      r = { ...empty(), month, logged: logged[month] ?? 0 };
      by.set(month, r);
    }
    return r;
  };
  for (const month of Object.keys(logged)) if (logged[month]) row(month);
  for (const b of bills) add(row(b.month), b);
  const all = { ...empty(), logged: 0 };
  for (const b of bills) add(all, b);
  for (const r of by.values()) all.logged += r.logged;
  return { months: [...by.values()].sort((a, b) => b.month.localeCompare(a.month)), all };
}

/** One row per transporter, largest billed first. */
export function transportByVendor(bills: BillForTotals[]): VendorTotals[] {
  const by = new Map<string, VendorTotals>();
  for (const b of bills) {
    const name = b.vendor || "(no transporter named)";
    let r = by.get(name);
    if (!r) {
      r = { ...empty(), vendor: name };
      by.set(name, r);
    }
    add(r, b);
  }
  return [...by.values()].sort((a, b) => b.billed - a.billed || a.vendor.localeCompare(b.vendor));
}

export type BankDebit = { id: string; date: string; description: string; debit: number; account: string };

export type BankMatch =
  | { state: "matched"; line: BankDebit }
  | { state: "not-found" }
  | { state: "no-payment" };

/** How far from the recorded payment date a bank line may fall: cheques clear late, a transfer can be dated a day early. */
export const BANK_WINDOW = { before: 3, after: 10 };

function dayNumber(day: string): number {
  return Math.round(Date.parse(day + "T00:00:00Z") / 864e5);
}

/**
 * Each paid bill against the bank debits: the same amount, within the window around the payment date, each bank line
 * used once. Bills are matched in payment-date order and take the nearest line. Bills that are not paid are left out.
 */
export function matchBillsToBank(bills: BillForTotals[], debits: BankDebit[]): Map<string, BankMatch> {
  const out = new Map<string, BankMatch>();
  const used = new Set<string>();
  const paid = bills.filter((b) => b.status === "paid").sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.id.localeCompare(b.id));
  for (const b of paid) {
    if (!b.paidOn || b.paidAmount == null) {
      out.set(b.id, { state: "no-payment" });
      continue;
    }
    const at = dayNumber(b.paidOn);
    let best: BankDebit | null = null;
    let bestGap = Infinity;
    for (const line of debits) {
      if (used.has(line.id) || Math.round(line.debit) !== b.paidAmount) continue;
      const gap = dayNumber(line.date) - at;
      if (gap < -BANK_WINDOW.before || gap > BANK_WINDOW.after) continue;
      if (Math.abs(gap) < bestGap) {
        best = line;
        bestGap = Math.abs(gap);
      }
    }
    if (best) {
      used.add(best.id);
      out.set(b.id, { state: "matched", line: best });
    } else out.set(b.id, { state: "not-found" });
  }
  return out;
}
