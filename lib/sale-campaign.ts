// The name and the dates of the sale campaign, as people may see them. Both come from one setting, the app_config
// document `red_november` (the key keeps its old name; its fields name, launch and to are the campaign).
//
// Display only. The same dates also drive targets, pace and the clearance flags; those read the setting themselves
// (lib/live/retail-sale.ts, retail-stock.ts, addon-reports-feed.ts) and nothing here changes them.
import { pktToday } from "@/lib/services/dates";

// The setting, and promotions in GTech, can still carry a past sale's name. It must not come back on a screen.
const PAST_SALE = /\bred\s*nov(?:ember)?(?:-\d+)?\b|\bwinter\s*sale\b/gi;

/** The campaign's name for a screen; "" when none is stored or the stored one is a past sale's. */
export function campaignName(stored: unknown): string {
  const name = String(stored ?? "").trim();
  return name.search(PAST_SALE) >= 0 ? "" : name;
}

/** A GTech promotion's name without a past sale's name in it. The promotion code beside it still identifies it. */
export function withoutPastSale(name: string): string {
  return name.replace(PAST_SALE, "").replace(/\s+/g, " ").trim();
}

/** True from the launch day to the last day, both included, by the Pakistan date. */
export function campaignLive(sale: { launch: string; to: string }, today = pktToday()): boolean {
  return Boolean(sale.launch) && today >= sale.launch && today <= sale.to;
}
