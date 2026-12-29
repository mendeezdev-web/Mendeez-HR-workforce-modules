// The Cash tab's look-back: one shop's cash, card, expenses and staff till rewards for a period the manager picks
// (This month, Last month, Month before, Last 7 or 30 days, or any from-to inside what the feed holds). The port of the
// old app's lib/cashrecon.js (sections A, B, E and F). Pure: the page and the CSV download compute the same figures.

import { ISO_DATE_RE, PRESETS } from "@/lib/constants";
import type { CardRow, CashDay, CashRow, ExpenseRow, RewardRow, SlimEntry, TillLedgerRow } from "@/lib/types";
import { isReward } from "@/lib/shop-cash-rules";

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function presetRange(id: string, today: string): { from: string; to: string } | null {
  const t = Date.parse(today + "T00:00:00Z");
  const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1];
  if (id === "this") return { from: iso(Date.UTC(y, m, 1)), to: today };
  if (id === "last") return { from: iso(Date.UTC(y, m - 1, 1)), to: iso(Date.UTC(y, m, 0)) };
  if (id === "prev2") return { from: iso(Date.UTC(y, m - 2, 1)), to: iso(Date.UTC(y, m - 1, 0)) };
  if (id === "7") return { from: iso(t - 6 * 864e5), to: today };
  if (id === "30") return { from: iso(t - 29 * 864e5), to: today };
  return null;
}

/**
 * The period from the address: a preset (`p`), else `from`/`to`, else this month. It is kept inside what the feed
 * holds (`min`, the first day it reads) and never runs past today; `note` says when it had to be cut.
 */
export function readPeriod(q: { p?: string; from?: string; to?: string }, today: string, min: string) {
  let preset = PRESETS.some((x) => x.id === q.p) ? String(q.p) : "";
  let range = preset ? presetRange(preset, today)! : null;
  if (!range && ISO_DATE_RE.test(q.from || "") && ISO_DATE_RE.test(q.to || "")) {
    const [a, b] = [q.from!, q.to!].sort();
    range = { from: a, to: b };
  }
  if (!range) {
    preset = "this";
    range = presetRange("this", today)!;
  }
  let note = "";
  if (range.to > today) range = { ...range, to: today };
  if (min && range.from < min) {
    note = "The period was cut to the days the cash figures hold.";
    range = { from: min, to: range.to < min ? min : range.to };
  }
  if (!preset) preset = PRESETS.find((x) => {
    const r = presetRange(x.id, today)!;
    return r.from === range!.from && r.to === range!.to;
  })?.id || "";
  return { ...range, preset, note };
}

/** A) cash: cash sales − refunds − taken to the petty box = should be deposited, against deposited here and the DSR. */
export function cashRecon(days: CashDay[], from: string, to: string) {
  const rows: CashRow[] = [];
  const tot = { sales: 0, refunds: 0, topups: 0, should: 0, deposited: 0, gtech: 0, diff: 0 };
  let running = 0;
  for (const day of days) {
    if (day.date < from || day.date > to) continue;
    const should = day.cash - day.refund - day.topups;
    const diff = should - day.deposited;
    running += diff;
    tot.sales += day.cash;
    tot.refunds += day.refund;
    tot.topups += day.topups;
    tot.should += should;
    tot.deposited += day.deposited;
    tot.gtech += day.dsrDeposit || 0;
    tot.diff += diff;
    if (day.cash || day.refund || day.topups || day.deposited || day.dsrDeposit) {
      rows.push({ d: day.date, sales: day.cash, refunds: day.refund, topups: day.topups, should, deposited: day.deposited, gtech: day.dsrDeposit, filed: day.filed, diff, running });
    }
  }
  return { rows, tot };
}

/** B) card: card sales on the till against the batches settled (the slip here; for days before CARD_SLIP_ONLY_FROM, else the DSR terminal rows). */
export function cardRecon(days: CashDay[], from: string, to: string) {
  const rows: CardRow[] = [];
  const tot = { sales: 0, settled: 0, diff: 0, unsettled: 0 };
  for (const day of days) {
    if (day.date < from || day.date > to || (!day.card && !day.settled)) continue;
    const diff = day.settled - day.card;
    tot.sales += day.card;
    tot.settled += day.settled;
    tot.diff += diff;
    if (day.card > 0 && !day.settled) tot.unsettled++;
    rows.push({ d: day.date, sales: day.card, settled: day.settled, diff, source: day.settled ? (day.settledHere ? "here" : "gtech") : "" });
  }
  return { rows, tot };
}

