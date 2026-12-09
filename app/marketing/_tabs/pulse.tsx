import { CARD, MARKETING_TABLE_WRAP, SECTION } from "@/lib/constants";
import { canOpen } from "@/lib/access";
import Link from "next/link";
import { getMarketingPulse, getPulseChannelMix } from "@/lib/live/marketing-pulse";
import { pktToday } from "@/lib/services/dates";
import { money, pkr } from "./ui";

/** Yesterday against the 7 days before it, from Shopify's placed orders. Read when the page opens. Marketing module only. */
export async function PulseTab({ email }: { email: string }) {
  if (!canOpen(email, "marketing")) {
    return <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">The pulse is not open to this login.</p>;
  }
  const today = pktToday();
  const [pulse, mix] = await Promise.all([getMarketingPulse(today), getPulseChannelMix(today)]);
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
      <h2 className={SECTION}>Channel mix{mix ? `, ${dayMonth(mix.from)} to ${dayMonth(mix.to)}` : ""}</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Where the orders were placed, by Shopify&apos;s order source, over the 7 complete days ending yesterday. Cancelled orders are left
        out; draft orders are their own line. Where shoppers came from (social, search, direct) is on the{" "}
        <Link href="/ecom-report" className="underline">e-com report</Link>.
      </p>
      {!mix ? (
        <p className="mt-2 text-sm text-muted-foreground">The order sources did not come back with the Shopify pull, so the mix is not shown.</p>
      ) : mix.channels.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No orders in those 7 days.</p>
      ) : (
        <div className={MARKETING_TABLE_WRAP}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="px-3 py-2 font-medium">Channel</th>
                <th className="px-3 py-2 text-right font-medium">Orders</th>
                <th className="px-3 py-2 text-right font-medium">Revenue</th>
                <th className="px-3 py-2 text-right font-medium">Share of revenue</th>
                <th className="px-3 py-2 text-right font-medium">Share of orders</th>
                <th className="px-3 py-2 text-right font-medium">AOV</th>
              </tr>
            </thead>
            <tbody>
              {mix.channels.map((c) => (
                <tr key={c.source} className="border-b last:border-0">
                  <td className="px-3 py-2">{c.label}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{pkr.format(c.orders)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(c.revenue)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    <span className="inline-flex items-center justify-end gap-2">
                      <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-muted sm:inline-block" aria-hidden>
                        <span className="block h-full bg-foreground/60" style={{ width: `${Math.min(100, c.sharePct)}%` }} />
                      </span>
                      {c.sharePct.toFixed(1)}%
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{c.ordersPct.toFixed(1)}%</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(c.aov)}</td>
                </tr>
              ))}
              <tr className="font-medium">
                <td className="px-3 py-2">All channels</td>
                <td className="px-3 py-2 text-right tabular-nums">{pkr.format(mix.orders)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(mix.revenue)}</td>
                <td className="px-3 py-2 text-right tabular-nums">100%</td>
                <td className="px-3 py-2 text-right tabular-nums">100%</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(mix.orders ? mix.revenue / mix.orders : 0)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function dayMonth(day: string) {
  return `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
}
