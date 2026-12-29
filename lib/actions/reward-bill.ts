"use server";

import { canOpen, shopLock } from "@/lib/access";
import { canSeeShop } from "@/lib/access-shops";
import { requireUser } from "@/lib/session";
import { shopByCode } from "@/lib/shops";
import { findReward } from "@/lib/shop-cash-save";
import type { RewardCheck } from "@/lib/types";

/**
 * "Check the bill" on the staff till reward form: the whole purchase behind one bill number and what is due on it.
 * Reads only. Saving works the reward out again, so nothing shown here can change the amount that is recorded.
 */
export async function checkRewardBill(store: string, billNo: string): Promise<RewardCheck> {
  const email = await requireUser({ reads: true });
  const code = shopLock(email) || String(store || "");
  const shop = shopByCode(code);
  if (!shop || (!canOpen(email, "outlets") && !canOpen(email, "finance")) || !(await canSeeShop(email, shop.code))) return { flag: "forbidden" };
  const bill = String(billNo || "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 40);
  if (!bill) return { flag: "bill" };
  const found = await findReward(shop.code, bill);
  if (!found.purchase) return { flag: found.flag };
  const { purchase, owed } = found;
  return {
    flag: found.flag,
    purchase: {
      day: purchase.d,
      customer: purchase.cust,
      phone: purchase.phone,
      sellers: purchase.sellers.map((s) => ({ name: s.name, pct: s.pct, rs: s.rs })),
      bills: purchase.bills.map((b) => ({ no: b.no, time: b.t, net: b.net, cash: b.cash, card: b.card })),
      net: purchase.net,
      reward: purchase.reward,
      paid: owed.paid,
      due: owed.due,
      what: `Till-cash reward - ${purchase.name}${purchase.bills.length > 1 ? ` - ${purchase.bills.length} bills` : ""}`,
    },
  };
}
