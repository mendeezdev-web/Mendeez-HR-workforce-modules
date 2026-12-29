// What a shop can record in its cash book, and which fields each kind of entry needs. Plain data, no server imports,
// so the client form and the server action read the same list.

import { CARD_SLIP_ONLY_FROM, CASH_ADD_TYPES_NEED_COUNT, CASH_FIX_DAYS, CASH_FIX_TYPES, CASH_PETTY_TYPES, PETTY_GRACE_DAYS, REWARD_NUMBER_FROM, REWARD_WORDS } from "@/lib/constants";
import type { CashDoc, CashRuleEntry, DupEntry, RewardEntry } from "@/lib/types";

/**
 * One sales day's cash to deposit: till cash, less cash refunds, less cash moved into the petty box, less deposits
 * already recorded for that day. Expenses and staff till rewards are paid from the petty box, so they are not deducted
 * here; the cash for them reaches the box as a petty top-up, and the top-up is deducted.
 */
export function depositFigure(day: { cash: number; refund: number; topups: number; deposited: number }) {
  const expected = day.cash - day.refund - day.topups;
  return { expected, still: expected - day.deposited };
}

/**
 * The sales days that still have cash to deposit, newest first, after netting deposits recorded on the wrong day: a day
 * with more recorded than it had (one slip for several days, or a slip dated the bank day) pays for the nearest earlier
 * days still open. Residues under Rs 10 are rounding, not a pending deposit (the old app's rule).
 */
export function openDeposits(days: { date: string; still: number }[]) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date)).map((day) => ({ date: day.date, still: day.still }));
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i].still >= 0) continue;
    let excess = -sorted[i].still;
    for (let j = i - 1; j >= 0 && excess > 0; j--) {
      if (sorted[j].still <= 0) continue;
      const take = Math.min(excess, sorted[j].still);
      sorted[j].still -= take;
      excess -= take;
    }
    sorted[i].still = -excess;
  }
  return sorted.filter((day) => day.still >= 10).reverse();
}

/** True when what was typed for another expense head says it is a staff reward: rewards go through the bill check only. */
export function readsLikeReward(...typed: unknown[]) {
  return typed.some((text) => REWARD_WORDS.test(String(text ?? "")));
}

/** The photos a staff till reward must carry: one of every bill, and the card slip when any of it was paid by card. */
export function rewardPhotos(bills: { no: string; card: number }[]) {
  const list = bills.map((bill) => ({ field: `photo:${bill.no}`, of: bill.no, label: `Photo of bill ${bill.no}` }));
  if (bills.some((bill) => bill.card > 0)) list.push({ field: "photo:card", of: "card", label: "Photo of the card slip" });
  return list;
}

/** Is this expense a staff till-cash reward. */
export function isReward(entry: { type: string; category: string }) {
  return entry.type === "expense" && entry.category === "reward";
}

/**
 * Staff till-cash rewards for the days from..to: earned (the commission ledger, by sales day) against paid (reward
 * expenses recorded here, by the purchase day the reward is for, else the entry's own day). The same rule as the old app.
 */
export function rewardTotals(days: { d: string; rewards: { n: number; amt: number } }[], entries: RewardEntry[], from: string, to: string) {
  const inRange = (d: string) => d >= from && d <= to;
  const earned = days.filter((day) => inRange(day.d)).reduce((sum, day) => sum + day.rewards.amt, 0);
  const earnedCount = days.filter((day) => inRange(day.d)).reduce((sum, day) => sum + day.rewards.n, 0);
  const paidList = entries.filter((entry) => isReward(entry) && inRange(entry.purchaseDate || entry.date));
  const paid = paidList.reduce((sum, entry) => sum + entry.amount, 0);
  return { earned, earnedCount, paid, paidCount: paidList.length, unpaid: Math.max(0, earned - paid) };
}

/**
 * Whether a new entry repeats one already in the book, and how sure that is:
 *  - "same": a deposit with the same day, amount and bank reference. One slip is one deposit; never saved twice.
 *  - "likely": the same kind, day and amount saved within the last two minutes (a double press of Save), or a card
 *    settlement with the same day, amount and machine at any time (the live dashboard's rule). Both can be genuine
 *    (two Rs 200 water bottles, two batches of the same total), so the person may confirm and save anyway.
 *  - "": not a repeat. Two machines closing the same total on one day are two settlements, not one.
 */
