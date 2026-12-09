import { BOUNTY_FILTERS, CLASS_LABEL } from "@/lib/constants";
import type { BountyFilter, LiveStatus } from "@/lib/types";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule } from "@/lib/access";
import { saveBountyPlan } from "@/lib/actions/bounty";
import { filterRows, getBountyView } from "@/lib/live/bounty-plan";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");
const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const money = (n: number) => "Rs " + pkr.format(Math.round(n));

const STATUS_LABEL: Record<LiveStatus, string> = {
  live: "Live",
  nosell: "Live, nothing sellable",
  zero: "On list, 0%",
  soldout: "Sold out",
  off: "Not on list",
};

export default async function BountyPage({
  searchParams,
}: {
  searchParams: Promise<{ f?: string; q?: string; page?: string; saved?: string; e?: string }>;
}) {
  const email = await requireModule("planning");
  const params = await searchParams;
  const filter = (BOUNTY_FILTERS.some((f) => f.id === params.f) ? params.f : "act") as BountyFilter;
  const search = (params.q || "").slice(0, 80);
  const { view } = await getBountyView(email);
  const matches = filterRows(view.rows, filter, search);
  const rows = slicePage(matches, readPage(params.page));
  const hrefQuery = { f: filter, q: search || undefined };

  return (
    <Shell title="Old-stock bounty" email={email}>
      <ReadMore
        className="text-sm text-muted-foreground"
        lines={2}
        text={`Salespeople earn an extra bonus on the net sale of old stock. The rule: ${view.rules.tiers
          .slice()
          .sort((a, b) => a.min_age_days - b.min_age_days)
          .map((t) => `${t.min_age_days}+ days ${t.pct}%`)
          .join(", ")}. Never qualifies: ${view.rules.exclude_classes.map((c) => CLASS_LABEL[c] || c).join(", ")}. The list saved here is what the commission engine pays.`}
      />
      <p className="mt-3 text-sm">
        {view.error ? (
          view.error
        ) : view.paying ? (
          <>Paying now{view.effectiveFrom ? `, from ${view.effectiveFrom}` : ""}.</>
        ) : (
          <>The list is saved but not paying yet. Payment is switched on by an admin.</>
        )}
      </p>

      {params.saved ? <p className="mt-3 rounded-xl bg-card p-3 text-sm ring-1 ring-foreground/10">Saved {num.format(Number(params.saved) || 0)} change{Number(params.saved) === 1 ? "" : "s"}.</p> : null}
      {params.e ? <p className="mt-3 rounded-xl bg-card p-3 text-sm ring-1 ring-foreground/10">{params.e}</p> : null}

      {!view.error ? (
        <>
          <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Designs at 5%" value={`${num.format(view.kpi.live5)}`} sub={`${num.format(view.kpi.units5)} units · ${money(view.kpi.value5)} at ticket`} />
            <Stat label="Designs at 3%" value={`${num.format(view.kpi.live3)}`} sub={`${num.format(view.kpi.units3)} units · ${money(view.kpi.value3)} at ticket`} />
            <Stat label="Needs a decision" value={num.format(view.kpi.needs)} sub={view.kpi.needs ? "the rule says something different" : "the list matches the rule"} />
            <Stat label="Exposure at ticket" value={money(view.kpi.exposure)} sub="if every live piece sold at ticket price" />
          </section>

          <div className="mt-4">
            <NavMenu
              label="Show"
              items={BOUNTY_FILTERS.map((item) => ({
                href: `/planning/bounty?f=${item.id}`,
                label: `${item.label} · ${num.format(view.counts[item.id])}`,
                current: filter === item.id,
              }))}
            />
          </div>

          <form className="mt-3 flex flex-wrap items-end gap-2">
            <input type="hidden" name="f" value={filter} />
            <label className="text-sm">
              Design or category <input name="q" defaultValue={search} className="ml-1 rounded-md border bg-background px-2 py-1" />
            </label>
            <button type="submit" className="rounded-md border px-3 py-1 text-sm">Search</button>
          </form>

          <p className="mt-3 text-sm text-muted-foreground">{num.format(matches.length)} designs. Sorted by retail value held.</p>

          <form action={saveBountyPlan} className="mt-3">
            <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Design</TableHead>
                    <TableHead>Class</TableHead>
                    <TableHead className="text-right">Units</TableHead>
                    <TableHead className="text-right">Retail value</TableHead>
                    <TableHead className="text-right">Oldest</TableHead>
                    <TableHead>On discount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Rule says</TableHead>
                    <TableHead>On the list</TableHead>
                    <TableHead>Why</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.rows.map((row) => (
                    <TableRow key={row.design} className={row.needs ? "bg-amber-500/10" : undefined}>
                      <TableCell>
                        {row.design}
                        <span className="block text-muted-foreground">{row.desc}{row.cat ? ` · ${row.cat}` : ""}</span>
                      </TableCell>
                      <TableCell>
                        <select name={`cls:${row.design}`} defaultValue={row.cls} disabled={!view.canEdit} className="rounded-md border bg-background px-1 py-1 text-sm">
                          <option value="">— unclassified</option>
                          {view.rules.classes_allowed.map((c) => (
                            <option key={c} value={c}>{CLASS_LABEL[c] || c}</option>
                          ))}
                        </select>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {num.format(row.held)}
                        {row.sellable !== row.held ? <span className="block text-muted-foreground">{num.format(row.sellable)} sellable</span> : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{money(row.value)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.age == null ? "—" : `${num.format(row.age)} d`}
                        <span className="block text-muted-foreground">{row.band}</span>
                      </TableCell>
                      <TableCell>{row.offer || <span className="text-muted-foreground">—</span>}</TableCell>
                      <TableCell>{STATUS_LABEL[row.status]}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.reco ? `${row.reco}%` : "0%"}</TableCell>
                      <TableCell>
                        <select name={`pct:${row.design}`} defaultValue={row.livePct == null ? "" : String(row.livePct)} disabled={!view.canEdit} className="rounded-md border bg-background px-1 py-1 text-sm">
                          <option value="">— not on list</option>
                          {[0, 3, 5].map((v) => (
                            <option key={v} value={v}>{v}%</option>
                          ))}
                        </select>
                      </TableCell>
                      <TableCell className="text-sm">{row.why}</TableCell>
                    </TableRow>
                  ))}
                  {!rows.total ? (
                    <TableRow>
                      <TableCell colSpan={10} className="text-muted-foreground">Nothing in this list.</TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </div>
            {view.canEdit && rows.total ? (
              <div className="mt-3 flex items-center gap-3">
                <Button type="submit">Save this page</Button>
                <span className="text-sm text-muted-foreground">Only the changed rows are written.</span>
              </div>
            ) : null}
          </form>
          <Pager {...rows} href={(n) => pageHref("/planning/bounty", hrefQuery, n)} />
          {!view.canEdit ? <p className="mt-3 text-sm text-muted-foreground">You can read this list. Planning, the area manager or an admin changes it.</p> : null}
        </>
      ) : null}

      <p className="mt-6 text-sm">
        <Link href="/planning" className="underline">Back to Planning</Link>
      </p>
    </Shell>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{sub}</p>
    </div>
  );
}
