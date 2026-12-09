import { CARD, FALLBACK_KEYS } from "@/lib/constants";
import type { MetaCampaignSnap, OtherChannelFile, Tone } from "@/lib/types";
import Link from "next/link";
import type { ReactNode } from "react";
import { metaConfigured } from "@/lib/api/meta";
import { loadCampaigns } from "@/lib/live/ecom-campaigns";
import { fallbackFor } from "@/lib/live/fallback-state";
import { getEcomSnapshot } from "@/lib/live/ecom-report-snapshot";
import { loadRtoMetrics } from "@/lib/live/ecom-returns";
import { Banner, DataTable, Kpi, NoWindow, Panel, int, money, pct, rsC, x } from "./common";
import { ReadMore } from "@/components/read-more";
import { PoasTrendChart } from "./poas-trend-chart";

// A card whose live source is not connected. The reason is recorded by the loader that found it missing.
function NotLive({ name, reason }: { name: string; reason: string | null }) {
  return (
    <p className="text-sm text-muted-foreground">
      {name} is not available. {reason ?? "Its live source is not connected yet."}
    </p>
  );
}

// Rules shown on the Meta rows: same thresholds as the legacy Cockpit (scale, cut, refresh, gate).
const GATE = 3.5;
const SCALE = 5;
const FLOOR = 3;
const DEAD_SPEND = 5000;
const FATIGUE = 3.5;

const WINDOWS = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "last_7d", label: "Last 7 days" },
  { key: "last_14d", label: "Last 14 days" },
  { key: "last_30d", label: "Last 30 days" },
  { key: "this_month", label: "This month" },
  { key: "last_month", label: "Last month" },
] as const;

// Shopify net revenue for the same window (ecom snapshot). this_month uses the month-to-date figure.
const SALES_WINDOW: Record<string, "last_7d" | "last_30d" | "mtd"> = { last_7d: "last_7d", last_30d: "last_30d", this_month: "mtd" };

function metaRead(c: MetaCampaignSnap): { label: string; tone: Tone } {
  if (c.effective_status !== "ACTIVE") return { label: "Off", tone: "dim" };
  if (c.spend_pkr >= DEAD_SPEND && c.roas < FLOOR) return { label: "Cut: below floor", tone: "bad" };
  if (c.frequency >= FATIGUE) return { label: "Refresh creative: frequency high", tone: "warn" };
  if (c.roas >= SCALE) return { label: "Scale +20% while ROAS holds", tone: "good" };
  if (c.roas >= GATE) return { label: "Hold", tone: "" };
  return { label: "Watch: under gate", tone: "warn" };
}

function toneCls(t: Tone) {
  return t === "good" ? "text-emerald-700" : t === "warn" ? "text-amber-700" : t === "bad" ? "text-red-700" : t === "dim" ? "text-muted-foreground" : "";
}

function fmtDate(s: string | null | undefined) {
  return s ? s.slice(0, 16).replace("T", " ") : "—";
}

// Tags on the curated MENDEEZ directives (legacy renderTriage colours).
const DIRECTIVE_TONE: Record<string, Tone> = { SCALE: "good", CUT: "bad", FIX: "bad", FOCUS: "info", PUSH: "info", HOLD: "warn", REVIEW: "warn" };
const TAG_CLS: Record<Tone, string> = {
  good: "bg-emerald-100 text-emerald-800",
  warn: "bg-amber-100 text-amber-800",
  bad: "bg-red-100 text-red-800",
  info: "bg-sky-100 text-sky-800",
  dim: "bg-muted text-muted-foreground",
  "": "bg-muted text-muted-foreground",
};
const CALL_ORDER: Record<string, number> = { scale: 0, fix: 1, cut: 1, review: 2, watch: 2, hold: 3 };
const CALL_TONE: Record<string, Tone> = { scale: "good", fix: "bad", cut: "bad", review: "warn", watch: "warn", hold: "" };
const CREATIVE_TONE: Record<string, Tone> = { SCALE: "good", HOLD: "info", WATCH: "warn", CUT: "bad", FATIGUE: "warn", LOW: "dim" };

