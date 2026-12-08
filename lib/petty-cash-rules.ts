// Petty cash book rules, ported from the old app (finance-dashboard/api/petty/save.js). Plain data and pure functions,
// no server imports, so the rules can be tested on their own. The server reads and writes through lib/records/petty-cash.ts.
//
// Money rules:
//  - the balance is always the sum of the entry deltas, never a number sent by the browser
//  - entries are append-only: a mistake is fixed with a correction, never by editing or deleting an entry
//  - (old float book only) an expense needed a float and could not exceed the balance; the cash-book petty box does not

export const PETTY_TYPES = [
  { id: "topup", label: "Cash issued from till" },
  { id: "expense", label: "Expense" },
  { id: "correction", label: "Correction" },
] as const;

export type PettyType = (typeof PETTY_TYPES)[number]["id"];

/** One row of the petty book. The same shape the old JSON file used, plus the shop code. */
export type PettyEntry = {
  id: number | string;
  type: PettyType;
  amount_pkr: number;
  delta_pkr: number;
  description: string;
  invoice_no: string;
  at: string;
  by: string;
  by_name: string;
  shop_code: string;
};

export const DEFAULT_TRIGGER_PCT = 30;
export const DEFAULT_REMINDER_HOURS = 72;
export const MAX_PETTY_AMOUNT = 10_000_000;

export function balanceOf(entries: { delta_pkr: number }[]): number {
  return entries.reduce((sum, e) => sum + (Number(e.delta_pkr) || 0), 0);
}

/** Whole rupees, in range. Returns null when the text is not a valid amount. Negative values are allowed only if `signed`. */
export function parseWhole(text: string, { signed = false } = {}): number | null {
  if (!/^-?\d+$/.test(text.trim())) return null;
  const n = Number(text.trim());
  if (!Number.isSafeInteger(n)) return null;
  if (!signed && n < 0) return null;
  if (Math.abs(n) > MAX_PETTY_AMOUNT) return null;
  return n;
}

/** Why an expense cannot be saved, or null when it can. `balance` is the balance now, before the expense. */
export function expenseProblem(input: { amount: number; description: string; float: number; balance: number }): string | null {
  if (input.amount <= 0) return "amount";
  if (!input.description.trim()) return "desc";
  if (input.float <= 0) return "nofloat";
  if (input.amount > input.balance) return "balance";
  return null;
}

export function topupProblem(amount: number | null): string | null {
  return amount === null || amount <= 0 ? "amount" : null;
}

export function correctionProblem(delta: number | null, description: string): string | null {
  if (delta === null || delta === 0) return "amount";
  if (!description.trim()) return "desc";
  return null;
}

/**
 * Whether an expense that leaves `balanceAfter` should ask Finance for a top-up. Asks when the balance falls below
 * `triggerPct` of the float, and not again within `reminderHours` of the last request.
 */
export function needsTopupRequest(input: {
  balanceAfter: number;
  float: number;
  triggerPct: number;
  reminderHours: number;
  lastRequestedAt: string | null;
  now: Date;
}): boolean {
  if (input.float <= 0) return false;
  if (!(input.balanceAfter < (input.triggerPct / 100) * input.float)) return false;
  const last = input.lastRequestedAt ? Date.parse(input.lastRequestedAt) : 0;
  return !last || input.now.getTime() - last > input.reminderHours * 3600_000;
}

/** Message for a ?e= flag on the petty page or the save result. */
export const PETTY_MESSAGES: Record<string, [tone: "red" | "emerald", text: string]> = {
  saved: ["emerald", "Saved to the shop's cash book."],
  floatsaved: ["emerald", "Standard float saved for this shop."],
  "1": ["red", "Check the form. Something was missing or not valid."],
  "2": ["red", "Could not save. Try again in a minute."],
  forbidden: ["red", "You cannot record that for this shop."],
  amount: ["red", "The amount must be a whole number of rupees, more than zero."],
  desc: ["red", "Say what the money is for."],
  nofloat: ["red", "No float is set for this shop yet. Finance or the area manager sets it on this page."],
  balance: ["red", "That expense is more than the petty box holds. Take cash from sales into the box first (a petty cash top-up on the Cash page)."],
  float: ["red", "The float must be a whole number of rupees, zero or more."],
  deleted: ["red", "The expense was not kept, because another expense used the last of the cash at the same moment. Try again."],
  date: ["red", "The day must be a date, not in the future."],
  dup: ["red", "That expense is already in the book (saved a moment ago). It was not saved again."],
  photo: ["red", "The photo must be a JPEG picture under 900 KB. Take it again, or save without it."],
  slip: ["red", "The photo could not be stored, so nothing was saved. Try again, or save without the photo."],
  bill: ["red", "A staff till reward needs the bill number."],
  nobill: ["red", "That bill is not in this shop's till figures for this month. Check the number, or try after the next refresh. A bill from an earlier month is recorded by finance."],
  noreward: ["red", "That purchase is below the lowest reward slab, so it earns no till reward."],
  paid: ["red", "The reward on that purchase is already recorded in full."],
};

/**
 * Who may set a shop's standard float: finance, the owner and tech master, senior managers, and the area and regional
 * managers (a regional manager only for the shops of their territory, checked by the caller). Never a shop login, and
 * never the read-only head-office role, even though it opens the finance screens.
 */
export const FLOAT_ROLES = new Set(["owner", "techmaster", "finance", "ecom_finance", "manager", "area_manager", "regional_manager"]);

export function maySetFloat(person: { role: string; shop: string; active?: boolean } | null): boolean {
  if (!person || person.active === false || person.shop) return false;
  return FLOAT_ROLES.has(person.role);
}
