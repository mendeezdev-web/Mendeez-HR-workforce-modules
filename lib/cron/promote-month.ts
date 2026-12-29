// Month promotion, as a pure rule. Port of finance-dashboard/api/cron/promote-month.js.
//
// If this calendar month was approved in advance (approved: true in the `targets` document), make it the ACTIVE month and
// close the previous active month. The commission feed reads the ACTIVE month, so a future month must never be activated
// the moment it is approved. Idempotent: a month that is already active is left alone.

import { MONTH_KEY } from "@/lib/constants";
import type { MonthRow, PromotionPlan, Targets } from "@/lib/types";

/**
 * A month the shops can be measured against: approved, or set on a targets screen by someone who may set targets but
 * does not approve them. A month the projection only proposed (neither) is not usable.
 */
export function monthUsable(row: { approved?: boolean; set_by?: unknown } | null | undefined): boolean {
  return !!row && (row.approved === true || (typeof row.set_by === "string" && row.set_by !== ""));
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
  if (!monthUsable(row)) problems.push(`${month} is not approved, and nobody has set it.`);
  else if (row.approved !== true) problems.push(`${month} is set but not approved.`);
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

/**
 * The month the commission and progress feeds should treat as active, derived when read instead of promoted by a job.
 * `month` is the Pakistan calendar month. This month wins when it is active or was approved in advance (what the 1st's
 * promotion would have done). Otherwise the latest month already marked active, never one later than this month, so a
 * future approval cannot take over early. Empty when there is none.
 */
export function activeMonth(months: Record<string, { status?: string; approved?: boolean; set_by?: unknown } | null | undefined>, month: string): string {
  const row = months[month];
  if (row && (row.status === "active" || monthUsable(row))) return month;
  let best = "";
  for (const [key, m] of Object.entries(months)) {
    if (MONTH_KEY.test(key) && key <= month && m?.status === "active" && key > best) best = key;
  }
  return best;
}