/** E) expenses from the petty box, day by day and by head, with what the DSRs carry for the same days. */
export function expenseRecon(entries: SlimEntry[], days: CashDay[], from: string, to: string) {
  const rows: ExpenseRow[] = entries
    .filter((e) => e.type === "expense" && e.date >= from && e.date <= to)
    .sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at))
    .map((e) => ({ id: e.id, d: e.date, head: isReward(e) ? "Staff till-cash reward" : e.categoryName || e.category || "Expense", what: e.what, amount: e.amount, by: e.by, slips: e.slips, oldPhotos: e.oldPhotos, reward: isReward(e) }));
  const byHead = new Map<string, { head: string; n: number; amount: number }>();
  for (const row of rows) {
    const held = byHead.get(row.head) || { head: row.head, n: 0, amount: 0 };
    held.n++;
    held.amount += row.amount;
    byHead.set(row.head, held);
  }
  const sum = (list: { amount: number }[]) => list.reduce((s, x) => s + x.amount, 0);
  const topups = entries.filter((e) => e.type === "petty_topup" && e.date >= from && e.date <= to);
  const gtech = days.filter((d) => d.date >= from && d.date <= to).reduce((s, d) => s + (d.dsrExpenses || 0), 0);
  return { rows, heads: [...byHead.values()].sort((a, b) => b.amount - a.amount), total: sum(rows), topups: sum(topups), gtech };
}

const norm = (bill: string) => bill.trim().toUpperCase();

/**
 * F) staff till-cash rewards, purchase by purchase: every purchase the commission ledger says earned a reward against
 * the reward entries recorded here on its bills, with the area manager's or finance's review. Ledger rows exist for the
 * commission month (and for last month on the 1st to the 3rd); `detailFrom`/`detailTo` say which days have them.
 */
export function rewardAudit(till: TillLedgerRow[], code: string, entries: SlimEntry[], from: string, to: string) {
  const rewards = entries.filter(isReward);
  const reviews = new Map<string, SlimEntry>();
  for (const e of [...entries].filter((x) => x.type === "reward_review" && x.ofId).sort((a, b) => a.at.localeCompare(b.at))) reviews.set(e.ofId, e);
  const mine = till.filter((row) => row.loc === code);
  const rows: RewardRow[] = mine
    .filter((row) => row.dt >= from && row.dt <= to)
    .map((row) => {
      const want = new Set(row.bills.map(norm));
      const paidAll = rewards.filter((e) => e.bills.some((b) => want.has(norm(b)))).sort((a, b) => a.at.localeCompare(b.at));
      const first = paidAll[0];
      const review = first ? reviews.get(first.id) : undefined;
      const seller = row.shared && row.sellers.length > 1 ? row.sellers.map((s) => `${s.name} ${s.pct}% (${Math.round(s.rs).toLocaleString("en-PK")})`).join(" + ") : row.name || row.code;
      return {
        d: row.dt,
        bills: row.bills,
        seller,
        customer: row.customer,
        net: row.bill_net,
        redeem: row.redeem,
        reward: row.reward,
        flags: row.flags,
        paid: first ? { id: first.id, amount: paidAll.reduce((s, e) => s + e.amount, 0), slips: paidAll.flatMap((e) => e.slips), oldPhotos: paidAll.reduce((s, e) => s + e.oldPhotos, 0), by: first.by } : null,
        review: review ? { ok: review.ok !== false, note: review.note, by: review.by, at: review.at } : null,
      };
    })
    .sort((a, b) => a.d.localeCompare(b.d) || a.bills[0].localeCompare(b.bills[0]));
  const earned = rows.reduce((s, r) => s + r.reward, 0);
  const recorded = rows.reduce((s, r) => s + (r.paid ? r.paid.amount : 0), 0);
  const missing = rows.filter((r) => !r.paid);
  const flagged = rows.filter((r) => r.flags.length);
  const dates = mine.map((r) => r.dt).sort();
  return {
    rows,
    earned,
    recorded,
    notRecorded: missing.reduce((s, r) => s + r.reward, 0),
    notRecordedCount: missing.length,
    flagged: flagged.length,
    flaggedOpen: flagged.filter((r) => r.paid && !r.review).length,
    detailFrom: dates[0] || "",
    detailTo: dates[dates.length - 1] || "",
  };
}
