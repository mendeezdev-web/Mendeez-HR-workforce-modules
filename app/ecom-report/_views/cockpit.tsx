import { COCKPIT_FALLBACK_KEYS, MOVE_LABEL } from "@/lib/constants";
import type { CockpitMove } from "@/lib/types";
import { Disclosure } from "@/components/disclosure";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { metaConfigured } from "@/lib/api/meta";
import { loadCockpit } from "@/lib/live/ecom-cockpit";
import { fallbackFor } from "@/lib/live/fallback-state";
import { getNewCustomers } from "@/lib/live/new-customers";
import { getStockAdsGuard } from "@/lib/live/stock-ads-guard";
import { ReadMore } from "@/components/read-more";
import { Banner, DataTable, Kpi, Panel, int, money, pct, rsC, x } from "./common";
import { PoasTrendChart } from "./poas-trend-chart";

// A card whose live source is not connected. The reason is recorded by the loader that found it missing.
function NotLive({ name, reason }: { name: string; reason: string | null }) {
  return (
    <p className="text-sm text-muted-foreground">
      {name} is not available. {reason ?? "Its live source is not connected yet."}
    </p>
  );
}

function moveText(m: CockpitMove) {
  return typeof m === "string" ? { text: m, label: "" } : { text: m.text, label: MOVE_LABEL[m.src] || "" };
}

function statusTone(s: string | null | undefined) {
  const v = (s || "").toLowerCase();
  if (["on", "ahead", "ok", "scale", "good"].includes(v)) return "text-emerald-700";
  if (["behind", "cut", "over", "bad", "low", "out"].includes(v)) return "text-red-700";
  if (["hold", "watch", "warn"].includes(v)) return "text-amber-700";
  return "";
}

// Current month in PKT, as YYYY-MM.
function pktMonth() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 7);
}

