import { canOpen } from "@/lib/access";
import { getMarketingPulse } from "@/lib/live/marketing-pulse";
import { pktToday } from "@/lib/services/dates";
import { CARD, money, pkr } from "./ui";

/** Yesterday against the 7 days before it, from Shopify's placed orders. Read when the page opens. Marketing module only. */
export async function PulseTab({ email }: { email: string }) {
  if (!canOpen(email, "marketing")) {
    return <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">The pulse is not open to this login.</p>;
  }
  const pulse = await getMarketingPulse(pktToday());
  if (!pulse) {
    return (
      <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">
        Shopify orders did not answer, so the Pulse is not shown. Try again in a minute.
      </p>
    );
  }
  const y = pulse.yesterday;
  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground">
        Placed orders from Shopify, by Pakistan date. Revenue is gross placed revenue, as the e-com report shows it.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className={CARD}>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Yesterday revenue</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{money(y.revenue)}</p>
          <p className="text-sm text-muted-foreground mt-1">
            {pulse.deltaPct == null ? "No week to compare with" : `${pulse.deltaPct >= 0 ? "+" : ""}${pulse.deltaPct}% against the 7-day average`}
          </p>
        </div>
        <div className={CARD}>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Yesterday orders</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{pkr.format(y.orders)}</p>
          <p className="text-sm text-muted-foreground mt-1">7-day average {pkr.format(pulse.weekAvgOrders)} a day</p>
        </div>
        <div className={CARD}>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Yesterday AOV</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{money(y.aov)}</p>
          <p className="text-sm text-muted-foreground mt-1">Revenue over orders</p>
        </div>
        <div className={CARD}>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">7-day average revenue</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{money(pulse.weekAvgRevenue)}</p>
          <p className="text-sm text-muted-foreground mt-1">A day, over the 7 days before yesterday</p>
        </div>
      </div>
      <p className="mt-4 text-sm text-muted-foreground">Channel mix is not on this screen yet.</p>
    </>
  );
}