export function duplicateKind(book: DupEntry[], entry: { type: string; date: string; amount: number; ref?: string; terminal?: string }, nowStamp: string): "" | "same" | "likely" {
  const now = Date.parse(nowStamp.replace(" ", "T") + "Z");
  const tidy = (v?: string) => String(v || "").replace(/\s+/g, "").toUpperCase();
  let likely = false;
  for (const row of book) {
    if (row.void || row.type !== entry.type || row.date !== entry.date || row.amount !== entry.amount) continue;
    if (entry.type === "deposit" && entry.ref && row.ref && tidy(row.ref) === tidy(entry.ref)) return "same";
    if (entry.type === "card_settlement") {
      if (tidy(row.terminal) === tidy(entry.terminal)) likely = true;
      continue;
    }
    const at = Date.parse(String(row.at).replace(" ", "T") + "Z");
    if (Number.isFinite(at) && Number.isFinite(now) && now - at >= 0 && now - at < 120_000) likely = true;
  }
  return likely ? "likely" : "";
}

/** True when the entry must not be saved: a sure repeat, or a likely one the person has not confirmed. */
export function isDuplicateEntry(book: DupEntry[], entry: { type: string; date: string; amount: number; ref?: string; terminal?: string }, nowStamp: string, confirmed = false) {
  const kind = duplicateKind(book, entry, nowStamp);
  return kind === "same" || (kind === "likely" && !confirmed);
}

// ---- Card settlement against the till ----

/** What a sales day settled on card: the slips the shop recorded; before CARD_SLIP_ONLY_FROM, GTech's figure when there are none. */
export function cardSettled(date: string, here: number, gtech: number) {
  if (here > 0) return here;
  return date < CARD_SLIP_ONLY_FROM ? gtech : 0;
}

// Ported from the live dashboard (finance-dashboard api/cash/record.js: tillCard and the card_settlement case).
// Card sales are never typed: the figure a slip is judged against comes from the till feed on the server.

/** What the till took on card for one shop-day: a full day from the feed, or today's figure so far. Null when the feed has neither. */
export function tillCard(
  shop: { days: { d: string; pos: { card: number } }[]; today?: { d: string; card: number; as_of?: string } } | null,
  date: string,
): { till: number; partial: boolean; asOf: string } | null {
  if (!shop) return null;
  const day = shop.days.find((x) => x.d === date);
  if (day) return { till: Math.round(Number(day.pos.card) || 0), partial: false, asOf: "" };
  if (shop.today && shop.today.d === date) return { till: Math.round(Number(shop.today.card) || 0), partial: true, asOf: String(shop.today.as_of || "") };
  return null;
}

/**
 * Whether a slip amount is far enough from the till to be a wrong day or a typo (Badar keyed 56,402 for 56,042). The
 * margin is 10% of the till, at least Rs 1,000. A finished day should match either way; today's slip only cannot be
 * BELOW what the till has already taken, because sales go on until the batch is closed.
 */
export function slipFarFromTill(amount: number, till: { till: number; partial: boolean } | null) {
  if (!till) return false;
  const gap = amount - till.till;
  const margin = Math.max(1000, Math.round(till.till * 0.1));
  return till.partial ? gap < -margin : Math.abs(gap) > margin;
}

/** From REWARD_NUMBER_FROM a purchase earns a staff till reward only when every one of its bills has a valid customer number ("" = none). */
export function rewardNeedsNumber(day: string, numbers: string[]) {
  return numbers.some((number) => !number) && day >= REWARD_NUMBER_FROM;
}

function normBill(value: string) {
  return value.trim().toUpperCase();
}

/**
 * What is still due on a purchase's till-cash reward: the reward the purchase earns, less every reward already recorded
 * against any of its bills (a void does not count). The same rule as the old app: one purchase, one reward, whoever rang it.
 */
