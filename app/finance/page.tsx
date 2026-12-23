import { Info } from "@/components/info";
import { CARD_TONE, COD_WINDOW_DAYS, FINANCE_TONE } from "@/lib/constants";
import type { CardStatus, FinanceToday, FinanceTone } from "@/lib/types";
import Link from "next/link";
import { AskPanel } from "@/components/ask-panel";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { requireModule } from "@/lib/access";
import { Suspense } from "react";
import { FeedStrip } from "@/components/feed-strip";
import { pktToday } from "@/lib/finance/periods";
import { isSunday, paceAgainstTarget, salesSummary, shopsYesterday, todayDates } from "@/lib/finance/today";
import { loadFinanceControls } from "@/lib/live/finance-controls";
import { getFinanceToday } from "@/lib/live/finance-today";
import { FinanceNav } from "./_nav";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const money = (n: number) => (n < 0 ? "-Rs " : "Rs ") + pkr.format(Math.abs(Math.round(n)));
const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const tone = (pct: number | null): FinanceTone => (pct == null ? "" : pct >= 100 ? "good" : pct >= 90 ? "warn" : "bad");

// Finance Today: the opening screen. Yesterday's sales, month to date against last month and against target, cash in
// the shops, cash on delivery with the couriers, and the red and amber control cards. Finance module only.
export default async function FinanceTodayPage() {
  const email = await requireModule("finance");
  const d = todayDates(pktToday());

  const [feed, state] = await Promise.all([getFinanceToday().then((v) => v as FinanceToday | null, () => null), loadFinanceControls()]);
  const { cards, cash, shopCash, targets, controls } = state;
  const sales = feed ? salesSummary(feed.daily, d) : null;
  // Targets are on the retail feed's basis (no gift-card bills); the pace uses that feed's own month to date.
  const retailPace = targets ? paceAgainstTarget(targets.retail_mtd, targets.retail_target, targets.days_elapsed, targets.days_in_month) : null;
  const ecomPace = targets ? paceAgainstTarget(targets.ecom.mtd, targets.ecom.target, targets.days_elapsed, targets.days_in_month) : null;
  const shops = shopCash ? shopsYesterday(shopCash.shops, d.yesterday) : null;
  const flagged = cards.filter((c) => c.status === "red" || c.status === "amber");
  const count = (s: CardStatus) => cards.filter((c) => c.status === s).length;
  const t = cash?.totals;
  // GTech books e-commerce by data-entry date, so a day nobody entered orders (often a Sunday) reads zero.
  const ecomNotBooked = sales != null && sales.yesterday.ecom === 0 && sales.mtd.ecom > 0;
  const sunday = isSunday(d.yesterday);

  return (
    <Shell title="Finance: today" email={email}>
      <FinanceNav active="today" />
      <Suspense fallback={null}>
        <FeedStrip />
      </Suspense>
      <p className="mt-3 text-sm text-muted-foreground">
        Yesterday is <strong className="text-foreground">{dayLabel(d.yesterday)}</strong>.{" "}
        {feed ? `Sales read from GTech at ${feed.generated} PKT, one feed for every sales figure here.` : ""} Sales include GST, net of returns and
        discounts, and include GiftKarte bills.
      </p>

      <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Sales</h2>
      {!sales ? <Alert variant="error" className="mt-2"><AlertDescription className="text-inherit">GTech did not answer, so the sales are not shown.</AlertDescription></Alert> : null}
      <section className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi
          label="Yesterday"
          value={sales ? money(sales.yesterday.total) : "—"}
          sub={sales ? `${pkr.format(sales.yesterday.bills)} bills · shops ${money(sales.yesterday.retail)} · e-com ${ecomNotBooked ? "not booked in GTech yet" : money(sales.yesterday.ecom)}` : ""}
        />
        <Kpi label="Month to date" value={sales ? money(sales.mtd.total) : "—"} sub={sales ? `${d.dayN} days · shops ${money(sales.mtd.retail)} · e-com ${money(sales.mtd.ecom)}` : ""} />
        <Kpi
          label="Against last month, same days"
          value={sales?.vsLastMonthPct != null ? `${sales.vsLastMonthPct}%` : "—"}
          sub={sales ? `${dayLabel(d.lmFrom)} to ${dayLabel(d.lmTo)}: ${money(sales.lastMonth.total)}` : ""}
          tone={tone(sales?.vsLastMonthPct ?? null)}
        />
        <Kpi
          label="Shops against target so far"
          value={retailPace?.pct != null ? `${retailPace.pct}%` : "—"}
          sub={
            targets
              ? `${money(targets.retail_mtd)} of a pro-rata ${money(retailPace?.proRata ?? 0)} (month target ${money(targets.retail_target)}). Targets exclude GiftKarte bills.`
              : "The targets feed could not be read."
          }
          tone={tone(retailPace?.pct ?? null)}
        />
        <Kpi
          label="E-commerce against target so far"
          value={ecomPace?.pct != null ? `${ecomPace.pct}%` : "—"}
          sub={targets ? `${money(targets.ecom.mtd)} of ${money(targets.ecom.target)} · ${pkr.format(targets.ecom.orders_mtd)} orders · heading for ${money(targets.ecom.proj)}` : ""}
          tone={tone(ecomPace?.pct ?? null)}
        />
      </section>

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Cash in the shops</h2>
      {!t ? <Alert variant="error" className="mt-2"><AlertDescription className="text-inherit">The daily sales reports could not be read.</AlertDescription></Alert> : null}
      {t ? (
        <section className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-3">
          <Kpi label="Cash sitting in shops" value={money(t.float_now)} sub={`latest closing float · ${t.stores_reporting} shops reporting`} />
          <Kpi
            label="Banked in 30 days"
            value={`${t.deposit_pct.toFixed(1)}%`}
            sub={`${money(t.banked)} of ${money(t.cash_collected)} collected · ${money(t.unbanked)} not banked · ${t.stores_investigate} shops to investigate`}
            tone={t.deposit_pct < controls.unbanked.red_deposit_pct ? "bad" : t.deposit_pct < controls.unbanked.amber_deposit_pct ? "warn" : "good"}
          />
          <Kpi label="Details" value="Reconciliation" sub="per shop: collected, deposited, sent to head office, float" href="/finance/recon" />
        </section>
      ) : null}

      <h3 className="mt-4 text-sm font-medium">Yesterday by shop</h3>
      {!shops ? (
        <p className="mt-2 text-sm text-red-700">The shop cash feed could not be read.</p>
      ) : shops.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No shop has a till day for {dayLabel(d.yesterday)} yet.</p>
      ) : (
        <Card className="mt-2 py-0">
          <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Shop</TableHead>
                <TableHead className="text-right">Net sales</TableHead>
                <TableHead className="text-right">Cash</TableHead>
                <TableHead className="text-right">Banked</TableHead>
                <TableHead className="text-right">Card</TableHead>
                <TableHead className="text-right">Card settled</TableHead>
                <TableHead>Flags</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shops.map((s) => (
                <TableRow key={s.code}>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(s.net)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(s.cash)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(s.banked)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(s.card)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(s.settled)}</TableCell>
                  <TableCell className={s.flags.length ? "text-amber-700" : "text-emerald-700"}>{s.flags.length ? s.flags.join(", ") : "clean"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="p-3 text-xs text-muted-foreground">
            Till figures from GTech; banked and card settled from the shop&apos;s daily sales report. Banked = deposited + sent to head office + sent to
            the agency.{sunday ? " Yesterday was a Sunday: the banks were closed, so cash not banked is not flagged." : ""} A shop with no sales and no report is taken as closed.
          </p>
          </CardContent>
        </Card>
      )}

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Cash on delivery</h2>
      {feed ? (
        <>
          <section className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-3">
            <Kpi
              label="With the couriers"
              value={money(feed.cod.in_transit_pkr)}
              sub={`${pkr.format(feed.cod.in_transit_orders)} COD orders dispatched in the last ${COD_WINDOW_DAYS} days, not yet remitted`}
              tone="warn"
            />
            <Kpi label="COD booked, 30 days" value={money(feed.cod.last_30d_pkr)} sub={`${pkr.format(feed.cod.last_30d_orders)} orders`} />
            <Kpi
              label="Share of orders on COD"
              value={feed.cod.cod_share_pct != null ? `${feed.cod.cod_share_pct}%` : "—"}
              sub={`${pkr.format(feed.cod.prepaid_orders_30d)} prepaid orders in 30 days`}
            />
          </section>
          {feed.couriers.length ? (
            <Card className="mt-3 py-0">
              <CardContent className="px-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Courier, dispatched in 30 days</TableHead>
                      <TableHead className="text-right">Parcels</TableHead>
                      <TableHead className="text-right">COD value</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {feed.couriers.map((c) => (
                      <TableRow key={c.courier}>
                        <TableCell>{c.courier}</TableCell>
                        <TableCell className="text-right tabular-nums">{pkr.format(c.parcels)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(c.cod_value)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          ) : null}
          <p className="mt-2 text-xs text-muted-foreground"><Info label="How this works">Dispatched side only, from GTech: what the couriers should owe, not what they have confirmed. What PostEx has actually paid is on <Link href="/finance/recon#cod" className="underline">Reconciliation</Link>; the other couriers have no payment feed.</Info></p>
        </>
      ) : (
        <Alert variant="error" className="mt-2"><AlertDescription className="text-inherit">GTech did not answer, so cash on delivery is not shown.</AlertDescription></Alert>
      )}

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Controls</h2>
      <p className="mt-1 text-sm">
        <span className="text-red-700">{count("red")} red</span> · <span className="text-amber-700">{count("amber")} amber</span> ·{" "}
        <span className="text-emerald-700">{count("green")} OK</span> · <span className="text-muted-foreground">{count("grey")} not measured</span> ·{" "}
        <Link href="/finance/controls" className="underline">open the control cards</Link>
      </p>
      {flagged.length ? (
        <ul className="mt-2 grid gap-2 text-sm">
          {flagged.map((c) => (
            <li key={c.key}>
              <Card size="sm">
                <CardContent>
                  <span className={`mr-2 text-xs uppercase tracking-wide ${CARD_TONE[c.status]}`}>{c.status}</span>
                  <Link href={`/finance/controls#card-${c.key}`} className="font-medium underline-offset-4 hover:underline">{c.title}</Link>
                  <span className="block text-muted-foreground">{c.value}</span>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">Nothing red or amber today.</p>
      )}

      <p className="mt-8 text-xs text-muted-foreground">
        Not on this screen yet: payables due this week (supplier due dates are typed on <Link href="/finance/treasury" className="underline">Treasury</Link>,
        not in a feed) and the cross-dashboard numbers tie-out. Profit for the month is on <Link href="/finance/pl" className="underline">Profit and loss</Link>;
        the ledger month and bill sales are on <Link href="/finance/ledger" className="underline">Ledger and bill sales</Link>.
      </p>

      <AskPanel dept="finance" examples={["How did yesterday compare with last month?", "Which shops have cash not banked?", "What is red on the control cards?"]} />
    </Shell>
  );
}

function Kpi({ label, value, sub, tone = "", href }: { label: string; value: string; sub?: string; tone?: FinanceTone; href?: string }) {
  const body = (
    <>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${FINANCE_TONE[tone]}`}>{value}</p>
      {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
    </>
  );
  return href ? (
    <Link href={href} className="block rounded-xl">
      <Card className="h-full hover:ring-foreground/30">
        <CardContent>{body}</CardContent>
      </Card>
    </Link>
  ) : (
    <Card>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
