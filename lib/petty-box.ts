// The petty box, month by month. Ported from the live dashboard (finance-dashboard api/cash/record.js: the petty part of
// compute(), pettyShort, voidWouldShort, countBeforeBaseline, and the petty_deposit limit). Pure functions, no server
// imports, so the page, the save and the tests all work the same figures out.
//
// Finance's rule (in force from PETTY_MONTHLY_FROM): whatever is left in the box at the end of a month is deposited in
// the bank; it does not stay with the shop. So the box is two figures:
//   SHOULD HOLD NOW  = this month's petty cash only (taken from this month's sales - this month's expenses + corrections)
//   PENDING DEPOSIT  = what the box held at the end of last month, less the deposits recorded against it
// The physical box (what a count finds) is the two together.
//
// Everything starts at the shop's first count. An entry counts when it is dated after the count day, or was recorded
// after the count itself (the count is a snapshot of that moment).

import { PETTY_LOCK_FROM, PETTY_MONTHLY_FROM } from "@/lib/constants";
import type { CashDoc, PettyBoxEntry } from "@/lib/types";

type At = { box: number; pending: number; current: number };

const sum = (list: PettyBoxEntry[], type: string) => list.filter((e) => e.type === type).reduce((s, e) => s + e.amount, 0);
const corr = (list: PettyBoxEntry[]) => list.filter((e) => e.type === "correction" && e.target === "petty").reduce((s, e) => s + e.amount, 0);

/** The fields the box arithmetic reads from a stored cash-book entry. */
export function pettyBoxEntry(doc: CashDoc): PettyBoxEntry {
  const details = (doc.details || {}) as Record<string, unknown>;
  return {
    id: String(doc.id),
    type: String(doc.type),
    date: String(doc.date || ""),
    at: String(doc.at || ""),
    amount: Math.round(Number(doc.amount) || 0),
    target: String(details.target || ""),
    petty: Math.round(Number(details.petty) || 0),
    void: !!doc.void,
  };
}

/** The shop's first count: where every running figure starts. */
export function firstCount(entries: PettyBoxEntry[]) {
  return entries.filter((e) => !e.void && e.type === "count").sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at))[0] || null;
}

/**
 * The box day by day and as of `to`, with the breakdown of the period `from`..`to`. Null before the first count.
 * `extraDays` are days to step through that have no entry (the till's days), so a month with sales but no petty entry
 * yet still rolls on its 1st.
 */
export function pettyRun(entries: PettyBoxEntry[], from: string, to: string, extraDays: string[] = [], monthlyFrom = PETTY_MONTHLY_FROM) {
  const live = entries.filter((e) => !e.void && e.type !== "void");
  const golive = firstCount(live);
  if (!golive) return null;
  const after = (e: PettyBoxEntry) => e.date > golive.date || e.at > golive.at;
  const byDate = new Map<string, PettyBoxEntry[]>();
  for (const e of live) {
    if (!after(e)) continue;
    const list = byDate.get(e.date) || [];
    list.push(e);
    byDate.set(e.date, list);
  }
  // days before the count hold nothing to add up; stepping through them would only roll a month that was never counted
  const keys = [...new Set([golive.date, ...byDate.keys(), ...extraDays])].filter((d) => d >= golive.date).sort();

  const at = new Map<string, At>();
  const rollAt = new Map<string, number>(); // month start -> this month's cash that became pending at the roll
  const pendStart = new Map<string, number>(); // month start -> what was pending as the month began
  const fromMonth = new Map<string, number>(); // day -> the part of that day's deposits that came out of this month's cash
  let box = Math.round(Number(golive.petty) || 0);
  let pending = 0;
  let lastMonth = "";
  for (const day of keys) {
    const month = day.slice(0, 7);
    // the month turns: everything the box held at the end of last month becomes the pending deposit
    if (day >= monthlyFrom && lastMonth && month !== lastMonth) {
      rollAt.set(`${month}-01`, box - pending);
      pending = box;
      pendStart.set(`${month}-01`, box);
    }
    lastMonth = month;
    const list = byDate.get(day) || [];
    const deposits = sum(list, "petty_deposit");
    box += sum(list, "petty_topup") + sum(list, "petty_in") - sum(list, "expense") + corr(list) - deposits;
    // a deposit comes out of the pending money first; anything beyond it came out of this month's cash
    const fromPending = day >= monthlyFrom ? Math.min(deposits, Math.max(0, pending)) : 0;
    pending = day >= monthlyFrom ? pending - fromPending : 0;
    fromMonth.set(day, deposits - fromPending);
    at.set(day, { box, pending, current: box - pending });
  }

  let now: At | null = null;
  let lastDay = "";
  for (const day of keys) {
    if (day > to) break;
    now = at.get(day)!;
    lastDay = day;
  }
  if (!now) return { goliveDate: golive.date, at, now: null, lastDay: "", month: null, pendingMonth: null };
  // `to` is in a month with no day on record yet (the 1st, early morning): the roll has not happened in the loop
  const unrolled = to >= monthlyFrom && to.slice(0, 7) !== lastDay.slice(0, 7);
  const pendingBeforeRoll = now.pending;
  if (unrolled) now = { box: now.box, pending: now.box, current: 0 };

  const period = { topups: 0, received: 0, expenses: 0, corrections: 0, bankedFromMonth: 0, movedToPending: 0 };
  for (const day of keys) {
    if (day < from || day > to) continue;
    const list = byDate.get(day) || [];
    period.topups += sum(list, "petty_topup");
    period.received += sum(list, "petty_in");
    period.expenses += sum(list, "expense");
    period.corrections += corr(list);
    period.bankedFromMonth += fromMonth.get(day) || 0;
  }
  for (const [start, amount] of rollAt) if (start > from && start <= to) period.movedToPending += amount;
  if (unrolled && `${to.slice(0, 7)}-01` > from) period.movedToPending += now.box - pendingBeforeRoll;
  const opening = now.current - period.topups - period.received + period.expenses - period.corrections + period.bankedFromMonth + period.movedToPending;

  const monthStart = `${to.slice(0, 7)}-01`;
  const leftover = to < monthlyFrom ? 0 : (pendStart.get(monthStart) ?? (unrolled ? now.box : 0));
  const deposited = live.filter((e) => e.type === "petty_deposit" && e.date >= from && e.date <= to).reduce((s, e) => s + e.amount, 0);
  return {
    goliveDate: golive.date,
    at,
    now,
    lastDay,
    month: { opening, ...period, closing: now.current },
    pendingMonth: { leftover, deposited, pendingNow: now.pending },
  };
}

