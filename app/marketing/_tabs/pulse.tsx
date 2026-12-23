import { Info } from "@/components/info";
import { MONTH_ABBRS, SECTION } from "@/lib/constants";
import { canOpen } from "@/lib/access";
import Link from "next/link";
import type { CSSProperties } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getMarketingPulse, getPulseChannelMix } from "@/lib/live/marketing-pulse";
import { pktToday } from "@/lib/services/dates";
import { money, pkr } from "./ui";

/** Yesterday against the 7 days before it, from Shopify's placed orders. Read when the page opens. Marketing module only. */
export async function PulseTab({ email }: { email: string }) {
  if (!canOpen(email, "marketing")) {
    return (
      <Card className="mt-4">
        <CardContent>
          <p>The pulse is not open to this login.</p>
        </CardContent>
      </Card>
    );
  }
  const today = pktToday();
  const [pulse, mix] = await Promise.all([getMarketingPulse(today), getPulseChannelMix(today)]);
  if (!pulse) {
    return (
      <Card className="mt-4">
        <CardContent>
          <p>Shopify orders did not answer, so the Pulse is not shown. Try again in a minute.</p>
        </CardContent>
      </Card>
    );
  }
  const y = pulse.yesterday;
  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground"><Info label="How this works">Placed orders from Shopify, by Pakistan date. Revenue is gross placed revenue, as the e-com report shows it.</Info></p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Yesterday revenue</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{money(y.revenue)}</p>
            <p className="text-sm text-muted-foreground mt-1">
              {pulse.deltaPct == null ? "No week to compare with" : `${pulse.deltaPct >= 0 ? "+" : ""}${pulse.deltaPct}% against the 7-day average`}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Yesterday orders</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{pkr.format(y.orders)}</p>
            <p className="text-sm text-muted-foreground mt-1">7-day average {pkr.format(pulse.weekAvgOrders)} a day</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Yesterday AOV</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{money(y.aov)}</p>
            <p className="text-sm text-muted-foreground mt-1">Revenue over orders</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">7-day average revenue</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{money(pulse.weekAvgRevenue)}</p>
            <p className="text-sm text-muted-foreground mt-1">A day, over the 7 days before yesterday</p>
          </CardContent>
        </Card>
      </div>
      <h2 className={SECTION}>Channel mix{mix ? `, ${dayMonth(mix.from)} to ${dayMonth(mix.to)}` : ""}{" "}<Info>Where the orders were placed, by Shopify&apos;s order source, over the 7 complete days ending yesterday. Cancelled orders are left out; draft orders are their own line. Where shoppers came from (social, search, direct) is on the{" "}<Link href="/ecom-report" className="underline">e-com report</Link>.</Info></h2>
      {!mix ? (
        <p className="mt-2 text-sm text-muted-foreground">The order sources did not come back with the Shopify pull, so the mix is not shown.</p>
      ) : mix.channels.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No orders in those 7 days.</p>
      ) : (
        <Card className="mt-2 py-0">
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="h-auto py-2">Channel</TableHead>
                  <TableHead className="h-auto py-2 text-right">Orders</TableHead>
                  <TableHead className="h-auto py-2 text-right">Revenue</TableHead>
                  <TableHead className="h-auto py-2 text-right">Share of revenue</TableHead>
                  <TableHead className="h-auto py-2 text-right">Share of orders</TableHead>
                  <TableHead className="h-auto py-2 text-right">AOV</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {mix.channels.map((c, i) => (
                  <TableRow key={c.source}>
                    <TableCell className="py-2">{c.label}</TableCell>
                    <TableCell className="py-2 text-right tabular-nums">{pkr.format(c.orders)}</TableCell>
                    <TableCell className="py-2 text-right tabular-nums">{money(c.revenue)}</TableCell>
                    <TableCell className="py-2 text-right tabular-nums">
                      <div className="inline-flex items-center justify-end gap-2">
                        <Progress value={Math.min(100, c.sharePct)} style={{ "--i": i } as CSSProperties} className="hidden w-16 sm:inline-flex" trackClassName="h-1.5" indicatorClassName="bg-foreground/60 chart-grow-x" aria-hidden />
                        {c.sharePct.toFixed(1)}%
                      </div>
                    </TableCell>
                    <TableCell className="py-2 text-right tabular-nums text-muted-foreground">{c.ordersPct.toFixed(1)}%</TableCell>
                    <TableCell className="py-2 text-right tabular-nums">{money(c.aov)}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="font-medium">
                  <TableCell className="py-2">All channels</TableCell>
                  <TableCell className="py-2 text-right tabular-nums">{pkr.format(mix.orders)}</TableCell>
                  <TableCell className="py-2 text-right tabular-nums">{money(mix.revenue)}</TableCell>
                  <TableCell className="py-2 text-right tabular-nums">100%</TableCell>
                  <TableCell className="py-2 text-right tabular-nums">100%</TableCell>
                  <TableCell className="py-2 text-right tabular-nums">{money(mix.orders ? mix.revenue / mix.orders : 0)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </>
  );
}

function dayMonth(day: string) {
  return `${Number(day.slice(8, 10))} ${MONTH_ABBRS[Number(day.slice(5, 7)) - 1]}`;
}
