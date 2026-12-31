import { COCKPIT_FALLBACK_KEYS } from "@/lib/constants";
import { Disclosure } from "@/components/disclosure";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { loadCockpit } from "@/lib/live/ecom-cockpit";
import { fallbackFor } from "@/lib/live/fallback-state";
import { getNewCustomers } from "@/lib/live/new-customers";
import { getStockAdsGuard } from "@/lib/live/stock-ads-guard";
import { ReadMore } from "@/components/read-more";
import type { ScoreRow } from "@/lib/marketing/cockpit-rules";
import type { Tone } from "@/lib/types";
import { Banner, DataTable, Kpi, Panel, int, money, pct, rsC, toneText, x } from "./common";
import { ChannelStates, FigureGuide } from "./overview";
import { PoasTrendChart } from "@/components/charts";

// A card whose live source is not connected. The reason is recorded by the loader that found it missing.
function NotLive({ name, reason }: { name: string; reason: string | null }) {
  return (
    <p className="text-sm text-muted-foreground">
      {name} is not available. {reason ?? "Its live source is not connected yet."}
    </p>
  );
}

function statusTone(s: string | null | undefined) {
  const v = (s || "").toLowerCase();
  if (["on", "ahead", "ok", "scale", "good"].includes(v)) return "text-emerald-700";
  if (["behind", "cut", "over", "bad", "low", "out", "none"].includes(v)) return "text-red-700";
  if (["hold", "watch", "warn"].includes(v)) return "text-amber-700";
  return "";
}
const NEW_STATUS: Record<string, string> = { good: "Under the ceiling", watch: "Watch", over: "Over the ceiling", low_n: "Too few to judge", none: "Spend, no new customer" };
const CALL_TONE: Record<ScoreRow["call"], Tone> = { Scale: "good", Hold: "", Deploy: "info", Test: "info", Trim: "warn", Cut: "bad", "No figures": "dim" };
const MODE_NAME = { PROFIT: "Protect profit", GROWTH: "Grow", STEADY: "Hold steady", UNKNOWN: "No call yet" } as const;

