// Which purchases earned a staff till reward, for checking them against the cash book. Server-only.
import { FRESH_MS_5_MIN, REWARD_LAST_MONTH_DAYS } from "@/lib/constants";
import { getBillsRecent, getCommissionLedger } from "@/lib/live/commission-feed";
import { withLastMonth } from "@/lib/reward-ledger";
import { cached } from "@/lib/services/cache";
import { pktToday } from "@/lib/services/dates";
import type { TillLedgerRow } from "@/lib/types";

/** Last month's rewards are still being recorded, so they are checked beside this month's. */
export const checksLastMonth = (today: string) => Number(today.slice(8, 10)) <= REWARD_LAST_MONTH_DAYS;

/** This month's rewarded purchases, and on the 1st to the 3rd last month's too. Throws when either cannot be read. */
export async function getRewardLedger(today = pktToday()): Promise<TillLedgerRow[]> {
  const [ledger, recent] = await Promise.all([getCommissionLedger(), checksLastMonth(today) ? cached("reward-ledger:recent", FRESH_MS_5_MIN, getBillsRecent) : null]);
  return recent ? withLastMonth(ledger.till, recent.purchases, today) : ledger.till;
}
