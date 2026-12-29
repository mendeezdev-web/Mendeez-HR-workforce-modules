// Vendor aging rules (finance spec, 2026-12-22): what a vendor is owed on a date, matched against their purchase bills
// from the newest one backwards, and split into age buckets. No database here: lib/live/vendor-aging.ts reads GTech.
import type { VendorAgingData, VendorAgingReport, VendorAgingRow } from "@/lib/types";

/** Upper age in days of each bucket but the last, which takes everything older. */
const UPPER = [20, 30, 50, 60, 80, 90, 100, 120];
export const AGING_BUCKETS = ["0-20", "21-30", "31-50", "51-60", "61-80", "81-90", "91-100", "101-120", "120+"];

/** The date of GTech's supplier opening balances. Everything dated on or before it is already inside them. */
export const OPENING_DATE = "2022-12-31";

export const bucketOf = (age: number) => {
  const i = UPPER.findIndex((u) => age <= u);
  return i < 0 ? UPPER.length : i;
};

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);

export function agingReport(data: VendorAgingData, asOf: string, vendor = ""): VendorAgingReport {
  const balance = new Map<string, number>();
  const add = (code: string, amount: number) => balance.set(code, (balance.get(code) ?? 0) + amount);
  for (const o of data.openings) if (asOf >= OPENING_DATE) add(o.vendor, o.amount);
  const counts = (date: string) => date > OPENING_DATE && date <= asOf;
  for (const b of data.bills) if (counts(b.posted)) add(b.vendor, b.amount);
  for (const c of data.credits) if (counts(c.date)) add(c.vendor, -c.amount);

  const inactive = new Set(data.vendors.filter((v) => v.inactive).map((v) => v.code));
  const names = new Map(data.vendors.map((v) => [v.code, v.name]));
  const rows: VendorAgingRow[] = [];
  for (const [code, value] of balance) {
    const payable = Math.round(value);
    // a vendor switched off in GTech is still owed its balance, so it stays on the list, marked
    if (payable <= 0 || (vendor && code !== vendor)) continue;
    const bills = data.bills
      .filter((b) => b.vendor === code && b.posted <= asOf && b.amount > 0)
      // a supplier date typed later than the as-of date cannot be right: the posting date is used instead
      .map((b) => ({ ...b, date: b.date && b.date <= asOf ? b.date : b.posted }))
      .sort((a, b) => b.date.localeCompare(a.date) || b.no.localeCompare(a.no));
    const buckets = AGING_BUCKETS.map(() => 0);
    const invoices: VendorAgingRow["invoices"] = [];
    let left = payable;
    for (const bill of bills) {
      if (left <= 0) break;
      const allocated = Math.min(left, Math.round(bill.amount));
      if (allocated <= 0) continue;
      const age = days(bill.date, asOf);
      buckets[bucketOf(age)] += allocated;
      invoices.push({ no: bill.no, date: bill.date, amount: Math.round(bill.amount), allocated, age });
      left -= allocated;
    }
    // bills used up: the rest is opening balance or an entry with no bill, and counts as the oldest
    buckets[buckets.length - 1] += left;
    rows.push({ code, name: names.get(code) || code, payable, buckets, unallocated: left, invoices, inactive: inactive.has(code) });
  }
  rows.sort((a, b) => b.payable - a.payable || a.code.localeCompare(b.code));
  return {
    asOf,
    rows,
    total: sum(rows.map((r) => r.payable)),
    buckets: AGING_BUCKETS.map((_, i) => sum(rows.map((r) => r.buckets[i]))),
    unallocated: sum(rows.map((r) => r.unallocated)),
  };
}