export async function CockpitView() {
  const d = await loadCockpit();
  const c = d.cockpit;
  const t = d.targets;
  const sb = d.scoreboard;
  const [nc, stock] = await Promise.all([getNewCustomers(), getStockAdsGuard()]);
  const trend = d.trend;
  const cats = d.categories;
  const metaOff = !metaConfigured();

  // These files are built for one month. Once the month rolls over they still describe the old month, so say so.
  const now = pktMonth();
  const staleMonths = [...new Set([c?.month, t?.month, nc?.month, sb?.month, cats?.month].filter((m): m is string => Boolean(m) && m !== now))];
  const builtAt = c?.refreshed_at ?? t?.refreshed_at ?? nc?.generated ?? null;
  const trendSeries = trend?.series ?? [];

  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground">
        Where we stand this month, how much to give each platform, and the profit-safe moves. Figures are read live
        {builtAt ? `, last saved ${builtAt}` : ""}. A card that cannot be read says why.
      </p>

      {metaOff ? (
        <Banner>
          Live Meta is off: META_ACCESS_TOKEN is not set in this app. Meta spend and cost per new customer show as not available until it is set.
        </Banner>
      ) : null}

      {staleMonths.length ? (
        <Banner>
          These figures are for {staleMonths.join(", ")}, but this month is {now}. They do not cover {now} yet, so read them as the last build, not today.
        </Banner>
      ) : null}

      {!c ? (
        <div className="mt-4">
          <NotLive name="Performance cockpit" reason={fallbackFor(COCKPIT_FALLBACK_KEYS.cockpit)} />
        </div>
      ) : (
        <>
          <section className="mt-4">
            <Card>
              <CardContent>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Mode · {c.month}</p>
                <p className="mt-1 text-lg font-semibold">{c.mode}</p>
                <ReadMore text={c.mode_why ?? ""} lines={2} className="mt-1 text-sm text-muted-foreground" />
              </CardContent>
            </Card>
          </section>

          <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              label="Booked sales · month to date"
              value={rsC(c.pace.booked_mtd)}
              sub={`of ${rsC(c.pace.sales_target_booked)} target · pace ${pct(c.pace.pace_pct, 0)}`}
              tone={c.pace.pace_pct >= 100 ? "good" : c.pace.pace_pct >= 90 ? "warn" : "bad"}
            />
            <Kpi label="Projected month end" value={rsC(c.pace.projected_eom)} sub={`gap to target ${rsC(c.pace.gap_to_target)}`} />
            <Kpi label="Needed per day" value={rsC(c.pace.required_per_day)} sub={`run rate ${rsC(c.pace.run_rate_per_day)} a day · ${c.pace.days_left} days left`} />
            <Kpi label="Delivered sales if target hit" value={rsC(c.pace.delivered_sales_if_hit)} sub={`after ${pct(100 - c.pace.delivered_factor * 100, 0)} courier RTO`} />
          </section>

          <section className="mt-4">
            <Card className="border-amber-300">
              <CardContent>
                <h3 className="text-sm font-medium">Profit guardrail</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Delivered profit after the {Math.round((1 - c.pace.delivered_factor) * 100)}% courier RTO
                </p>
                <section className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  <Kpi
                    label="Profit per Rs 1 of ads · delivered"
                    value={x(c.profit.delivered_poas)}
                    sub={`target ≥ ${x(c.profit.target_delivered_poas)} · floor ${x(c.profit.breakeven_roas)}`}
                    tone={c.profit.delivered_poas >= c.profit.target_delivered_poas ? "good" : "bad"}
                  />
                  <Kpi
                    label="Booked revenue per Rs 1 of ads"
                    value={x(c.spend.booked_mer_actual)}
                    sub={`target ${x(c.spend.booked_mer_target, 1)}`}
                    tone={c.spend.booked_mer_actual >= c.spend.booked_mer_target ? "good" : "warn"}
                  />
                  <Kpi label="Spend · 30 day rate" value={rsC(c.spend.spend_30d_rate)} sub={`of ${rsC(c.spend.spend_target)} target · ${pct(c.spend.spend_pace_pct, 0)} pace`} />
                </section>
                {c.note ? <ReadMore text={c.note} lines={2} className="mt-3 text-xs text-muted-foreground" /> : null}
              </CardContent>
            </Card>
          </section>

          <Panel title="Today's moves" sub="profit-safe, ranked · each names its source">
            {(c.moves ?? []).length ? (
              <ul className="space-y-2 text-sm">
                {(c.moves ?? []).map((m, i) => {
                  const { text, label } = moveText(m);
                  return (
                    <li key={i} className="flex gap-2">
                      <span aria-hidden>→</span>
                      <div className="flex min-w-0 flex-1 items-start">
                        {label ? <Badge className="mr-2 bg-sky-100 text-sky-800">{label}</Badge> : null}
                        <ReadMore text={text ?? ""} lines={2} className="min-w-0 flex-1" />
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No moves for today in the last build.</p>
            )}
          </Panel>
        </>
      )}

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
                  ? "blended needs live Google, Snapchat and TikTok spend"
                  : `ad spend ${rsC(nc.totals.ad_spend)}`
              } · ${nc.ceiling.watch_up_to == null ? "watch-up-to needs the margin feed" : `watch up to ${money(nc.ceiling.watch_up_to)}`}`}
            />
          </section>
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
                <span key="s" className={statusTone(r.status)}>{r.status}</span>,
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
                  <span key="r" className={statusTone(r.status)}>{r.status}</span>,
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

      {sb ? (
        <Panel title="Budget by results · plan vs actual by platform" sub={sb.headline}>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              label="Deployed vs plan · this week"
              value={pct(sb.deployment.deployed_pct, 0)}
              sub={`${rsC(sb.deployment.actual_7d_per_day)} a day actual · plan ${rsC(sb.deployment.plan_per_day_this_week)} a day`}
              tone={sb.deployment.deployed_pct >= 95 ? "good" : sb.deployment.deployed_pct >= 80 ? "warn" : "bad"}
            />
            <Kpi label="Gap per day" value={rsC(sb.deployment.gap_per_day)} sub={`plan to date ${rsC(sb.deployment.plan_to_date)}`} />
            <Kpi label="Month plan" value={rsC(sb.plan.month_total)} sub={`spent ${rsC(sb.deployment.actual_mtd)} so far`} />
            <Kpi label="Break-even ROAS" value={x(sb.margin.breakeven_roas)} sub={`ROAS gate ${x(sb.thresholds.roas_gate)} · scale ${x(sb.thresholds.roas_scale)}`} />
          </section>
          <div className="mt-4">
            <DataTable
              cols={[
                { label: "Platform" },
                { label: "Call" },
                { label: "ROAS 30d (returns-adjusted)", right: true },
                { label: "Plan per day, this week", right: true },
                { label: "Spend per day, last 7", right: true },
                { label: "Deployed", right: true },
                { label: "Spend month to date", right: true },
                { label: "Next move", right: true },
              ]}
              rows={sb.platforms.map((p) => [
                p.label,
                <span key="c" className={statusTone(p.status_label)}>{p.status_label}</span>,
                x(p.returns_adjusted_roas_30d),
                money(p.plan_per_day_this_week),
                money(p.spend_7d_per_day),
                pct(p.deployed_pct, 0),
                rsC(p.spend_mtd),
                p.suggested_delta_pct == null ? "—" : `${p.suggested_delta_pct > 0 ? "+" : ""}${p.suggested_delta_pct}%`,
              ])}
            />
          </div>
          {sb.platforms.length ? (
            <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
              {sb.platforms.map((p) => (
                <li key={p.key} className="flex min-w-0 gap-1">
                  <b className="shrink-0">{p.label}:</b>
                  <ReadMore text={p.reason_short ?? ""} lines={2} className="min-w-0 flex-1" />
                </li>
              ))}
            </ul>
          ) : null}
          {sb.notes?.length ? (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              {sb.notes.map((n, i) => (
                <li key={i}>
                  <ReadMore text={n} lines={2} />
                </li>
              ))}
            </ul>
          ) : null}
        </Panel>
      ) : (
        <Panel title="Budget by results · plan vs actual by platform">
          <NotLive name="Channel scoreboard" reason={fallbackFor(COCKPIT_FALLBACK_KEYS.scoreboard)} />
        </Panel>
      )}

      {trend && trend.available !== false && trendSeries.length ? (
        <Panel title="Profit per Rs 1 of ads · last 14 days" sub="delivered, after courier RTO · 7-day rolling">
          {trend.flags.below_target ? (
            <p className="mb-3 text-sm text-red-700">
              Below target: delivered profit per Rs 1 is {x(trend.latest?.delivered_poas_7d ?? trend.latest?.delivered_poas ?? null)} against a {x(trend.target_floor_poas)} target.
            </p>
          ) : null}
          {trend.flags.decaying ? (
            <p className="mb-3 text-sm text-amber-700">Decaying: the 7-day figure is more than 15% below the week before.</p>
          ) : null}
          <PoasTrendChart series={trendSeries} floor={trend.target_floor_poas} breakeven={trend.breakeven_roas} />
          <ReadMore text={trend.note ?? ""} lines={2} className="mt-2 text-xs text-muted-foreground" />
          <Disclosure summary="Daily numbers" className="mt-3" triggerClassName="py-1 text-xs font-normal text-muted-foreground" contentClassName="flow-root pb-px">
            <DataTable
              cols={[
                { label: "Day" },
                { label: "Ad spend", right: true },
                { label: "Shopify net", right: true },
                { label: "Delivered per Rs 1", right: true },
                { label: "7-day rolling", right: true },
              ]}
              rows={trendSeries
                .slice()
                .reverse()
                .map((r) => [r.date, money(r.spend), money(r.shop_net), x(r.delivered_poas), x(r.delivered_poas_7d)])}
            />
          </Disclosure>
        </Panel>
      ) : (
        <Panel title="Profit per Rs 1 of ads · last 14 days">
          <NotLive name="Profit per Rs 1 trend" reason={fallbackFor(COCKPIT_FALLBACK_KEYS.trend)} />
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
          {c?.channel_headroom?.length ? (
            <div className="mt-4">
              <p className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Headroom by bucket</p>
              <DataTable
                cols={[{ label: "Bucket" }, { label: "Spend", right: true }, { label: "ROAS", right: true }, { label: "Target", right: true }, { label: "Headroom", right: true }]}
                rows={c.channel_headroom.map((h) => [h.bucket, rsC(h.spend_pkr), x(h.roas), x(h.target_roas, 1), pct(h.headroom_pct)])}
              />
            </div>
          ) : null}
        </Panel>

        <Panel title="Guards" sub="before you scale">
          {c ? (
            <ul className="space-y-2 text-sm">
              <li>
                Creative: {int(c.guards.creative.live_winners)} winners live of {int(c.guards.creative.live_total)}, {int(c.guards.creative.fatiguing)} fatiguing.
                {c.guards.creative.pipeline_stale ? (
                  <span className="text-amber-700"> Pipeline is stale (last updated {c.guards.creative.pipeline_last_updated}).</span>
                ) : null}
              </li>
              {c.guards.live_sale ? (
                <li>
                  Sale: {c.guards.live_sale.label}, ends {c.guards.live_sale.end} ({c.guards.live_sale.days_left} days left).
                </li>
              ) : null}
              {c.guards.next_moment ? (
                <li>
                  Next moment: {c.guards.next_moment.label} on {c.guards.next_moment.date} ({c.guards.next_moment.in_days} days).
                </li>
              ) : null}
              <li className="text-xs text-muted-foreground">
                ROAS gate {x(t?.roas_targets.gate, 1)}, scale {x(t?.roas_targets.scale, 1)}, floor {x(t?.roas_targets.floor, 1)}.
              </li>
            </ul>
          ) : (
            <NotLive name="Guards" reason={fallbackFor(COCKPIT_FALLBACK_KEYS.cockpit)} />
          )}
          {stock ? (
            <div className="mt-4 border-t pt-3">
              <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">Stock before ads · {stock.weak_landings?.window ?? "last 7 days"}</p>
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
            <p className="mt-4 border-t pt-3 text-sm text-muted-foreground">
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
    </>
  );
}
