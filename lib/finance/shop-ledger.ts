// Shop reconciliation (finance writeup "Daily Shop-wise Sales & Sales Return Reconciliation"). Pure, so it can be checked
// on its own.
//
// Shops, checked on live data (Dec 2026): the sales module is SalesBI. Finance posts each shop-day as an internal invoice
// (tblInvoiceInternalMst, document INVI, voucher type Invoice) and, separately, a sales return (tblInvoiceReturnInternalMst,
// document SRBI, voucher type SRB). The client on those documents is the shop's location code.
//
// A shop-day is judged on ONE figure, the net (finance, 10 Dec 2026): A = sales − returns in the sales module against
// B = Invoice − SRB in finance. Loyalty points redeemed are not receivable from the shop: GTech debits the shop for the
// invoice's NetSales less its RedemptionAmount (checked against the receivable statement, Tariq Road 7 Nov 2026:
// 144,669 − 7,691 = 136,978), so the redemption is taken off both A and the invoice. In the sales module a return is a negative line on the same kind of bill, and GTech's
// finance invoice is raised for the day's net, so sales and returns are NOT judged separately: that counted every
// return twice (once as a sale difference, once as a return difference). The two sides are still shown as figures.
//
// E-commerce is outside that writeup. Those customers (PostEx, Dex, Advance Customer, Staff Sale) post to one GL sector,
// MENDEEZ ECOMM, under Trade Debtors - Local Customers (01020030010001): sales as debits, returns as credits.

import { LEDGER_ACCOUNTS, MAX_DAYS, TOLERANCE } from "@/lib/constants";
import { addDays, isDay } from "@/lib/services/dates";
import type { DayLedger, DaySales, LedgerShopDay, ReconRow, Side, Status } from "@/lib/types";

const r0 = (n: number) => Math.round(n);
const fmt = (n: number) => r0(n).toLocaleString("en-US");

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

/**
 * The day's net (writeup V2, section 4): A = sales − returns in the sales module, B = Invoice − SRB in finance.
 * Matched when A and B agree within the tolerance, mismatch otherwise. A net of 0 is a real figure (sales equal to
 * returns), so the status comes from whether the day has anything at all, not from the net being non-zero.
 */
export function compareNet(sale: Side, ret: Side, redeem = 0): Side {
  const a = sale.module - ret.module - redeem;
  const b = sale.finance - ret.finance;
  const any = sale.status !== "none" || ret.status !== "none";
  return { module: a, finance: b, difference: a - b, status: !any ? "none" : Math.abs(a - b) <= TOLERANCE ? "matched" : "mismatch" };
}

/**
 * One shop's day: sales against finance's invoice value, returns against finance's sales return, and the net of the two.
 * `invoice` and `srb` are taken as finance gives them, with no calculation here (finance, Dec 2026: "collect the
 * invoice value from the finance module instead of making any calculation, otherwise the reconciliation is not
 * fruitful"). They come from the ledger: the debit and credit of the shop's sector on Trade Debtors for the day
 * (`source: "ledger"`). Only when that day's ledger could not be read are the posted documents shown instead
 * (`source: "documents"`, the invoice's NetSales less its RedemptionAmount, which is what the ledger posts).
 * `invRedeem` and `invReturns` are the documents' loyalty and return lines, kept to explain a difference only.
 * The sales module's own redemption (`redeem`) is taken off A.
 */
export function compareShop(
  day: string,
  key: string,
  sales: number,
  returns: number,
  invoice: number,
  srb: number,
  invReturns = 0,
  redeem = 0,
  invRedeem = 0,
  source: "ledger" | "documents" = "ledger",
): LedgerShopDay {
  const red = r0(Math.abs(redeem));
  const sale = compareSide(sales, r0(invoice));
  const ret = compareSide(returns, r0(srb));
  return { day, key, sale, ret, net: compareNet(sale, ret, red), invReturns: r0(Math.abs(invReturns)), redeem: red, invRedeem: r0(Math.abs(invRedeem)), source };
}

/**
 * The amount of a day's returns that finance took off twice: once as return lines inside the invoice and again as an
 * SRB. 0 when only one of the two carries the returns. Checked on GTech (Oct-Dec 2026): the invoice normally carries
 * the return lines and no SRB is posted; in Nov 2026 SRBs were posted on top of such invoices on 37 shop-days.
 */
export const takenOffTwice = (r: LedgerShopDay) => Math.min(r.invReturns ?? 0, Math.max(r.ret.finance, 0));

export function shopOpen(row: LedgerShopDay) {
  return row.sale.status !== "none" || row.ret.status !== "none";
}

