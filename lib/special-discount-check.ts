// The special discount log against GTech. The log records a use after the fact (lib/special-discount.ts), so on its own it
// cannot show a discount that was never logged. This puts the two side by side, read-only: bills GTech carries with a
// non-standard discount and no log entry, and log entries GTech does not back up. Pure: no I/O.
//
// What GTech shows (looked at 19 Dec 2026): the shops do not use the manual discount field (ManualDiscPer is 0 on every
// sale line of the last 60 days), and a 25% effective discount alone proves nothing (Buy 2 Get 1 bills land near 25%). What
// does set a bill apart is its discount type: seven types are the usual ones and anything else ("Other", "Relative",
// "Special Promotions", a type added later) is worth a look. So that is the signal, with the manual field as a second one.

import { STANDARD_PCT, type SdEntry } from "@/lib/special-discount";

/** One bill as GTech holds it (sale lines only; returns are left out of the sums). */
export type GBill = {
  bill: string;
  shop: string;
  /** YYYY-MM-DD */
  date: string;
  /** list price of the sale lines */
  gross: number;
  /** discount given on the sale lines */
  disc: number;
  /** the manual discount percent on its lines (the highest), 0 when the field is unused */
  manual: number;
  customer: string;
  phone: string;
  dtype: string;
};

/**
 * The discount types shops use as a matter of course (every type GTech held from Nov 2025 to Dec 2026 that occurs more
 * than a handful of times). A bill with any other type, such as Other, Relative, Group Discount or Special Promotions, is a
 * candidate for the log. Add a type here when it becomes routine.
 */
export const STANDARD_DISCOUNT_TYPES = [
  "No Discount",
  "Buy 2 Get 1 Free",
  "Buy 1 Get 1 Free",
  "On Amount Get 1 Item Free",
  "Voucher Discount",
  "Voucher Discount Amount",
  "Credit Card Discount",
] as const;

/** How many days back the check looks. */
export const CHECK_DAYS = 35;

/** A logged bill not yet in GTech is only "waiting" for this many days; after that it is reported. */
export const WAIT_DAYS = 2;

/** The percent of the discount may differ this much from the log before it is reported. */
export const PCT_TOLERANCE = 2;

export type CheckStatus = "match" | "waiting" | "not_found" | "wrong_shop" | "differs";

export type CheckRow = { entry: SdEntry; status: CheckStatus; note: string; gtech: GBill | null };

export type CheckResult = {
  /** in GTech with a special-type discount, not in the log; newest first */
  unlogged: GBill[];
  /** every log entry in the window with what GTech says; the ones to look at are those whose status is not match or waiting */
  logged: CheckRow[];
};

/** A bill number as compared: no spaces, upper case. */
export const normBill = (value: string) => String(value ?? "").toUpperCase().replace(/\s+/g, "");

/** The last ten digits of a phone number, "" when there are fewer than ten. */
export const phoneKey = (value: string) => {
  const d = String(value ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : "";
};

export const effectivePct = (b: Pick<GBill, "gross" | "disc">) => (b.gross > 0 ? Math.round((1000 * b.disc) / b.gross) / 10 : 0);

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000);
}

/** True for a bill worth a log entry: an unusual discount type, or the manual discount field in use. */
export function isSpecialType(b: Pick<GBill, "dtype" | "manual">) {
  const type = (b.dtype || "").trim() || "No Discount";
  return b.manual > 0 || !(STANDARD_DISCOUNT_TYPES as readonly string[]).includes(type);
}

/**
 * `entries` are the log entries to check (already limited to the shops the viewer may see), `suspects` the GTech bills of
 * those shops with an unusual type, `lookups` the GTech bills found by the numbers the log gave (any shop). `today` is the
 * PKT day.
 */
export function crossCheck(entries: SdEntry[], suspects: GBill[], lookups: GBill[], today: string): CheckResult {
  const byNumber = new Map(lookups.map((b) => [normBill(b.bill), b] as const));
  const logged: CheckRow[] = entries.map((entry) => {
    const g = byNumber.get(normBill(entry.bill)) ?? null;
    if (!g) {
      const age = daysBetween(entry.date || today, today);
      return age <= WAIT_DAYS
        ? { entry, status: "waiting", note: "Not in GTech yet.", gtech: null }
        : { entry, status: "not_found", note: "No bill with this number in GTech. If it is a paper number, the GTech bill number is needed.", gtech: null };
    }
    if (g.shop !== entry.shop) return { entry, status: "wrong_shop", note: "GTech has this bill number at a different shop.", gtech: g };
    const problems: string[] = [];
    const pct = effectivePct(g);
    if (Math.abs(pct - entry.pct) > PCT_TOLERANCE) problems.push(`GTech shows ${pct}% off, the log says ${entry.pct}%`);
    if (entry.amount > 0 && Math.abs(g.disc - entry.amount) > Math.max(100, entry.amount * 0.03)) problems.push(`GTech discount is Rs ${Math.round(g.disc)}, the log says Rs ${Math.round(entry.amount)}`);
    return problems.length ? { entry, status: "differs", note: problems.join("; ") + ".", gtech: g } : { entry, status: "match", note: "", gtech: g };
  });

  const loggedNumbers = new Set(entries.map((e) => normBill(e.bill)));
  const covered = (b: GBill) =>
    loggedNumbers.has(normBill(b.bill)) ||
    // the shop may have typed its own paper number: the same customer phone at the same shop on the same day (or next) counts
    (phoneKey(b.phone) !== "" && entries.some((e) => e.shop === b.shop && phoneKey(e.phone) === phoneKey(b.phone) && Math.abs(daysBetween(e.date, b.date)) <= 1));
  const unlogged = suspects.filter((b) => isSpecialType(b) && !covered(b)).sort((a, b) => b.date.localeCompare(a.date) || a.bill.localeCompare(b.bill));
  return { unlogged, logged };
}

/** The entries and bills to look at (not matching, not just waiting). */
export const problemRows = (rows: CheckRow[]) => rows.filter((r) => r.status !== "match" && r.status !== "waiting");

export const CHECK_STATUS_TEXT: Record<CheckStatus, string> = {
  match: "GTech agrees",
  waiting: "Waiting for GTech",
  not_found: "Not found in GTech",
  wrong_shop: "Different shop in GTech",
  differs: "GTech differs",
};

export { STANDARD_PCT };
