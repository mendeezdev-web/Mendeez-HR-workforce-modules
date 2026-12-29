import { Info } from "@/components/info";
import { MARKETING_VIEWS } from "@/lib/constants";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { getMeta, metaConfigured, metaProblem } from "@/lib/api/meta";
import { adChannelViews } from "@/lib/live/ad-channels";
import { BriefingTab } from "./_tabs/briefing";
import { PulseTab } from "./_tabs/pulse";
import { MonthlyTab } from "./_tabs/monthly";
import { InfluencersTab } from "./_tabs/influencers";
import { PoliciesTab } from "./_tabs/policies";
import { SpendTab } from "./_tabs/spend";
import { ConnectTab } from "./_tabs/connect";
import { LinkTabs } from "@/components/link-tabs";
import Link from "next/link";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
function money(n: number | null | undefined) {
  return n == null ? "—" : "Rs " + pkr.format(Math.round(n));
}

export default async function MarketingPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; view?: string; edit?: string; ok?: string; e?: string; m?: string }>;
}) {
  const email = await requireModule("marketing");
  const q = await searchParams;
  const view = MARKETING_VIEWS.some((v) => v.id === q.view) ? (q.view as string) : "overview";

  const tabs = (
    <LinkTabs
      label="Marketing views"
      items={MARKETING_VIEWS.map((v) => ({ href: v.id === "overview" ? "/marketing" : `/marketing?view=${v.id}`, label: v.label, current: view === v.id }))}
    />
  );

  if (view === "influencers") {
    return (
      <Shell title="Marketing" email={email}>
        {tabs}
        <InfluencersTab edit={q.edit} ok={q.ok} error={q.e} />
      </Shell>
    );
  }

  if (view === "spend") {
    return (
      <Shell title="Marketing" email={email}>
        {tabs}
        <SpendTab edit={q.edit} ok={q.ok} error={q.e} />
      </Shell>
    );
  }

  if (view === "policies") {
    return (
      <Shell title="Marketing" email={email}>
        {tabs}
        <PoliciesTab ok={q.ok} error={q.e} />
      </Shell>
    );
  }

  if (view === "connect") {
    return (
      <Shell title="Marketing" email={email}>
        {tabs}
        <ConnectTab ok={q.ok} error={q.e} />
      </Shell>
    );
  }

  if (view === "pulse") {
    return (
      <Shell title="Marketing" email={email}>
        {tabs}
        <PulseTab email={email} />
      </Shell>
    );
  }

  if (view === "monthly") {
    return (
      <Shell title="Marketing" email={email}>
        {tabs}
        <MonthlyTab email={email} m={q.m} ok={q.ok} error={q.e} />
      </Shell>
    );
  }

  if (view === "briefing") {
    return (
      <Shell title="Marketing" email={email}>
        {tabs}
        <BriefingTab email={email} ok={q.ok} error={q.e} />
      </Shell>
    );
  }

  // Overview (Meta)
  let error = "";
  let meta = null as Awaited<ReturnType<typeof getMeta>> | null;
  if (!metaConfigured()) error = "Add META_ACCESS_TOKEN to mendeez-live/.env.local, then restart. META_AD_ACCOUNT_ID is already set.";
  else {
    try {
      meta = await getMeta();
    } catch (e) {
      error = metaProblem(e);
    }
  }

  const channels = await adChannelViews();

  const campaigns = slicePage(meta?.month.campaigns || [], readPage(q.page));

  return (
    <Shell title="Marketing" email={email}>
      {tabs}
      <p className="mt-4 text-sm text-muted-foreground"><Info label="How this works">Meta spend is read when this page opens. TikTok, Snapchat and Google are read live once they are connected under Ad accounts; until then the last daily pull is shown with its date, or nothing. An account billed in another currency is converted at today&apos;s market rate, or left out if there is none. A figure pulled in an earlier month is not shown as this month&apos;s.</Info></p>
      {error ? (
        <Card className="mt-4">
          <CardContent>
            <p>{error}</p>
          </CardContent>
        </Card>
      ) : null}
      {meta ? (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Card>
              <CardContent>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Meta this month</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{money(meta.month.spend)}</p>
                <p className="text-sm text-muted-foreground mt-1">{pkr.format(Math.round(meta.month.purchases))} purchases · ROAS {meta.month.roas.toFixed(2)} · revenue {money(meta.month.revenue)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Meta last 7 days</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{money(meta.week.spend)}</p>
                <p className="text-sm text-muted-foreground mt-1">{pkr.format(Math.round(meta.week.purchases))} purchases · ROAS {meta.week.roas.toFixed(2)}</p>
              </CardContent>
            </Card>
          </div>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Campaigns this month</h2>
          <Card className="mt-2 py-0">
            <CardContent className="px-0">
              <Table>
                <TableHeader><TableRow><TableHead>Campaign</TableHead><TableHead className="text-right">Spend</TableHead><TableHead className="text-right">Purchases</TableHead><TableHead className="text-right">ROAS</TableHead></TableRow></TableHeader>
                <TableBody>
                  {campaigns.total === 0 ? <TableRow><TableCell className="text-muted-foreground" colSpan={4}>No spend this month.</TableCell></TableRow> : campaigns.rows.map((c) => (
                    <TableRow key={c.name}>
                      <TableCell>{c.name}</TableCell>
                      <TableCell className="text-right">{money(c.spend)}</TableCell>
                      <TableCell className="text-right">{pkr.format(Math.round(c.purchases))}</TableCell>
                      <TableCell className="text-right">{c.roas.toFixed(2)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <Pager {...campaigns} href={(n) => pageHref("/marketing", {}, n)} />
        </>
      ) : null}
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Other channels</h2>
      <ul className="mt-2 grid gap-2 text-sm">
        {channels.map((c) => c.asOf ? (
          <li key={c.id}>
            <Card className="py-3">
              <CardContent>
                <p>{c.label} · {c.refused ? "not added" : `${money(c.month?.spend)} this month · ${money(c.week?.spend)} last 7 days`}</p>
                <p className="mt-1 text-muted-foreground">
                  {c.refused ? `${c.refused} · ` : c.month ? `${pkr.format(Math.round(c.month.purchases))} purchases · ROAS ${c.month.spend > 0 ? (c.month.revenue / c.month.spend).toFixed(2) : "—"} · ` : "this month is blank: the last pull was in another month · "}{c.live ? (c.source === "supermetrics" ? "live via Supermetrics" : "live") : `pulled ${c.asOf}${c.old ? ", so these figures are old" : ""}`}
                </p>
                {c.liveError ? <p className="mt-1 text-red-700">The live read failed ({c.liveError}), so the last pulled figures are shown.</p> : null}
              </CardContent>
            </Card>
          </li>
        ) : (
          <li key={c.id}>
            <Card className="py-3">
              <CardContent>
                {c.label} · {c.liveError ? `the live read failed: ${c.liveError}` : <>not connected · <Link href="/marketing?view=connect" className="underline">connect it</Link></>}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
