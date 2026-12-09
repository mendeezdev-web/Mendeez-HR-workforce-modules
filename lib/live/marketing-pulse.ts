// The Pulse, read when the page opens. The daily orders come from Shopify's placed orders (getEcomDaily, cached 15 minutes). Null when
// that pull did not answer, so the screen can say so instead of showing zeros.
import type { ChannelMix, Pulse } from "@/lib/types";
import { getEcomDaily } from "@/lib/live/ecom-report-snapshot";
import { pulseChannelMix, pulseFor } from "@/lib/marketing/pulse-rules";

export async function getMarketingPulse(today: string): Promise<Pulse | null> {
  const snapshot = await getEcomDaily();
  if (!snapshot) return null;
  return pulseFor(
    snapshot.daily.map((row) => ({ d: row.d, orders: row.orders, revenue: row.revenue })),
    today,
  );
}

/**
 * Where the last 7 complete days' orders were placed (Shopify sourceName), from the same snapshot. Kept apart from
 * getMarketingPulse so the briefing's input does not change. Null when the pull did not answer or carries no sources.
 */
export async function getPulseChannelMix(today: string): Promise<ChannelMix | null> {
  const snapshot = await getEcomDaily();
  if (!snapshot) return null;
  return pulseChannelMix(snapshot.source_daily_30d, today);
}
