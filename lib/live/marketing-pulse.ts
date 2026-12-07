// The Pulse, read when the page opens. The daily orders come from the e-com snapshot (Shopify, cached 15 minutes). Null when
// that pull did not answer, so the screen can say so instead of showing zeros.
import { getEcomSnapshot } from "@/lib/live/ecom-report-snapshot";
import { pulseChannelMix, pulseFor, type ChannelMix, type Pulse } from "@/lib/marketing/pulse-rules";

export async function getMarketingPulse(today: string): Promise<Pulse | null> {
  const snapshot = await getEcomSnapshot();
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
  const snapshot = await getEcomSnapshot();
  if (!snapshot?.source_daily_30d) return null;
  return pulseChannelMix(snapshot.source_daily_30d, today);
}
