import Link from "next/link";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { getMeta, metaConfigured } from "@/lib/api/meta";
import { requireUser } from "@/lib/session";
import { BriefingTab } from "./_tabs/briefing";
import { PulseTab } from "./_tabs/pulse";
import { MonthlyTab } from "./_tabs/monthly";
import { InfluencersTab } from "./_tabs/influencers";
import { PoliciesTab } from "./_tabs/policies";
import { SpendTab } from "./_tabs/spend";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
function money(n: number) {
  return "Rs " + pkr.format(Math.round(n));
}

const VIEWS = [
  { id: "overview", label: "Overview" },
  { id: "pulse", label: "Pulse" },
  { id: "briefing", label: "Briefing" },
  { id: "monthly", label: "Monthly report" },
  { id: "influencers", label: "Influencers" },
  { id: "spend", label: "Spend" },
  { id: "policies", label: "Policies" },
] as const;

const CARD = "rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4";

export default async function MarketingPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; view?: string; edit?: string; ok?: string; e?: string; m?: string }>;
}) {
  const email = await requireUser();
  const q = await searchParams;
  const view = VIEWS.some((v) => v.id === q.view) ? (q.view as string) : "overview";

  const tabs = (
    <nav className="mt-4 flex gap-1 border-b overflow-x-auto" aria-label="Marketing views">
      {VIEWS.map((v) => (
        <Link
          key={v.id}
          href={v.id === "overview" ? "/marketing" : `/marketing?view=${v.id}`}
          className={`px-4 py-2 text-sm whitespace-nowrap border-b-2 -mb-px ${view === v.id ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
        >
          {v.label}
        </Link>
      ))}
    </nav>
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
  if (!metaConfigured()) error = "Add META_ACCESS_TOKEN to mendeez-live/.env.local, then restart. META_AD_ACCOUNT_ID is already set. Google, TikTok, and Snapchat are not connected.";
  else {
    try {
      meta = await getMeta();
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      error = code === "missing-account"
        ? "The Meta token is set, but META_AD_ACCOUNT_ID is blank and no Mendeez ad account was found."
        : "Meta did not answer. The token is saved. Google, TikTok, and Snapchat are still not connected.";
    }
  }

  const campaigns = slicePage(meta?.month.campaigns || [], readPage(q.page));

  return (
    <Shell title="Marketing" email={email}>
      {tabs}
      <p className="mt-4 text-sm text-muted-foreground">
        Meta spend is read when this page opens. Google, TikTok, and Snapchat stay blank until those accounts are connected. Nothing here is filled from an old file.
      </p>
      {error ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">{error}</p> : null}
      {meta ? (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className={CARD}>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Meta this month</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{money(meta.month.spend)}</p>
              <p className="text-sm text-muted-foreground mt-1">{pkr.format(Math.round(meta.month.purchases))} purchases · ROAS {meta.month.roas.toFixed(2)} · revenue {money(meta.month.revenue)}</p>
            </div>
            <div className={CARD}>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Meta last 7 days</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{money(meta.week.spend)}</p>
              <p className="text-sm text-muted-foreground mt-1">{pkr.format(Math.round(meta.week.purchases))} purchases · ROAS {meta.week.roas.toFixed(2)}</p>
            </div>
          </div>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Campaigns this month</h2>
          <div className="mt-2 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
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
          </div>
          <Pager {...campaigns} href={(n) => pageHref("/marketing", {}, n)} />
        </>
      ) : null}
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Other channels</h2>
      <ul className="mt-2 grid gap-2 text-sm">
        <li className={CARD + " px-4 py-3"}>Google · not connected</li>
        <li className={CARD + " px-4 py-3"}>TikTok · not connected</li>
        <li className={CARD + " px-4 py-3"}>Snapchat · not connected</li>
      </ul>
    </Shell>
  );
}