const sideProblem = (s: Side) => s.status === "mismatch" || s.status === "missing" || s.status === "additional";

/** A shop-day that needs a look: the net (A against B) is off. Sales and returns on their own are not judged. */
export const shopProblem = (r: LedgerShopDay) => sideProblem(r.net);

/**
 * Why a shop-day's net is off, in plain words, where the figures show it. "" when they do not.
 * Checked on GTech's ledger (Nov 2026): on a day with an SRB the invoice was already raised for sales − returns, so
 * the ledger took the return off twice. The return lines inside the invoice are read (invReturns), not inferred.
 */
export function shopReason(r: LedgerShopDay, tolerance: number): string {
  if (!sideProblem(r.net)) return "";
  const a = r.net.module;
  const q = r.sale.finance;
  const srb = r.ret.finance;
  if (a !== 0 && q === 0 && srb === 0) return "No finance invoice posted for this day";
  if (r.sale.module === 0 && r.ret.module === 0) return "Finance documents on a day with no sales in the sales module";
  const twice = takenOffTwice(r);
  if (twice > 0) {
    const rest = Math.abs(r.net.difference - twice) <= tolerance ? "" : ` That explains Rs ${fmt(twice)} of the difference.`;
    const sales = fmt(q + (r.invReturns ?? 0) + (r.invRedeem ?? 0));
    const loyalty = r.invRedeem ? `, less loyalty Rs ${fmt(r.invRedeem)}` : "";
    return `The same return is counted twice in finance. The sales module has Rs ${fmt(r.ret.module)} of returns, taken off once. In finance, the invoice already takes off Rs ${fmt(r.invReturns ?? 0)} as return lines (sales lines Rs ${sales}, less returns${loyalty} = Rs ${fmt(q)}), and an SRB of Rs ${fmt(srb)} was then posted for the same return. The SRB repeats the return already in the invoice; it is not a second return. The sales module figure is right, and finance is short by Rs ${fmt(twice)}.${rest}`;
  }
  if (srb > 0 && Math.abs(q - a) <= tolerance) return "The same return is counted twice in finance: the invoice is already net of the day's returns, and an SRB was then posted for the same returns. The sales module figure is right; finance is short.";
  const redeemGap = (r.redeem ?? 0) - (r.invRedeem ?? 0);
  if (redeemGap !== 0 && Math.abs(r.net.difference + redeemGap) <= tolerance) return `Loyalty redemption differs: Rs ${fmt(r.redeem ?? 0)} on the sales module's bills, Rs ${fmt(r.invRedeem ?? 0)} on the finance invoice`;
  if (r.ret.module > 0 && srb === 0 && !r.invReturns && Math.abs(r.net.difference + r.ret.module) <= tolerance) return "Finance has not taken off this day's returns: no return lines in the invoice and no SRB";
  if (q > 0 && srb === 0) return "The invoice amount is not this day's net sales (it may carry another day's sales)";
  return "";
}

export function summariseShops(rows: LedgerShopDay[]) {
  const count = (pick: (r: LedgerShopDay) => Status, s: Status) => rows.filter((r) => pick(r) === s).length;
  const diffOf = (pick: (r: LedgerShopDay) => Side) => rows.filter((r) => sideProblem(pick(r))).reduce((a, r) => a + pick(r).difference, 0);
  return {
    days: rows.length,
    saleMatched: count((r) => r.sale.status, "matched"),
    saleProblem: rows.filter((r) => sideProblem(r.sale)).length,
    saleDiff: diffOf((r) => r.sale),
    retMatched: count((r) => r.ret.status, "matched"),
    retProblem: rows.filter((r) => sideProblem(r.ret)).length,
    retDiff: diffOf((r) => r.ret),
    netMatched: count((r) => r.net.status, "matched"),
    netProblem: rows.filter((r) => sideProblem(r.net)).length,
    netDiff: diffOf((r) => r.net),
    clear: rows.filter((r) => !shopProblem(r)).length,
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

/** The dates and shop asked for, as the page and its download both read them: the last 7 days when none are given. */
export function ledgerQuery(q: { from?: string; to?: string; shop?: string }, today: string) {
  let to = isDay(q.to) && q.to! <= today ? q.to! : addDays(today, -1);
  let from = isDay(q.from) && q.from! <= to ? q.from! : addDays(to, -6);
  if (daysBetween(from, to).length > MAX_DAYS) from = addDays(to, -(MAX_DAYS - 1));
  if (from > to) [from, to] = [to, from];
  const shop = LEDGER_ACCOUNTS.some((a) => a.location === q.shop) ? q.shop! : "";
  return { from, to, shop };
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
