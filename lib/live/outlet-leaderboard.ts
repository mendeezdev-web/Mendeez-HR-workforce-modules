import { SHOPS } from "@/lib/constants";
import { getCommissionV2 } from "@/lib/live/commission-feed";
import { getShopCash } from "@/lib/live/shop-cash-feed";
import { addDays } from "@/lib/services/dates";

/**
 * The Outlet Leaderboard, as on the old app's My Outlet > Leaderboard tab: every shop ranked by how much of this
 * month's target it has reached (that is what pays the commission), with a red mark when the shop skipped GTech's
 * Daily Sales Report on a sales day this month.
 *
 * Sold and target are the commission feed's (full days through yesterday, the targets document's shop targets), so the
 * percentages are the ones My month and the commission board show. Achieved is rounded DOWN, as the old board did.
 */

export type LeaderDsr = { neverFiled: boolean; missing: string[] };

export type LeaderRow = {
  rank: number;
  code: string;
  name: string;
  /** whole percent of the month target reached, rounded down; null when the shop has no target */
  pct: number | null;
  sold: number;
  target: number;
  /** null when the cash feed could not be read */
  dsr: LeaderDsr | null;
};

export type Leaderboard = { month: string; through: string; rows: LeaderRow[]; error: string; dsrError: string };

export async function getLeaderboard(): Promise<Leaderboard> {
  const [feedGot, cashGot] = await Promise.allSettled([getCommissionV2(), getShopCash()]);
  if (feedGot.status === "rejected") {
    return { month: "", through: "", rows: [], error: "This month's shop figures could not be read just now. Reload in a minute.", dsrError: "" };
  }
  const feed = feedGot.value;
  const nets = feed.shop_nets;
  const targets = feed.shop_targets;
  if (!nets || !targets) {
    // a copy saved before the leaderboard figures were added: the next rebuild (within minutes) carries them
    return { month: feed.month, through: "", rows: [], error: "The leaderboard figures are being worked out. Reload in a few minutes.", dsrError: "" };
  }
  const monthStart = `${feed.month}-01`;
  const through = feed.elapsed_days > 0 ? addDays(monthStart, feed.elapsed_days - 1) : "";

  // DSR discipline: a day this month (through yesterday) on which the till sold and no Daily Sales Report was punched
  const dsrBy = new Map<string, LeaderDsr>();
  let dsrError = "";
  if (cashGot.status === "fulfilled") {
    for (const shop of cashGot.value.shops) {
      const missing = shop.days.filter((day) => day.d >= monthStart && day.pos.bills > 0 && !day.dsr.filed).map((day) => day.d);
      dsrBy.set(shop.code, { neverFiled: Boolean(shop.legacy.never_filed), missing });
    }
  } else {
    dsrError = "The Daily Sales Report check could not be read just now.";
  }

  const codes = [...new Set([...Object.keys(targets), ...Object.keys(nets)])].filter((code) => SHOPS.some((shop) => shop.code === code));
  const rows: LeaderRow[] = codes.map((code) => {
    const sold = nets[code] || 0;
    const target = targets[code] || 0;
    return {
      rank: 0,
      code,
      name: SHOPS.find((shop) => shop.code === code)?.name || code,
      pct: target > 0 ? Math.floor((sold / target) * 100) : null,
      sold,
      target,
      dsr: dsrBy.get(code) ?? null,
    };
  });
  rows.sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || b.sold - a.sold);
  rows.forEach((row, index) => (row.rank = index + 1));
  return { month: feed.month, through, rows, error: "", dsrError };
}