function Tag({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`mr-2 inline-block rounded px-1.5 py-0.5 text-xs ${TAG_CLS[tone]}`}>{children}</span>;
}

// One non-Meta channel's status line: its reason when it is not connected, its feed note when it is.
function ChannelNote({ name, feed, reason }: { name: string; feed: OtherChannelFile | null; reason: string | null }) {
  if (!feed) return <p className="text-xs text-muted-foreground">{reason ?? `${name} is not connected.`}</p>;
  const connected = feed.connected === false || feed.active === false ? " · not connected" : "";
  return (
    <ReadMore
      text={`${name}: ${feed.account} · as of ${feed.as_of}${connected}${feed.note ? ` · ${feed.note}` : ""}`}
      lines={2}
      className="text-xs text-muted-foreground"
    />
  );
}

export async function CampaignsView({ period }: { period?: string }) {
  const d = await loadCampaigns();
  const meta = d.meta;
  const metaOff = !metaConfigured();
  const metaReason = fallbackFor(FALLBACK_KEYS.meta);
  const key = period && WINDOWS.some((w) => w.key === period) ? period : "this_month";
  const label = WINDOWS.find((w) => w.key === key)?.label ?? key;
  const metaWin = meta?.periods?.[key] ?? null;
  const gWin = d.google?.periods?.[key] ?? null;
  const sWin = d.snapchat?.periods?.[key] ?? null;
  const tWin = d.tiktok?.periods?.[key] ?? null;

  // Shopify net for the window, to compute the blended revenue per Rs 1 of ads (MER).
  const salesKey = SALES_WINDOW[key];
  const ecomSnap = await getEcomSnapshot();
  const sales = salesKey ? ecomSnap?.sales_quality?.[salesKey] : undefined;
  const delivered = (await loadRtoMetrics())?.delivered_factor ?? null;

  const metaSpend = metaWin?.summary.total_spend_pkr ?? null;
  const gSpend = gWin?.summary.spend_pkr ?? null;
  const sSpend = sWin?.summary.spend_pkr ?? null;
  const tSpend = tWin?.summary.spend_pkr ?? null;
  const spends = [
    { name: "Meta", spend: metaSpend },
    { name: "Google", spend: gSpend },
    { name: "Snapchat", spend: sSpend },
    { name: "TikTok", spend: tSpend },
  ];
  const liveNames = spends.filter((s) => s.spend != null).map((s) => s.name);
  const missingNames = spends.filter((s) => s.spend == null).map((s) => s.name);
  const allSpend = spends.reduce<number>((a, s) => a + (s.spend ?? 0), 0);
  const hasAllInWindow = missingNames.length === 0;
  const net = sales?.net ?? null;
  // Blended revenue per Rs 1 needs the spend of every channel. With one missing, the ratio would overstate, so it is withheld.
  const mer = net != null && hasAllInWindow && allSpend > 0 ? net / allSpend : null;

  const rows: { channel: string; name: string; status: string; spend: number; purchases: number | null; roas: number | null; read: { label: string; tone: Tone } | null }[] = [];
  for (const c of metaWin?.campaigns ?? []) {
    rows.push({ channel: "Meta", name: c.name, status: c.effective_status, spend: c.spend_pkr, purchases: c.purchases, roas: c.roas, read: metaRead(c) });
  }
  for (const c of gWin?.campaigns ?? []) {
    rows.push({ channel: "Google", name: c.name, status: "—", spend: c.spend_pkr, purchases: c.conversions ?? null, roas: c.roas ?? null, read: null });
  }
  for (const c of sWin?.campaigns ?? []) {
    rows.push({ channel: "Snapchat", name: c.name, status: "—", spend: c.spend_pkr, purchases: c.conversions ?? null, roas: c.roas ?? null, read: null });
  }
  for (const c of tWin?.campaigns ?? []) {
    rows.push({ channel: "TikTok", name: c.name, status: "—", spend: c.spend_pkr, purchases: c.conversions ?? null, roas: c.roas ?? null, read: null });
  }
  rows.sort((a, b) => b.spend - a.spend);

  const perf = d.perf;
  const think = d.think;
  const stock = d.stock;
  const trend = d.trend;
  const directives = perf?.directives ?? null;
  const adsDaily = d.adsDaily;
  const dailyCalls = (adsDaily?.campaigns ?? [])
    .filter((c) => c.action)
    .slice()
    .sort((a, b) => (CALL_ORDER[a.action ?? ""] ?? 9) - (CALL_ORDER[b.action ?? ""] ?? 9));
  const yday = adsDaily?.totals?.yesterday;
  const last7 = adsDaily?.totals?.last_7d;
  const cpa7 = last7?.purchases ? last7.spend / last7.purchases : null;
  const creatives = d.creatives;
  const mergn = d.mergn;
  const mergnJourneys = [...(mergn?.journeys ?? [])].sort((a, b) => (b.revenue_pkr || 0) - (a.revenue_pkr || 0));
  const mergnChannels = [...(mergn?.channels ?? [])].sort((a, b) => (b.revenue_pkr || 0) - (a.revenue_pkr || 0));

  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground">
        Live paid performance across Meta, Google, Snapchat and TikTok, with what the team did about it and what stock is ready to be advertised.
      </p>

      {metaOff ? (
        <Banner>
          Live Meta is off: META_ACCESS_TOKEN is not set in this app. Every Meta card on this page shows as not available until it is set.
        </Banner>
      ) : null}

      <nav className="mt-4 flex flex-wrap gap-1" aria-label="Campaign windows">
        {WINDOWS.map((w) => (
          <Link
            key={w.key}
            href={`/ecom-report?view=campaigns&period=${w.key}`}
            className={`rounded-full px-3 py-1 text-xs ring-1 ring-foreground/10 ${key === w.key ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground"}`}
          >
            {w.label}
          </Link>
        ))}
      </nav>

      <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          label={`Ad spend · ${label}`}
          value={liveNames.length ? rsC(allSpend) : "—"}
          sub={
            liveNames.length === 0
              ? "no channel is live"
              : hasAllInWindow
                ? "all four channels"
                : `${liveNames.join(", ")} only · ${missingNames.join(", ")} not connected`
          }
        />
        <Kpi
          label="Meta ROAS"
          value={x(metaWin?.summary.blended_roas ?? null)}
          sub={metaWin ? `${int(metaWin.summary.total_purchases)} purchases · ${metaWin.summary.active_campaigns} active` : metaReason ?? "not available"}
        />
        <Kpi
          label="Blended revenue per Rs 1 of ads"
          value={mer == null ? "—" : x(mer)}
          sub={
            net == null
              ? "Shopify net not available for this window"
              : !hasAllInWindow
                ? "needs the spend of all four channels"
                : `Shopify net ${rsC(net)} ÷ ad spend`
          }
        />
        <Kpi
          label="After courier returns"
          value={mer == null || delivered == null ? "—" : x(mer * delivered)}
          sub={delivered == null ? "courier return rate not available" : `${pct((1 - delivered) * 100, 0)} courier RTO taken out`}
        />
      </section>

      <Panel title="Today's actions" sub={`what to do first · MENDEEZ priorities and the daily engine${adsDaily?.data_date ? ` · through ${adsDaily.data_date}` : ""}`}>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">From MENDEEZ</p>
        {directives ? (
          <div className="mt-2 space-y-2">
            <p className="text-sm font-medium">
              {directives.title} <span className="text-xs font-normal text-muted-foreground">· {directives.updated}</span>
            </p>
            {directives.note ? <ReadMore text={directives.note} lines={2} className="text-xs text-muted-foreground" /> : null}
            <ul className="space-y-2 text-sm">
              {[...directives.actions]
                .sort((a, b) => (a.priority || 9) - (b.priority || 9))
                .map((a, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="w-4 shrink-0 text-muted-foreground">{a.priority}</span>
                    <div className="flex min-w-0 flex-1">
                      <Tag tone={DIRECTIVE_TONE[a.tag] ?? "info"}>{a.tag}</Tag>
                      <ReadMore text={a.text ?? ""} lines={2} className="min-w-0 flex-1" />
                    </div>
                  </li>
                ))}
            </ul>
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">No MENDEEZ priorities are connected to this app yet.</p>
        )}

        <div className="mt-5 border-t pt-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">From the daily engine · automatic calls from live data</p>
          {adsDaily?.totals && adsDaily.campaigns ? (
            <>
              <section className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Kpi label="Spend · yesterday" value={rsC(yday?.spend ?? null)} sub={`7 days ${rsC(last7?.spend ?? null)}`} />
                <Kpi
                  label="ROAS · yesterday"
                  value={x(yday?.roas ?? null, 2)}
                  sub={`7 days ${x(last7?.roas ?? null, 2)}`}
                  tone={(yday?.roas ?? 0) >= 3.5 ? "good" : (yday?.roas ?? 0) >= 3 ? "warn" : "bad"}
                />
                <Kpi label="Purchases · yesterday" value={int(yday?.purchases ?? null)} sub={`7 days ${int(last7?.purchases ?? null)}`} />
                <Kpi label="Cost per purchase · 7 days" value={money(cpa7)} sub="spend ÷ purchases" />
              </section>
              {dailyCalls.length ? (
                <ul className="mt-4 space-y-2 text-sm">
                  {dailyCalls.map((c, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="w-4 shrink-0" aria-hidden>
                        ·
                      </span>
                      <div className="flex min-w-0 flex-1 gap-1">
                        <Tag tone={CALL_TONE[c.action ?? ""] ?? ""}>{(c.label || c.action || "").toUpperCase()}</Tag>
                        <span className="font-medium">{c.name}</span>
                        <ReadMore text={c.reason ?? ""} lines={2} className="min-w-0 flex-1 text-muted-foreground" />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">No automatic calls today: hold budgets and refresh creative on the big spenders.</p>
              )}
              {adsDaily.portfolio_findings?.length ? (
                <div className="mt-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Account gaps</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
                    {adsDaily.portfolio_findings.map((f, i) => (
                      <li key={i}>
                        <ReadMore text={typeof f === "string" ? f : f.text || f.label || ""} lines={2} />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          ) : (
            <div className="mt-2">
              <NotLive name="Daily engine" reason={metaReason} />
            </div>
          )}
        </div>
      </Panel>

      <Panel title="By channel" sub={`window: ${label}`}>
        <DataTable
          cols={[
            { label: "Channel" },
            { label: "Spend", right: true },
            { label: "Purchases", right: true },
            { label: "ROAS", right: true },
            { label: "Campaigns", right: true },
          ]}
          rows={[
            [
              "Meta",
              metaSpend == null ? <NoWindow key="m" /> : money(metaSpend),
              metaWin ? int(metaWin.summary.total_purchases) : "—",
              x(metaWin?.summary.blended_roas ?? null),
              metaWin ? int(metaWin.summary.active_campaigns) : "—",
            ],
            [
              "Google",
              gSpend == null ? <NoWindow key="g" /> : money(gSpend),
              gWin ? int(gWin.summary.conversions ?? null) : "—",
              x(gWin?.summary.roas ?? null),
              gWin ? int(gWin.campaigns.length) : "—",
            ],
            [
              "Snapchat",
              sSpend == null ? <NoWindow key="s" /> : money(sSpend),
              sWin ? int(sWin.summary.purchases ?? sWin.summary.conversions ?? null) : "—",
              x(sWin?.summary.roas ?? null),
              sWin ? int(sWin.campaigns.length) : "—",
            ],
            [
              "TikTok",
              tSpend == null ? <NoWindow key="t" /> : money(tSpend),
              tWin ? int(tWin.summary.purchases ?? tWin.summary.conversions ?? null) : "—",
              x(tWin?.summary.roas ?? null),
              tWin ? int(tWin.campaigns.length) : "—",
            ],
          ]}
        />
        <div className="mt-3 space-y-1">
          <ChannelNote name="Google" feed={d.google} reason={fallbackFor(FALLBACK_KEYS.google)} />
          <ChannelNote name="Snapchat" feed={d.snapchat} reason={fallbackFor(FALLBACK_KEYS.snapchat)} />
          <ChannelNote name="TikTok" feed={d.tiktok} reason={fallbackFor(FALLBACK_KEYS.tiktok)} />
        </div>
      </Panel>

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Campaigns · all channels, by spend</h2>
      {rows.length ? (
        <>
          <DataTable
            cols={[
              { label: "Channel" },
              { label: "Campaign" },
              { label: "Status" },
              { label: "Spend", right: true },
              { label: "Purchases", right: true },
              { label: "ROAS", right: true },
              { label: "Frequency", right: true },
              { label: "Read" },
            ]}
            rows={rows.map((r, i) => {
              const meta = r.channel === "Meta" ? metaWin?.campaigns.find((c) => c.name === r.name) : undefined;
              return [
                r.channel,
                r.name,
                r.status,
                money(r.spend),
                r.purchases == null ? "—" : int(r.purchases),
                x(r.roas),
                meta ? meta.frequency.toFixed(2) : "—",
                r.read ? <span key={i} className={toneCls(r.read.tone)}>{r.read.label}</span> : "—",
              ];
            })}
          />
          <p className="mt-2 text-xs text-muted-foreground">
            Meta reads use the legacy rules: scale at ROAS {SCALE}+, cut below ROAS {FLOOR} once spend passes {money(DEAD_SPEND)}, refresh creative at frequency {FATIGUE}+, gate {GATE}.
          </p>
        </>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">No campaigns in this window.</p>
      )}

      {trend?.available && trend.series?.length ? (
        <Panel title="Profit per Rs 1 of ads · last 14 days" sub={`delivered, after courier RTO · 7-day rolling · ${trend.window}`}>
          <PoasTrendChart series={trend.series} floor={trend.target_floor_poas ?? null} breakeven={trend.breakeven_roas ?? null} />
          <p className="mt-3 text-sm">
            <b>{trend.latest?.delivered_poas_7d != null ? `${trend.latest.delivered_poas_7d.toFixed(2)}×` : "—"}</b> now vs{" "}
            <b>{trend.latest?.prior_7d != null ? `${trend.latest.prior_7d.toFixed(2)}×` : "—"}</b> the prior week
            {trend.latest?.change_7d_pct != null ? ` (${trend.latest.change_7d_pct > 0 ? "+" : ""}${trend.latest.change_7d_pct}%)` : ""}
            {trend.flags?.decaying ? <span className="text-red-700"> · decaying</span> : null}
            {trend.flags?.below_target ? <span className="text-red-700"> · below the floor</span> : null}
            {trend.flags?.in_sale ? <span className="text-muted-foreground"> · in sale: reads high until sale margins land</span> : null}.
          </p>
          <ReadMore text={trend.note ?? ""} lines={2} className="mt-1 text-xs text-muted-foreground" />
        </Panel>
      ) : (
        <Panel title="Profit per Rs 1 of ads · last 14 days" sub="delivered, after courier RTO · 7-day rolling">
          <NotLive name="Profit per Rs 1 trend" reason={fallbackFor(FALLBACK_KEYS.poas)} />
        </Panel>
      )}

      {creatives?.top?.length ? (
        <Panel title="Creative winners and cuts" sub={`ad-level · ${creatives.window ?? "last 14 days"}`}>
          <DataTable
            cols={[
              { label: "Creative" },
              { label: "Campaign" },
              { label: "Spend", right: true },
              { label: "ROAS", right: true },
              { label: "CTR", right: true },
              { label: "Freq", right: true },
              { label: "Call" },
            ]}
            rows={creatives.top.map((a) => [
              a.name,
              a.campaign,
              money(a.spend),
              x(a.roas),
              pct(a.ctr, 2),
              a.freq.toFixed(2),
              <Tag key="call" tone={CREATIVE_TONE[a.tag] ?? "dim"}>
                {a.tag}
              </Tag>,
            ])}
          />
          <ReadMore
            text={`${creatives.note ? `${creatives.note} ` : ""}Platform-attributed ROAS over-counts: treat the tags as a triage prompt (prospecting runs lower) and confirm against blended POAS before cutting.${creatives.refreshed_at ? ` Read live ${creatives.refreshed_at}.` : ""}`}
            lines={2}
            className="mt-2 text-xs text-muted-foreground"
          />
        </Panel>
      ) : (
        <Panel title="Creative winners and cuts" sub="ad-level · last 14 days">
          <NotLive name="Creative board" reason={fallbackFor(FALLBACK_KEYS.creatives)} />
        </Panel>
      )}

      {perf ? (
        <>
          {perf.tree.length ? (
            <Panel title="Ad sets · last 7 days" sub={`Meta ad-set detail, window ${perf.window || "not available"}`}>
              {perf.note ? <ReadMore text={perf.note} lines={2} className="mb-3 text-xs text-muted-foreground" /> : null}
              <div className="space-y-2">
                {perf.tree.map((node) => (
                  <details key={node.campaign.id} className="rounded-lg ring-1 ring-foreground/10 px-3 py-2">
                    <summary className="cursor-pointer text-sm">
                      <span className="font-medium">{node.campaign.name}</span>{" "}
                      <span className="text-xs text-muted-foreground">
                        · {node.campaign.status} · {money(node.campaign.metrics.spend)} · ROAS {x(node.campaign.metrics.roas)} · {node.adsets.length} ad sets
                      </span>
                    </summary>
                    <div className="mt-2">
                      <DataTable
                        cols={[
                          { label: "Ad set" },
                          { label: "Status" },
                          { label: "Optimised for" },
                          { label: "Spend", right: true },
                          { label: "Purchases", right: true },
                          { label: "ROAS", right: true },
                        ]}
                        rows={node.adsets.map((a) => [a.name, a.status, a.optimization, money(a.metrics.spend), int(a.metrics.purchases), x(a.metrics.roas)])}
                        empty="No ad sets."
                      />
                    </div>
                  </details>
                ))}
              </div>
            </Panel>
          ) : null}

          {perf.budget_pacing.length ? (
            <Panel title="Budget pacing · yesterday" sub={`latest day ${perf.latest_day || "not available"}`}>
              <DataTable
                cols={[
                  { label: "Campaign" },
                  { label: "Status" },
                  { label: "Daily budget", right: true },
                  { label: "Spend yesterday", right: true },
                  { label: "Used", right: true },
                ]}
                rows={perf.budget_pacing.map((b) => [
                  b.name,
                  b.status,
                  money(b.daily_budget),
                  money(b.spend_yesterday),
                  b.util_pct == null ? "—" : pct(b.util_pct, 0),
                ])}
              />
            </Panel>
          ) : null}

          {perf.change_log?.length ? (
            <Panel title="Change log" sub="latest changes on the ad accounts">
              <DataTable
                cols={[{ label: "When" }, { label: "Who" }, { label: "What" }, { label: "Object" }]}
                rows={perf.change_log.slice(0, 15).map((c) => [fmtDate(c.at), c.actor, c.label, c.object_name])}
              />
            </Panel>
          ) : null}
        </>
      ) : (
        <Panel title="Ad sets, budget pacing and change log" sub="Meta ad-set tree, budget use and recent changes">
          <NotLive name="Ad set and pacing report" reason={fallbackFor(FALLBACK_KEYS.perf)} />
        </Panel>
      )}

      {think ? (
        <Panel title="Did Think act?" sub={`${think.window.from} to ${think.window.to} · ${think.window.data_dates} data days`}>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi label="Actionable calls" value={int(think.summary.calls_actionable)} sub={`${int(think.summary.judged_calls)} judged`} />
            <Kpi
              label="Acted on in time"
              value={think.summary.compliance_pct == null ? "—" : pct(think.summary.compliance_pct, 0)}
              tone={(think.summary.compliance_pct ?? 0) >= 80 ? "good" : "warn"}
              sub={`median ${think.summary.median_hours_to_act ?? "—"} hours to act`}
            />
            <Kpi label="Agency changes · 7 days" value={int(think.summary.agency_changes_7d)} sub={`Meta automatic ${int(think.summary.meta_auto_changes_7d)}`} />
            <Kpi label="Open items" value={int(think.open_items.length)} tone={think.open_items.length ? "warn" : "good"} sub="calls not yet acted on" />
          </section>
          {think.calls.length ? (
            <div className="mt-4">
              <DataTable
                cols={[
                  { label: "Day" },
                  { label: "Campaign" },
                  { label: "Call" },
                  { label: "Status" },
                  { label: "Hours to act", right: true },
                  { label: "Acted at (PKT)" },
                ]}
                rows={think.calls.map((c) => [c.data_date, c.campaign, c.what || c.label || c.action, c.status, c.hours_to_act ?? "—", fmtDate(c.acted_at_pkt)])}
              />
            </div>
          ) : null}
          {think.open_items.length ? (
            <div className="mt-4">
              <p className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Still open</p>
              <DataTable
                cols={[{ label: "Day" }, { label: "Campaign" }, { label: "Call" }, { label: "Spend 7 days", right: true }, { label: "Hours open", right: true }, { label: "Reason" }]}
                rows={think.open_items.map((o) => [o.data_date, o.campaign, o.action, money(o.spend_7d), o.hours_open ?? "—", o.reason])}
              />
            </div>
          ) : null}
          <ReadMore text={think.note ?? ""} lines={2} className="mt-3 text-xs text-muted-foreground" />
        </Panel>
      ) : (
        <Panel title="Did Think act?" sub="calls from the daily engine, and whether the agency acted on them">
          <NotLive name="Think action log" reason={fallbackFor(FALLBACK_KEYS.think)} />
        </Panel>
      )}

      {stock ? (
        <Panel title="Stock vs ad spend" sub={stock.weak_landings?.window ?? "ads window not live right now"}>
          <ReadMore text={stock.note} lines={2} className="mb-3 text-xs text-muted-foreground" />
          {stock.reason ? <ReadMore text={stock.reason} lines={2} className="mb-3 text-xs text-amber-700" /> : null}
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              label="Products with stock, not yet live"
              value={stock.publish_gap ? int(stock.publish_gap.with_stock) : "—"}
              sub={stock.publish_gap ? `${int(stock.publish_gap.products)} unpublished in total` : "not live right now"}
            />
            <Kpi
              label="Oversell risk"
              value={stock.oversell ? int(stock.oversell.count) : "—"}
              tone={stock.oversell ? (stock.oversell.count ? "bad" : "good") : ""}
              sub={stock.oversell ? `${pct(stock.oversell.online_live_pct, 0)} of online stock live` : "not live right now"}
            />
            <Kpi
              label="Spend on weak landings · 7 days"
              value={stock.weak_landings ? rsC(stock.weak_landings.spend_7d) : "—"}
              tone={stock.weak_landings ? (stock.weak_landings.spend_7d ? "warn" : "good") : ""}
              sub={stock.weak_landings ? `${int(stock.weak_landings.count)} ads point at weak pages` : "not live right now"}
            />
            <Kpi
              label="Unverified landings · spend 7 days"
              value={stock.weak_landings ? rsC(stock.weak_landings.unverified_spend_7d) : "—"}
              sub={stock.weak_landings ? `${int(stock.weak_landings.unverified_count)} ads not checked` : "not live right now"}
            />
          </section>
          <div className="mt-4">
            <DataTable
              cols={[
                { label: "Landing" },
                { label: "Kind" },
                { label: "Ads", right: true },
                { label: "Spend 7 days", right: true },
                { label: "Purchases", right: true },
                { label: "ROAS 7 days", right: true },
                { label: "Conversion", right: true },
              ]}
              rows={(stock.landing_table ?? []).map((l) => [l.landing, l.kind, int(l.ads), money(l.spend_7d), int(l.purchases_7d), x(l.roas_7d), pct(l.cvr_pct)])}
              empty={stock.landing_table ? "No ads with spend in this window." : "Landing table not live right now."}
            />
          </div>
        </Panel>
      ) : (
        <Panel title="Stock vs ad spend" sub="publish gap, oversell and weak landings">
          <p className="text-sm text-muted-foreground">
            Stock vs ad spend is not available: its live checks (the stock feed and the landing-page check) did not return data. It shows again once they work.
          </p>
        </Panel>
      )}

      <Panel title="Retention · Mergn (email and SMS journeys)" sub="last 30 days">
        {mergn?.headline ? (
          <>
            <p className="text-xs text-muted-foreground">
              {rsC(mergn.headline.attributed_revenue_pkr)} attributed · {int(mergn.headline.conversions)} conversions · {mergn.headline.journeys_share_pct ?? 0}% from journeys.{" "}
              <b>Upper bound:</b> Mergn credits itself about 3.4× Shopify last-click; reconcile against Shopify.
            </p>
            <div className="mt-3 grid gap-4 xl:grid-cols-2">
              <div>
                <p className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Journeys by revenue</p>
                <DataTable
                  cols={[{ label: "Journey" }, { label: "On" }, { label: "CTR", right: true }, { label: "Conv", right: true }, { label: "Mergn revenue", right: true }]}
                  rows={mergnJourneys.map((j) => [
                    j.name,
                    <Tag key="on" tone={/run|active/i.test(j.status || "") ? "good" : "dim"}>
                      {j.status || "?"}
                    </Tag>,
                    j.ctr != null ? `${j.ctr}%` : "—",
                    int(j.conv),
                    money(j.revenue_pkr),
                  ])}
                  empty="No journeys in the snapshot."
                />
              </div>
              <div>
                <p className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">By channel</p>
                <DataTable
                  cols={[{ label: "Channel" }, { label: "Conv", right: true }, { label: "Revenue", right: true }, { label: "ROI", right: true }]}
                  rows={mergnChannels.map((c) => [c.channel, int(c.conv), money(c.revenue_pkr), c.roi_pct != null ? `${c.roi_pct}%` : "—"])}
                  empty="No channels in the snapshot."
                />
              </div>
            </div>
            {mergn.flags?.length ? (
              <div className="mt-4">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Read</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
                  {mergn.flags.map((f, i) => (
                    <li key={i}>
                      <ReadMore text={f} lines={2} />
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <p className="mt-3 text-xs text-muted-foreground">View only: manage journeys and campaigns in Mergn directly.</p>
          </>
        ) : (
          <NotLive name="Mergn" reason={fallbackFor(FALLBACK_KEYS.mergn)} />
        )}
      </Panel>

      <ReadMore
        text={
          meta
            ? `Meta read live at ${fmtDate(meta.refreshed_at)} from ${meta.ad_accounts.map((a) => a.name || a.id).join(", ")}. ${meta.data_source_note}`
            : `Meta is not read: ${metaReason ?? "the live pull did not return data"}`
        }
        lines={2}
        className={`${CARD} mt-6 text-xs text-muted-foreground`}
      />
    </>
  );
}
