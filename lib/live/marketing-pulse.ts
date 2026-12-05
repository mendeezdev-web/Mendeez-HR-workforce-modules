// The Pulse, read when the page opens. The daily orders come from the e-com snapshot (Shopify, cached 15 minutes). Null when
// that pull did not answer, so the screen can say so instead of showing zeros.
import { getEcomSnapshot } from "@/lib/live/ecom-report-snapshot";
import { pulseFor, type Pulse } from "@/lib/marketing/pulse-rules";

export async function getMarketingPulse(today: string): Promise<Pulse | null> {
  const snapshot = await getEcomSnapshot();
  if (!snapshot) return null;
  return pulseFor(
    snapshot.daily.map((row) => ({ d: row.d, orders: row.orders, revenue: row.revenue })),
    today,
  );
}
