// Joins last month's rewarded purchases to this month's ledger. Pure.
import { monthBefore } from "@/lib/commission-close";
import type { TillLedgerRow } from "@/lib/types";

export type RecentPurchase = {
  loc: string; shop: string; d: string; cust: string; code: string; name: string; shared: boolean;
  sellers: TillLedgerRow["sellers"];
  bills: { no: string }[];
  net: number; cash: number; card: number; reward: number; paid_base: number; redeem: number; flags: string[]; max_gap_min: number;
};

/**
 * `till` plus last month's purchases that earned a reward. When the ledger still holds last month (the new month's
 * targets are not approved yet) its own rows are used and nothing is added, so no purchase is listed twice.
 */
export function withLastMonth(till: TillLedgerRow[], recent: RecentPurchase[], today: string): TillLedgerRow[] {
  const last = monthBefore(today);
  if (till.some((row) => row.dt.startsWith(last))) return till;
  const rows = recent
    .filter((p) => p.d.startsWith(last) && p.reward > 0)
    .map((p) => {
      const bills = p.bills.map((bill) => bill.no);
      return {
        dt: p.d, bill: bills[0] || "", bills, split: bills.length > 1, loc: p.loc, shop: p.shop, code: p.code, name: p.name, shared: p.shared, sellers: p.sellers,
        customer: p.cust, bill_net: p.net, cash: p.cash, card: p.card, reward: p.reward, paid_base: p.paid_base, redeem: p.redeem, flags: p.flags, max_gap_min: p.max_gap_min,
      };
    });
  return [...rows, ...till].sort((a, b) => a.dt.localeCompare(b.dt) || a.shop.localeCompare(b.shop) || a.bill.localeCompare(b.bill));
}
