// The month close of the pay feed, and the rate archive. Pure: no server imports, so the rules can be tested alone.
// Ported from the live dashboard (finance-dashboard tools/refresh_commission_v2.ps1 -Month -Close, and the
// commission_v2.archive convention in data/targets.json).
//
// - A finished month is closed ONCE: its final statement is stored and never worked out again. Finance pays from it.
// - A finished month is paid on the rates that were in force then. When the ladder, the till-cash slabs or the manager
//   bands are changed, the old values are kept under commission_v2.archive[month] for every month up to the active
//   one that has none yet, so the change applies from the next month on and never reprices a month already running.

import type { CommissionFeed } from "@/lib/types";

type Doc = Record<string, unknown>;
const obj = (v: unknown): Doc => (v && typeof v === "object" && !Array.isArray(v) ? (v as Doc) : {});

/** The totals finance pays for a month, in the live dashboard's words. */
export function closeSummary(feed: CommissionFeed) {
  const t = feed.totals;
  return {
    ladder: Math.round(t.head_office - t.bounty),
    bounty: Math.round(t.bounty),
    manager_pay: Math.round(t.manager_pay),
    till_cash: Math.round(t.till_cash),
    head_office_total: Math.round(t.head_office + t.manager_pay),
    staff: t.staff,
    managers: t.managers,
  };
}

/** Why `month` cannot be closed, as a flag for the page ("" when it can). `thisMonth` is the current month in Pakistan. */
export function closeRefusal(month: string, thisMonth: string, closed: string[], targetMonths: string[]): string {
  if (!/^\d{4}-\d{2}$/.test(month)) return "month";
  if (month >= thisMonth) return "notover";
  if (closed.includes(month)) return "closed";
  if (!targetMonths.includes(month)) return "notargets";
  return "";
}

/** Finished months that have targets and no stored statement yet, newest first: what the page offers to close. */
export function monthsToClose(thisMonth: string, closed: string[], targetMonths: string[]) {
  return targetMonths.filter((m) => /^\d{4}-\d{2}$/.test(m) && m < thisMonth && !closed.includes(m)).sort().reverse();
}

/** The three rate tables of the pay model, as the archive keeps them. */
function ratesOf(doc: unknown) {
  const v2 = obj(obj(doc).commission_v2);
  return { base_tiers: v2.base_tiers ?? null, cash_slabs: obj(v2.cash_reward).slabs ?? null, manager_size_bands: obj(v2.manager).size_bands ?? null };
}

/**
 * The targets document to save when `after` replaces `before`. When a rate table changed, every month up to
 * `activeMonth` that has no archive entry yet gets the OLD rates, so those months keep paying what they paid. Months
 * that already have an entry are left alone (someone set them on purpose). Returns the months it archived.
 */
export function withRateArchive<T>(before: unknown, after: T, activeMonth: string): { doc: T; archived: string[] } {
  const was = ratesOf(before);
  const now = ratesOf(after);
  const changed = (Object.keys(was) as (keyof typeof was)[]).filter((k) => was[k] != null && JSON.stringify(was[k]) !== JSON.stringify(now[k]));
  if (!changed.length || !/^\d{4}-\d{2}$/.test(activeMonth)) return { doc: after, archived: [] };
  const doc = structuredClone(after) as Doc;
  const v2 = obj(doc.commission_v2);
  const archive = { ...obj(v2.archive) };
  const archived: string[] = [];
  for (const month of Object.keys(obj(obj(before).months)).sort()) {
    if (!/^\d{4}-\d{2}$/.test(month) || month > activeMonth || archive[month]) continue;
    archive[month] = { ...Object.fromEntries(Object.entries(was).filter(([, v]) => v != null)), archived_at: new Date().toISOString(), note: "kept automatically when the rates were changed" };
    archived.push(month);
  }
  if (!archived.length) return { doc: after, archived };
  doc.commission_v2 = { ...v2, archive };
  return { doc: doc as T, archived };
}
