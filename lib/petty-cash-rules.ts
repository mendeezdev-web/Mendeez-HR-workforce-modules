// Petty cash book rules, ported from the old app (finance-dashboard/api/petty/save.js). Plain data and pure functions,
// no server imports, so the rules can be tested on their own. The server reads and writes through lib/records/petty-cash.ts.
//
// Money rules:
//  - the balance is always the sum of the entry deltas, never a number sent by the browser
//  - entries are append-only: a mistake is fixed with a correction, never by editing or deleting an entry
//  - (old float book only) an expense needed a float and could not exceed the balance; the cash-book petty box does not

import { FLOAT_ROLES, MAX_PETTY_AMOUNT } from "@/lib/constants";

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

export function maySetFloat(person: { role: string; shop: string; active?: boolean } | null): boolean {
  if (!person || person.active === false || person.shop) return false;
  return FLOAT_ROLES.has(person.role);
}
