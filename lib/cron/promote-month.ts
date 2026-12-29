// Month promotion, as a pure rule. Port of finance-dashboard/api/cron/promote-month.js.
//
// If this calendar month was approved in advance (approved: true in the `targets` document), make it the ACTIVE month and
// close the previous active month. The commission feed reads the ACTIVE month, so a future month must never be activated
// the moment it is approved. Idempotent: a month that is already active is left alone.

import { MONTH_KEY } from "@/lib/constants";
import type { MonthRow, PromotionPlan, Targets } from "@/lib/types";

/** A month the shops can be measured and paid against: one Ata approved. A target somebody only typed never counts. */
export function monthUsable(row: { approved?: boolean } | null | undefined): boolean {
  return !!row && row.approved === true;
}

// `month` is the Pakistan calendar month (YYYY-MM) and `stamp` the Pakistan wall-clock time (YYYY-MM-DD HH:mm).
export function planPromotion(targets: Targets, month: string, stamp: string): PromotionPlan {
  const months = targets.months;
  if (!months) return { action: "none", reason: "targets has no months" };
  const row = months[month];
  if (!row) return { action: "none", reason: `no targets for ${month}` };
  if (row.status === "active") return { action: "none", reason: `${month} is already active` };
  if (!monthUsable(row)) return { action: "none", reason: `${month} is ${row.status ?? "unset"}, not approved` };

  const next = structuredClone(targets);
  const nextMonths = next.months as Record<string, MonthRow>;
  const closed: string[] = [];
  for (const [key, m] of Object.entries(nextMonths)) {
    if (MONTH_KEY.test(key) && key !== month && m && m.status === "active") {
      m.status = "closed";
      closed.push(key);
    }
  }
  const target = nextMonths[month];
  target.status = "active";
  target.activated_at = stamp;
  next.updated = stamp;

  return {
    action: "activate",
    month,
    closed,
    next,
    retail: Number(row.retail?.total) || 0,
    ecom: Number(row.ecom?.target) || 0,
  };
}

/**
 * What is wrong with a month's targets, in plain sentences for the phone. Empty when the month is approved and every shop
 * and online has a target. scripts/sql/promote-month-check.sql shows the same thing shop by shop.
 */
export function monthProblems(targets: Targets, month: string): string[] {
  const row = targets.months?.[month];
  if (!row) return [`There are no targets for ${month}.`];
  const problems: string[] = [];
  if (!monthUsable(row)) problems.push(`${month} is not approved by Ata. Shops see "target pending" and commission waits.`);
  else if (row.ecom?.status === "set") problems.push("The online target is set but not approved.");

  const has = new Set((row.retail?.stores ?? []).filter((s) => Number(s.target) > 0).map((s) => s.code));
  const missing = Object.entries(targets.store_map ?? {}).filter(([code]) => !has.has(code)).map(([, name]) => name);
  if (!(Number(row.ecom?.target) > 0)) missing.push("Online");
  if (missing.length) problems.push(`No target for: ${missing.join(", ")}.`);
  return problems;
}

// Pakistan time is UTC+5 with no daylight saving.
export function pakistanNow(now: Date): { month: string; stamp: string } {
  const pk = new Date(now.getTime() + 5 * 3600_000).toISOString();
  return { month: pk.slice(0, 7), stamp: pk.replace("T", " ").slice(0, 16) };
}

type MonthMap = Record<string, { status?: string; approved?: boolean; [key: string]: unknown } | null | undefined>;

/**
 * The latest approved month that is not later than `month` (the Pakistan calendar month), so a future approval cannot
 * take over early. A month that is marked active but was never approved is passed over. Empty when there is none.
 */
export function activeMonth(months: MonthMap, month: string): string {
  let best = "";
  for (const [key, m] of Object.entries(months)) {
    if (MONTH_KEY.test(key) && key <= month && monthUsable(m) && key > best) best = key;
  }
  return best;
}

/**
 * The month row the commission and progress feeds work from: always this calendar month, never an older one. While Ata
 * has not approved it, `pending` is true and the row holds the shops and people of the last approved month with every
 * target at zero. The sales and the till rewards then still show, and nothing is paid against a target. Null when no
 * month was ever approved.
 */
export function payMonth(months: MonthMap, month: string): { month: string; row: Record<string, unknown>; pending: boolean } | null {
  const from = activeMonth(months, month);
  if (!from) return null;
  const row = months[from] as Record<string, unknown>;
  if (from === month) return { month, row, pending: false };
  const stores = (row.retail as { stores?: Record<string, unknown>[] } | undefined)?.stores ?? [];
  return {
    month,
    pending: true,
    row: {
      label: month,
      retail: {
        total: 0,
        stores: stores.map((s) => ({ ...s, target: 0, staff: ((s.staff as Record<string, unknown>[] | undefined) ?? []).map((p) => ({ ...p, t100: 0 })) })),
      },
      ecom: { target: 0 },
    },
  };
}

/**
 * The targets document without the months that are not approved, for every screen that shows a target. Finished months
 * stay: their sales are history and their pay is closed on its own rule.
 */
export function approvedOnly<T extends { months?: unknown }>(doc: T, month: string): T {
  const months = (doc.months || {}) as MonthMap;
  return { ...doc, months: Object.fromEntries(Object.entries(months).filter(([key, m]) => key < month || monthUsable(m))) };
}