export function rewardDue(purchase: { reward: number; bills: string[] }, book: { type: string; void?: boolean; category: string; bills: string[]; amount: number }[]) {
  const want = new Set(purchase.bills.map(normBill));
  const paid = book
    .filter((row) => !row.void && row.type === "expense" && row.category === "reward" && row.bills.some((bill) => want.has(normBill(bill))))
    .reduce((sum, row) => sum + row.amount, 0);
  return { paid, due: Math.max(0, purchase.reward - paid) };
}

// ---- What a shop may record or void, and how far back ----
// Ported from the live dashboard (finance-dashboard api/cash/record.js: fixability, goliveBlocked, pettyMonthClosed).
// Pure functions, so the page and the action can ask the same question and never disagree. Finance
// (CASH_FINANCE_ROLES) is exempt from all of them.

/** The few fields the rules read from a stored entry. */
export function cashRuleEntry(doc: CashDoc): CashRuleEntry {
  const details = (doc.details || {}) as Record<string, unknown>;
  return {
    id: String(doc.id),
    type: String(doc.type),
    date: String(doc.date || ""),
    at: String(doc.at || ""),
    void: !!doc.void,
    ofId: String(details.of_id || ""),
    category: String(details.category || ""),
  };
}

function daysBetween(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000;
}

/**
 * A month's petty record closes PETTY_GRACE_DAYS days after the month ends. After that a shop can neither add to that
 * month nor fix it; finance still can.
 */
export function pettyMonthClosed(date: string, today: string) {
  const month = date.slice(0, 7);
  if (month >= today.slice(0, 7)) return false;
  const prev = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  return !(month === prev && Number(today.slice(8, 10)) <= PETTY_GRACE_DAYS);
}

/** The shop's first count: the baseline every "should hold" figure starts from. */
function goLiveCount(live: CashRuleEntry[]) {
  return live.filter((e) => e.type === "count").sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at))[0] || null;
}

/**
 * Why this entry cannot be voided, as a flag for the page ("" when it can). A shop fixes its own entries within
 * CASH_FIX_DAYS, and only what finance has not touched: a day finance verified, a deposit matched to the bank, a
 * settlement day finance ticked, a reward already reviewed, the go-live count.
 */
export function voidRefusal(entries: CashRuleEntry[], target: CashRuleEntry, finance: boolean, today: string): string {
  if (target.void || target.type === "void") return "void";
  if (finance) return "";
  if (!CASH_FIX_TYPES.has(target.type)) return "voidtype";
  if (daysBetween(target.date, today) > CASH_FIX_DAYS) return "voidold";
  if (CASH_PETTY_TYPES.has(target.type) && pettyMonthClosed(target.date, today)) return "voidclosed";
  const live = entries.filter((e) => !e.void);
  const lastVerify = live.filter((e) => e.type === "verify").map((e) => e.date).sort().slice(-1)[0] || "";
  if (lastVerify && target.date <= lastVerify) return "voidverified";
  if (target.type === "deposit" && live.some((e) => e.type === "deposit_matched" && e.ofId === target.id)) return "voidmatched";
  if (target.type === "card_settlement" && live.some((e) => e.type === "card_settled" && e.date === target.date)) return "voidsettled";
  if (target.type === "expense" && target.category === "reward" && live.some((e) => e.type === "reward_review" && e.ofId === target.id)) return "voidreviewed";
  if (target.type === "count" && goLiveCount(live)?.id === target.id) return "voidgolive";
  return "";
}

/**
 * Why a new entry of this type and day cannot be recorded, as a flag for the page ("" when it can). A shop cannot
 * back-date past CASH_FIX_DAYS, cannot add to a closed petty month, and cannot record cash movements before its
 * go-live count exists.
 */
export function addRefusal(entries: CashRuleEntry[], type: string, date: string, finance: boolean, today: string): string {
  if (finance) return "";
  if (daysBetween(date, today) > CASH_FIX_DAYS) return "backdate";
  if (CASH_PETTY_TYPES.has(type) && pettyMonthClosed(date, today)) return "closed";
  if (CASH_ADD_TYPES_NEED_COUNT.has(type) && !entries.some((e) => !e.void && e.type === "count")) return "golive";
  return "";
}
