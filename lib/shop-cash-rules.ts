// What a shop can record in its cash book, and which fields each kind of entry needs. Plain data, no server imports,
// so the client form and the server action read the same list.

export const CASH_TYPES = [
  { id: "deposit", label: "Bank deposit" },
  { id: "petty_topup", label: "Petty cash top-up" },
  { id: "expense", label: "Expense from the petty box" },
  { id: "card_settlement", label: "Card settlement batch" },
  { id: "count", label: "Cash count (drawer and petty)" },
] as const;

export type CashType = (typeof CASH_TYPES)[number]["id"];

/** Expense categories as the GTech cash book names them. The staff till reward ("reward") is separate: see REWARD_CATEGORY. */
export const EXPENSE_CATEGORIES: { code: string; name: string }[] = [
  { code: "0001", name: "Water" },
  { code: "0002", name: "Fuel" },
  { code: "0003", name: "Conveyance" },
  { code: "0004", name: "Repair & Maintenance" },
  { code: "0005", name: "Entertainment" },
  { code: "0006", name: "Stationery" },
  { code: "0007", name: "Courier" },
  { code: "0008", name: "Alteration" },
  { code: "0009", name: "Janitorial & Cleaning" },
  { code: "0010", name: "Money Change" },
  { code: "0013", name: "Marketing & Advertisement" },
  { code: "0014", name: "Labour Inspection fee" },
  { code: "0016", name: "Consumables" },
  { code: "0017", name: "Other Expenses" },
  { code: "0018", name: "Internet Charges" },
];

export const MAX_CASH_AMOUNT = 10_000_000;

/** Entries that may carry a photo: the deposit slip, the expense receipt, the card batch slip. */
export const SLIP_TYPES = new Set<string>(["deposit", "expense", "card_settlement"]);

/** Labels for every kind of entry the book holds, including the ones only finance or the old app wrote. */
export const ENTRY_LABELS: Record<string, string> = {
  deposit: "Bank deposit",
  petty_topup: "Petty top-up from sales",
  petty_in: "Cash into petty, not from sales",
  petty_deposit: "Petty cash deposited",
  expense: "Expense",
  card_settlement: "Card settlement",
  count: "Cash count",
  correction: "Correction",
  verify: "Verified",
  card_settled: "Card bank credit",
  deposit_matched: "Deposit matched",
  reward_review: "Reward review",
};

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

type RewardEntry = { type: string; amount: number; date: string; category: string; purchaseDate: string };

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

type DupEntry = { type: string; date: string; amount: number; at: string; ref?: string; void?: boolean };

/**
 * Whether a new entry repeats one already in the book: a deposit with the same day, amount and bank reference, or any
 * entry of the same kind, day and amount saved within the last two minutes (a double press of Save).
 */
export function isDuplicateEntry(book: DupEntry[], entry: { type: string; date: string; amount: number; ref?: string }, nowStamp: string) {
  const now = Date.parse(nowStamp.replace(" ", "T") + "Z");
  return book.some((row) => {
    if (row.void || row.type !== entry.type || row.date !== entry.date || row.amount !== entry.amount) return false;
    if (entry.type === "deposit" && entry.ref && row.ref && row.ref.replace(/\s+/g, "").toUpperCase() === entry.ref.replace(/\s+/g, "").toUpperCase()) return true;
    const at = Date.parse(String(row.at).replace(" ", "T") + "Z");
    return Number.isFinite(at) && Number.isFinite(now) && now - at >= 0 && now - at < 120_000;
  });
}

/** The staff till-cash reward, recorded as a petty-box expense that names the purchase's bills. */
export const REWARD_CATEGORY = { code: "reward", name: "Staff till-cash reward (bill)" };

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
