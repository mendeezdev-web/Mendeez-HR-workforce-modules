// All ad channels on one date range, next to what Shopify took. A port of the old report's Overview
// (finance-dashboard/ecom-report/index.html, renderChannels). The sums are in lib/marketing/channel-math.ts and the
// day rows in lib/live/channel-daily.ts. No cost or margin here, so everyone with the e-com report may see it.
import Link from "next/link";
import { Disclosure } from "@/components/disclosure";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LinkTabs } from "@/components/link-tabs";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { getChannelDailyPair, pktDate, type ChannelState } from "@/lib/live/channel-daily";
import { FIGURES } from "@/lib/marketing/ad-figures";
import { changePct, COMPARE_MODES, compareRange, daysOf, LAST_CLICK_GROUPS, MAX_RANGE_DAYS, overview, RANGE_PRESETS, rangeDays, readRange, type CompareMode, type DayRange } from "@/lib/marketing/channel-math";
import type { ReactNode } from "react";
import { Banner, DataTable, int, Kpi, money, Panel, pct, rsC, x } from "./common";

export type OverviewQuery = { r?: string; from?: string; to?: string; c?: string };

const nice = (day: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
const span = (r: DayRange) => (r.from === r.to ? nice(r.from) : `${nice(r.from)} to ${nice(r.to)}`);

/** The change against the comparison. `good`: is a rise good, bad, or neither. */
function Change({ now, before, good }: { now: number | null | undefined; before: number | null | undefined; good: boolean | null }) {
  const d = changePct(now, before);
  if (d == null) return null;
  const flat = Math.abs(d) < 0.5;
  const tone = flat || good == null ? "text-muted-foreground" : d > 0 === good ? "text-emerald-700" : "text-red-700";
  return <span className={`text-xs whitespace-nowrap ${tone}`}>{flat ? "no change" : `${d > 0 ? "▲" : "▼"} ${Math.abs(d) >= 100 ? Math.round(Math.abs(d)) : Math.abs(d).toFixed(1)}%`}</span>;
}

const cell = (value: string, change: ReactNode) => (
  <>
    {value}
    {change ? <div>{change}</div> : null}
  </>
);

const STATE: Record<ChannelState["state"], { text: string; variant: "secondary" | "outline" | "destructive" }> = {
  live: { text: "Live", variant: "secondary" },
  sheet: { text: "Daily sheet", variant: "secondary" },
  failed: { text: "Not read", variant: "destructive" },
  off: { text: "Not connected", variant: "outline" },
};

/** Each source with its state and as-of date. */
export function ChannelStates({ states }: { states: ChannelState[] }) {
  return (
    <Panel title="Where the figures come from" sub="A channel that is not connected is left out of the totals. It is not counted as zero.">
      <ul className="grid gap-2 text-sm">
        {states.map((s) => (
          <li key={s.key} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="w-20 font-medium">{s.label}</span>
            <Badge variant={STATE[s.state].variant}>{STATE[s.state].text}</Badge>
            <span className="text-muted-foreground">{s.asOf ? `as of ${nice(s.asOf)}` : "no figures"}</span>
            {s.note ? <span className="min-w-0 text-muted-foreground">{s.note}</span> : null}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** What every figure means, from the file the sums use. */
export function FigureGuide({ profit }: { profit: boolean }) {
  const hidden = profit ? [] : ["margin", "break_even_roas", "delivered_poas", "target_poas", "profit_after_ads", "ceiling"];
  return (
    <Disclosure summary="What each figure means" className="mt-4" triggerClassName="py-2 text-sm font-medium" contentClassName="flow-root pb-3">
      <dl className="grid gap-2 text-sm">
        {FIGURES.filter((f) => !hidden.includes(f.key)).map((f) => (
          <div key={f.key}>
            <dt className="font-medium">{f.label}</dt>
            <dd className="text-muted-foreground">{f.meaning}</dd>
          </div>
        ))}
      </dl>
    </Disclosure>
  );
}

export async function OverviewView({ q, base, profit }: { q: OverviewQuery; base: string; profit: boolean }) {
  const today = pktDate();
  const range = readRange(q.r, today, q.from, q.to);
  const mode: CompareMode = COMPARE_MODES.some((m) => m.id === q.c) ? (q.c as CompareMode) : "prev";
  const { book, states } = await getChannelDailyPair(range, compareRange(range, mode));
  const o = overview(book, range, mode);
  const c = o.compare;

  const [path, fixed] = base.split("?");
  const href = (over: Record<string, string>) => {
    const p = new URLSearchParams(fixed);
    for (const [k, v] of Object.entries({ r: range.preset, c: mode, ...(range.preset === "custom" ? { from: range.from, to: range.to } : {}), ...over })) if (v) p.set(k, v);
    return `${path}?${p}`;
  };
  const off = states.filter((s) => s.key !== "shopify" && s.state === "off");
  const gaps = o.rows.filter((r) => !r.full);
  const have = o.rows.filter((r) => !r.none);
  const only = o.like.all || !o.like.labels.length ? "" : ` on ${o.like.labels.join(" + ")} only`;
  const shopChange = (now: number, before: number | undefined, good: boolean | null) => (o.shop.full && o.shopBefore?.full ? <Change now={now} before={before} good={good} /> : null);

  return (
    <>
      <LinkTabs label="Dates" items={RANGE_PRESETS.map((p) => ({ href: href(p.id === "custom" ? { r: "custom", from: range.from, to: range.to } : { r: p.id }), label: p.label, current: p.id === range.preset }))} />
      <form action={path} className="mt-3 flex flex-wrap items-end gap-3">
        {[...new URLSearchParams(fixed)].map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <input type="hidden" name="r" value={range.preset} />
        {range.preset === "custom" ? (
          <>
            <div className="grid gap-1">
              <Label htmlFor="ov-from" className="text-xs text-muted-foreground">From</Label>
              <Input key={range.from} id="ov-from" type="date" name="from" defaultValue={range.from} max={today} className="w-40" />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="ov-to" className="text-xs text-muted-foreground">To</Label>
              <Input key={range.to} id="ov-to" type="date" name="to" defaultValue={range.to} max={today} className="w-40" />
            </div>
          </>
        ) : null}
        <div className="grid gap-1">
          <Label htmlFor="ov-compare" className="text-xs text-muted-foreground">Compare with</Label>
          <NativeSelect key={mode} id="ov-compare" name="c" defaultValue={mode}>
            {COMPARE_MODES.map((m) => <NativeSelectOption key={m.id} value={m.id}>{m.label}</NativeSelectOption>)}
          </NativeSelect>
        </div>
        <Button type="submit" variant="outline">Show</Button>
      </form>
      <p className="mt-3 text-sm">
        <b>{span(range)}</b> · {rangeDays(range)} day{rangeDays(range) === 1 ? "" : "s"}
        {range.to === today ? " · today is a part day" : ""}
        {c ? <span className="text-muted-foreground"> · compared with {span(c)}</span> : null}
        {range.preset === "custom" ? <span className="text-muted-foreground"> · up to {MAX_RANGE_DAYS} days at a time</span> : null}
      </p>

      {off.length ? (
        <Banner>
          <b>Not connected yet: {off.map((s) => s.label).join(", ")}.</b> Their spend is unknown and is not in any total below.
        </Banner>
      ) : null}
      {gaps.length ? (
        <Banner>
          Ad spend is incomplete for these dates, so total spend is too low and blended ROAS too high. {gaps.map((r) => `${r.label}: ${r.none ? "no days" : `${r.known} of ${r.days} days`}.`).join(" ")}
        </Banner>
      ) : null}

      <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Kpi label="Shopify revenue" value={o.shop.full ? rsC(o.shop.revenue) : "—"} sub={<>before returns {shopChange(o.shop.revenue, o.shopBefore?.revenue, true)}</>} />
        <Kpi label="Orders" value={o.shop.full ? int(o.shop.orders) : "—"} sub={<>average {o.shop.full ? money(o.shop.aov) : "—"} {shopChange(o.shop.orders, o.shopBefore?.orders, true)}</>} />
        <Kpi label={`Ad spend · ${have.map((r) => r.label).join(" + ") || "no channel"}`} value={have.length ? rsC(o.total.spend) : "—"} sub={<>{o.complete ? "" : "incomplete "}{o.like.labels.length ? <Change now={o.like.now.spend} before={o.like.before.spend} good={null} /> : null}{o.like.labels.length ? only : ""}</>} tone={o.complete ? "" : "warn"} />
        <Kpi label="Blended ROAS" value={x(o.blendedRoas)} sub={<>Shopify revenue ÷ ad spend{o.complete ? "" : " · reads high"} <Change now={o.blendedChange?.now} before={o.blendedChange?.before} good />{o.blendedChange ? only : ""}</>} tone={o.complete ? "" : "warn"} />
        <Kpi label="Not from an ad click" value={pct(o.notFromAdsPct, 0)} sub={`direct, CRM and other, by last click${o.notFromAdsPctBefore == null ? "" : ` · was ${pct(o.notFromAdsPctBefore, 0)}`}`} />
        <Kpi label="Platforms claim" value={pct(o.claimPct, 0)} sub={`of Shopify revenue${o.claimPct != null && o.claimPct > 100 ? " · more than the shop took" : ""}${o.complete ? "" : " · some platforms missing"}`} tone={o.claimPct != null && o.claimPct > 100 ? "warn" : ""} />
      </section>

      <Panel title="By channel" sub={"Orders, revenue and ROAS are each platform's own count, and platforms can claim the same order. Shopify last click is what Shopify credits to the visit that brought the order; for Google it includes unpaid search."}>
        <DataTable
          cols={[{ label: "Channel" }, { label: "Ad spend", right: true }, { label: "Orders", right: true }, { label: "Cost per order", right: true }, { label: "Platform revenue", right: true }, { label: "ROAS", right: true }, { label: "Shopify last click", right: true }]}
          rows={[
            ...o.rows.map((r) => {
              const b = r.like ? r.before : null;
              const state = states.find((s) => s.key === r.key)!;
              const name = (
                <>
                  <b>{r.label}</b>
                  <div className="text-xs text-muted-foreground">{state.state === "off" ? "not connected" : state.asOf ? `as of ${nice(state.asOf)}` : "could not be read"}{!r.none && !r.full ? ` · ${r.known} of ${r.days} days` : ""}</div>
                </>
              );
              const lc = cell(rsC(r.lastClick), <Change now={r.lastClick} before={r.lastClickBefore} good />);
              if (r.none) return [name, "—", "—", "—", "—", "—", lc];
              return [
                name,
                cell(rsC(r.spend), b && <Change now={r.spend} before={b.spend} good={null} />),
                cell(int(r.orders), b && <Change now={r.orders} before={b.orders} good />),
                cell(money(r.cpa), b && <Change now={r.cpa} before={b.cpa} good={false} />),
                cell(rsC(r.revenue), b && <Change now={r.revenue} before={b.revenue} good />),
                cell(x(r.roas), b && <Change now={r.roas} before={b.roas} good />),
                lc,
              ];
            }),
            [
              <b key="t">Total{o.complete ? "" : " (incomplete)"}</b>,
              have.length ? rsC(o.total.spend) : "—",
              have.length ? int(o.total.orders) : "—",
              o.total.orders > 0 ? money(o.total.spend / o.total.orders) : "—",
              have.length ? rsC(o.total.revenue) : "—",
              o.total.spend > 0 ? x(o.total.revenue / o.total.spend) : "—",
              o.shop.full ? `${rsC(o.shop.revenue)} all Shopify` : "—",
            ],
          ]}
        />
        {o.shop.lastClick ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Shopify last click, the rest: {LAST_CLICK_GROUPS.slice(4).map((k) => `${k === "crm" ? "CRM (Mergn, SMS, email)" : k === "direct" ? "direct or no source" : "other sites"} ${rsC(o.shop.lastClick![k])}`).join(" · ")}.
          </p>
        ) : null}
        <Disclosure summary="Day by day" className="mt-3" triggerClassName="py-1 text-xs font-normal text-muted-foreground" contentClassName="flow-root pb-px">
          <DataTable
            cols={[{ label: "Day" }, ...o.rows.map((r) => ({ label: `${r.label} spend`, right: true })), { label: "Shopify revenue", right: true }]}
            rows={daysOf(range).reverse().map((d) => [d, ...o.rows.map((r) => money(book.platforms[r.key][d]?.spend)), money(book.shop[d]?.revenue)])}
          />
        </Disclosure>
      </Panel>

      <ChannelStates states={states} />
      <FigureGuide profit={profit} />
      {profit ? <p className="mt-2 text-sm text-muted-foreground">Profit after ads and the budget calls are on the <Link href={base.startsWith("/performance") ? "/performance?view=cockpit" : "/ecom-report?view=cockpit"} className="underline">Cockpit</Link>.</p> : null}
    </>
  );
}