/** `profit`: this person may see margin, profit and break-even (the "performance" screen). */
export async function CockpitView({ profit }: { profit: boolean }) {
  const [d, nc, stock] = await Promise.all([loadCockpit(), getNewCustomers(), getStockAdsGuard()]);
  const { cockpit: c, scoreboard: sb, trend, targets: t, categories: cats } = d;
  const now = c.month;
  // these saved documents are written for one month; the live figures above them always are this month's
  const staleMonths = [...new Set([t?.month, cats?.month].filter((m): m is string => Boolean(m) && m !== now))];
  const reads = c.gaps.length ? " · reads high" : "";

  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground">Where we stand this month and what to do with each platform&apos;s budget. Profit and spend are the 30 full days {c.window.from} to {c.window.to}.</p>
      {d.missing.map((m) => <Banner key={m}>{m}</Banner>)}
      {c.gaps.length ? (
        <Banner>
          <b>Spend is missing for {c.gaps.join(", ")}.</b> It is left out, not counted as zero, so figures per rupee of ads read high. The sources are listed at the bottom.
        </Banner>
      ) : null}

      <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          label="Sales · month to yesterday"
          value={rsC(c.pace.booked)}
          sub={c.pace.target ? `of ${rsC(c.pace.target)} · ${pct(c.pace.pacePct, 0)} of pace` : "no target for this month"}
          tone={c.pace.pacePct == null ? "" : c.pace.pacePct >= 100 ? "good" : c.pace.pacePct >= 90 ? "warn" : "bad"}
        />
        <Kpi label="At this rate by month end" value={rsC(c.pace.projected)} sub={`${c.pace.daysLeft} days left, today included`} />
        <Kpi label="Needed per day" value={rsC(c.pace.neededPerDay)} sub={`so far ${rsC(c.pace.perDay)} a day`} />
        <Kpi
          label="Sales per Rs 1 of ads · 30 days"
          value={x(c.spend.mer)}
          sub={`${c.spend.merTarget ? `target ${x(c.spend.merTarget)}` : "no target"} · spent ${rsC(c.spend.last30)}${reads}`}
          tone={c.spend.mer == null || !c.spend.merTarget ? "" : c.spend.mer < c.spend.merTarget ? "warn" : c.gaps.length ? "" : "good"}
        />
      </section>

      {profit ? (
        <Card className="mt-4">
          <CardContent>
            <h3 className="flex flex-wrap items-center gap-2 text-sm font-medium">
              Profit after ads · 30 days <Badge variant={c.mode === "PROFIT" ? "destructive" : "secondary"}>{MODE_NAME[c.mode]}</Badge>
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">{c.modeWhy}</p>
            <section className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Kpi label="Profit after ads" value={rsC(c.profit.afterAds)} sub={`product sales ${rsC(c.profit.productSales)}${reads}`} tone={c.profit.afterAds == null ? "" : c.profit.afterAds < 0 ? "bad" : c.gaps.length ? "" : "good"} />
              <Kpi
                label="Profit per Rs 1 of ads"
                value={x(c.profit.deliveredPoas)}
                sub={`target ${x(c.profit.targetPoas)} · break-even 1.00×${reads}`}
                tone={c.profit.deliveredPoas == null || c.profit.targetPoas == null ? "" : c.profit.deliveredPoas < c.profit.targetPoas ? "bad" : c.gaps.length ? "" : "good"}
              />
              <Kpi label="Delivered ROAS" value={x(c.profit.deliveredRoas)} sub={`break-even ${x(c.profit.breakEvenRoas)}${reads}`} />
              <Kpi label="Margin" value={pct(c.profit.marginPct)} sub={`${d.marginWindow ?? "not read"} · ${d.noCostUnits == null ? "units with no cost not counted" : `${d.noCostUnits.toLocaleString("en-PK")} units with no cost`} · ${c.profit.deliveredShare == null ? "delivered share not read" : `${pct(c.profit.deliveredShare * 100, 0)} of orders delivered`}`} />
            </section>
            <p className="mt-3 text-xs text-muted-foreground">Courier charges, COD fees and overheads are not taken off, so the true profit is lower.{d.returnsWindow ? ` Delivered share is from orders sent ${d.returnsWindow}.` : ""}</p>
          </CardContent>
        </Card>
      ) : null}

      <Panel title="Budget by results · plan against actual" sub={sb.planPerDay == null ? "There is no plan for this month to compare with." : `Plan ${money(sb.planPerDay)} a day${sb.monthPlan ? ` · ${rsC(sb.monthPlan)} for the month` : ""}`}>
        <DataTable
          cols={[
            { label: "Platform" },
            { label: "Call" },
            { label: "Delivered ROAS, 30 days", right: true },
            { label: "Plan a day", right: true },
            { label: "Spent a day, last 7", right: true },
            { label: "Of plan", right: true },
            { label: "Spent this month", right: true },
            { label: "Next week a day", right: true },
          ]}
          rows={[
            ...sb.rows.map((r) => [
              r.label,
              <span key="c" className={toneText(CALL_TONE[r.call])}>{r.call}</span>,
              x(r.roas30),
              money(r.planPerDay),
              money(r.spendPerDay7),
              pct(r.spentPct, 0),
              rsC(r.spendMtd),
              r.nextPerDay == null ? "—" : `${money(r.nextPerDay)}${r.changePct ? ` (${r.changePct > 0 ? "+" : ""}${Math.round(r.changePct)}%)` : ""}`,
            ]),
            [<b key="t">Total{sb.gaps.length ? ` without ${sb.gaps.join(", ")}` : ""}</b>, "", "", money(sb.planPerDay), money(sb.spendPerDay7), sb.gaps.length || !sb.planPerDay || sb.spendPerDay7 == null ? "—" : pct((100 * sb.spendPerDay7) / sb.planPerDay, 0), rsC(sb.spendMtd), ""],
          ]}
        />
        <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
          {sb.rows.map((r) => <li key={r.key}><b>{r.label}:</b> {r.reason}</li>)}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">
          Bars on delivered ROAS: floor {x(sb.bars.floor)}, gate {x(sb.bars.gate)}, scale {x(sb.bars.scale)}. ROAS is each platform&apos;s own claim less the share couriers bring back. A whole channel is judged: new campaigns and Google brand search are not taken out.
        </p>
      </Panel>

      {profit ? (
        <Panel title="Profit per Rs 1 of ads · last 14 days" sub={`delivered, 7-day rolling${trend.channels.length ? ` · ${trend.channels.join(" + ")}` : ""}${trend.left_out.length ? ` · without ${trend.left_out.join(", ")}, so it reads high` : ""}`}>
          {trend.series.some((r) => r.delivered_poas != null) ? (
            <>
              {trend.belowTarget ? <p className="mb-3 text-sm text-red-700">Below target: {x(trend.latest7)} against {x(trend.target)}.</p> : null}
              {trend.decaying ? <p className="mb-3 text-sm text-amber-700">Falling: {x(trend.latest7)} over the last 7 days, {x(trend.prior7)} over the 7 before.</p> : null}
              <PoasTrendChart series={trend.series} floor={trend.target} breakeven={trend.breakEven} />
              <Disclosure summary="Daily numbers" className="mt-3" triggerClassName="py-1 text-xs font-normal text-muted-foreground" contentClassName="flow-root pb-px">
                <DataTable
                  cols={[{ label: "Day" }, { label: "Ad spend", right: true }, { label: "Product sales", right: true }, { label: "Profit per Rs 1", right: true }, { label: "7-day rolling", right: true }]}
                  rows={trend.series.slice().reverse().map((r) => [r.date, money(r.spend), money(r.products), x(r.delivered_poas), x(r.delivered_poas_7d)])}
                />
              </Disclosure>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Not available: it needs every day of one ad channel, Shopify sales, the margin and the courier return rate.</p>
          )}
        </Panel>
      ) : null}

      {staleMonths.length ? <Banner>The saved focus and category lists below are for {staleMonths.join(", ")}, not {now}.</Banner> : null}

      {nc ? (
        <Panel title="New customers · month to yesterday" sub={`${nc.month} · ${nc.days_elapsed} of ${nc.days_in_month} days · Shopify orders live`}>
          {nc.reason ? <ReadMore text={nc.reason} lines={2} className="mb-3 text-xs text-amber-700" /> : null}
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi label="New customers" value={int(nc.totals.new)} sub={`${pct(nc.totals.new_pct)} of ${int(nc.totals.orders)} orders`} />
            <Kpi
              label="New per day"
              value={int(nc.totals.new_per_day)}
              sub={`last 7 days ${int(nc.totals.new_per_day_7d)} a day${nc.totals.needed_per_day == null ? "" : ` · needed ${int(nc.totals.needed_per_day)} a day`}`}
            />
            <Kpi
              label="Target"
              value={nc.totals.pct_of_target == null ? "—" : pct(nc.totals.pct_of_target, 0)}
              sub={nc.totals.target == null ? "no target loaded yet" : `${int(nc.totals.new)} of ${int(nc.totals.target)}${nc.totals.target_status ? ` · ${nc.totals.target_status}` : ""}`}
              tone={nc.totals.pct_of_target == null ? "" : nc.totals.pct_of_target >= 100 ? "good" : "warn"}
            />
            <Kpi
              label="Cost per new customer"
              value={money(nc.totals.cost_per_new)}
              sub={`${
                nc.totals.cost_per_new == null
                  ? `needs ${nc.totals.ad_spend_missing.join(", ")} spend`
                  : `ad spend ${rsC(nc.totals.ad_spend)}`
              } · per delivered ${money(nc.totals.cost_per_delivered_new)}`}
            />
          </section>
          {profit ? (
            <p className="mt-3 text-sm">
              <b>Ceiling: {money(nc.ceiling.breakeven_cost_per_delivered_new)}</b> per delivered new customer
              {nc.ceiling.breakeven_cost_per_delivered_new == null ? " (the margin could not be read)" : ` · watch up to ${money(nc.ceiling.watch_up_to)}`}. <span className="text-muted-foreground">{nc.ceiling.basis}</span>
            </p>
          ) : null}
          {nc.totals.projection && nc.totals.projection.low != null && nc.totals.projection.high != null ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Month projection: {int(nc.totals.projection.low)} to {int(nc.totals.projection.high)} new
              {nc.totals.projection.at_month_pace == null ? "" : `, at month pace ${int(nc.totals.projection.at_month_pace)}`}.
            </p>
          ) : null}
          {nc.caveat ? <ReadMore text={nc.caveat} lines={2} className="mt-2 text-xs text-muted-foreground" /> : null}
          {nc.flags?.length ? (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              {nc.flags.map((f, i) => (
                <li key={i}>
                  <ReadMore text={f} lines={2} />
                </li>
              ))}
            </ul>
          ) : null}
          <div className="mt-4">
            <DataTable
              cols={[
                { label: "Channel" },
                { label: "Orders", right: true },
                { label: "New", right: true },
                { label: "New %", right: true },
                { label: "Spend", right: true },
                { label: "Cost per new", right: true },
                { label: "Cost per delivered new", right: true },
                { label: "Status" },
              ]}
              rows={nc.by_channel.map((r) => [
                r.label,
                int(r.orders),
                int(r.new),
                pct(r.new_pct),
                rsC(r.spend),
                money(r.cost_per_new),
                money(r.cost_per_delivered_new),
                <span key="s" className={statusTone(r.status)}>{NEW_STATUS[r.status ?? ""] ?? "—"}</span>,
              ])}
              empty="No orders this month yet."
            />
          </div>
          <div className="mt-4">
            <p className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Top campaigns by spend</p>
            <DataTable
              cols={[
                { label: "Campaign" },
                { label: "Account" },
                { label: "Status" },
                { label: "Spend", right: true },
                { label: "New", right: true },
                { label: "Cost per new", right: true },
                { label: "Read" },
              ]}
              rows={nc.by_campaign
                .slice()
                .sort((a, b) => (b.spend ?? 0) - (a.spend ?? 0))
                .slice(0, 10)
                .map((r) => [
                  r.name,
                  r.account,
                  r.effective_status,
                  rsC(r.spend),
                  int(r.new),
                  money(r.cost_per_new),
                  <span key="r" className={statusTone(r.status)}>{NEW_STATUS[r.status ?? ""] ?? "—"}</span>,
                ])}
              empty="No Meta campaign spend in this window. Meta spend needs META_ACCESS_TOKEN."
            />
          </div>
        </Panel>
      ) : (
        <Panel title="New customers · month to yesterday" sub="live from Shopify orders and Meta spend">
          <p className="text-sm text-muted-foreground">
            No new-customer data: the live Shopify build failed or SHOPIFY_API_KEY is not set. It shows again once the live build works.
          </p>
        </Panel>
      )}

      <section className="mt-4 grid gap-3 lg:grid-cols-2">
        <Panel title="Focus categories" sub="where to point budget and creative">
          {t ? (
            <ul className="space-y-1 text-sm">
              {(t.focus_categories ?? []).map((f) => (
                <li key={f}>{f}</li>
              ))}
              {(t.restock_risk_categories ?? []).length ? (
                <li className="pt-2 text-amber-700">Restock risk: {t.restock_risk_categories.join(", ")}</li>
              ) : null}
            </ul>
          ) : (
            <NotLive name="Focus categories" reason={fallbackFor(COCKPIT_FALLBACK_KEYS.targets)} />
          )}
        </Panel>

        <Panel title="Stock before ads" sub="before you scale">
          {stock ? (
            <div>
              <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">{stock.weak_landings?.window ?? "last 7 days"}</p>
              <ul className="space-y-2 text-sm">
                <li>
                  Publish gap:{" "}
                  {stock.publish_gap
                    ? `${int(stock.publish_gap.with_stock)} products in stock but not live, est. ${rsC(stock.publish_gap.est_value_rs)}.`
                    : "not live right now."}
                </li>
                <li>
                  Oversell risk:{" "}
                  {stock.oversell
                    ? `${int(stock.oversell.count)} products live online with no network stock.`
                    : "not live right now."}
                </li>
                <li>
                  Weak landings:{" "}
                  {stock.weak_landings
                    ? `${rsC(stock.weak_landings.spend_7d)} of ads sent to search or cart pages, last 7 days.`
                    : "not live right now."}
                </li>
              </ul>
              {stock.reason ? <ReadMore text={stock.reason} lines={2} className="mt-2 text-xs text-amber-700" /> : null}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Stock before ads: none of its checks could be read right now. It shows again once the live checks work.
            </p>
          )}
        </Panel>
      </section>

      {cats ? (
        <Panel title="Categories · target vs month to date" sub={`${cats.month} · ${cats.note}`}>
          <DataTable
            cols={[
              { label: "Category" },
              { label: "Share", right: true },
              { label: "Target", right: true },
              { label: "Month to date", right: true },
              { label: "Pace", right: true },
              { label: "Needed per day", right: true },
              { label: "Status" },
              { label: "Stock" },
            ]}
            rows={cats.categories.map((r) => [
              r.category + (r.push ? " · push" : ""),
              pct(r.share_pct),
              money(r.target),
              money(r.mtd),
              pct(r.pace_pct),
              money(r.required_per_day),
              <span key="s" className={statusTone(r.status)}>{r.status}</span>,
              r.stock_flag + (r.cover_days != null ? ` · ${int(r.cover_days)} days cover` : ""),
            ])}
          />
          <p className="mt-3 text-xs text-muted-foreground">
            Totals: target {money(cats.totals.target)} · month to date {money(cats.totals.mtd)} · pace {pct(cats.totals.pace_pct)}
          </p>
        </Panel>
      ) : (
        <Panel title="Categories · target vs month to date">
          <NotLive name="Category targets" reason={fallbackFor(COCKPIT_FALLBACK_KEYS.categories)} />
        </Panel>
      )}
      <ChannelStates states={d.states} />
      <FigureGuide profit={profit} />
    </>
  );
}