/** The lowest "should hold" figure from `start` to `today`, carrying the last earlier figure when no day falls in range. */
function worstFrom(at: Map<string, At>, start: string, today: string) {
  let worst: number | null = null;
  let worstDay = "";
  let carried: number | null = null;
  for (const day of [...at.keys()].sort()) {
    if (day > today) break;
    const value = at.get(day)!.current;
    if (day < start) {
      carried = value;
      continue;
    }
    if (worst == null || value < worst) {
      worst = value;
      worstDay = day;
    }
  }
  if (worst == null && carried != null) return { worst: carried, day: start };
  return worst == null ? null : { worst, day: worstDay };
}

/**
 * The petty lock: a shop cannot record an expense the box could not pay. With the expense included, the box must not end
 * any day below zero from the expense's own date (or the day the lock started) to today, so a back-dated expense cannot
 * leave an earlier day negative either. Returns what the box held without it and by how much it falls short, else null.
 * Before the first count nothing is judged. Finance is exempt (the caller decides).
 */
export function pettyShort(entries: PettyBoxEntry[], expense: { date: string; amount: number; at: string }, today: string) {
  const run = pettyRun([...entries, { id: "__new", type: "expense", date: expense.date, at: expense.at, amount: expense.amount }], "2000-01-01", today);
  if (!run) return null;
  const hit = worstFrom(run.at, expense.date > PETTY_LOCK_FROM ? expense.date : PETTY_LOCK_FROM, today);
  if (!hit || hit.worst >= 0) return null;
  const before = hit.worst + expense.amount;
  return { balance: before, shortBy: expense.amount - Math.max(0, before), day: hit.day };
}

/**
 * The opposite move: take cash from sales, spend it, then void the top-up. A shop's void of a top-up (or of cash
 * received) is refused when the box would end any day below zero without it. The honest fix works in the other order:
 * record the right entry, then void the wrong one.
 */
export function voidWouldShort(entries: PettyBoxEntry[], target: { id: string; type: string; date: string }, today: string) {
  if (target.type !== "petty_topup" && target.type !== "petty_in") return null;
  const run = pettyRun(entries.map((e) => (e.id === target.id ? { ...e, void: true } : e)), "2000-01-01", today);
  if (!run) return null;
  const hit = worstFrom(run.at, target.date > PETTY_LOCK_FROM ? target.date : PETTY_LOCK_FROM, today);
  return !hit || hit.worst >= 0 ? null : { balance: hit.worst, day: hit.day };
}

/** A count dated before the shop's first count would become the new baseline and rewrite every balance since. */
export function countBeforeBaseline(entries: PettyBoxEntry[], date: string) {
  const first = firstCount(entries);
  return !!first && date < first.date;
}

/** Last month's leftover still waiting to go to the bank, as of `today`. Null before the first count. */
export function pettyPendingNow(entries: PettyBoxEntry[], today: string) {
  return pettyRun(entries, "2000-01-01", today)?.now?.pending ?? null;
}
