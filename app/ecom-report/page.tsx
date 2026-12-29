import { Info } from "@/components/info";
import { ECOM_REPORT_VIEWS, NOTICE_TEXT } from "@/lib/constants";
import type { EcomReportQuery } from "@/lib/types";
import { Suspense } from "react";
import { BlockLoading } from "@/components/block-loading";
import { FallbackNote } from "@/components/fallback-note";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ReadMore } from "@/components/read-more";
import { canOpen, requireModule } from "@/lib/access";
import { fallbackFor } from "@/lib/live/fallback-state";
import { getAppBill, getEcomExtras, getOmniSync, getSeoGsc, getSiteHealth, getSiteSpeed } from "@/lib/live/site-health-snapshot";
import type { ReactNode } from "react";
import { CampaignsView } from "./_views/campaigns";
import { CockpitView } from "./_views/cockpit";
import { OverviewView } from "./_views/overview";
import { PlanView } from "./_views/plan";
import { ReturnsView } from "./_views/returns";
import { SpendView } from "./_views/spend";
import { LinkTabs } from "@/components/link-tabs";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(n: number | null | undefined) {
  return n == null ? "—" : "Rs " + pkr.format(Math.round(n));
}
function pct(n: number | null | undefined) {
  return n == null ? "—" : `${n}%`;
}

function Missing({ name, reason }: { name: string; reason?: string | null }) {
  return <p className="text-sm text-muted-foreground">{name} is not available. {reason ?? "The live source did not answer."}</p>;
}

function KvTable({ rows }: { rows: [string, string][] }) {
  return (
    <Table>
      <TableBody>
        {rows.map(([k, v]) => (
          <TableRow key={k}>
            <TableCell className="text-muted-foreground">{k}</TableCell>
            <TableCell className="text-right tabular-nums">{v}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Panel({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  return (
    <Card className="mt-4 text-base">
      <CardContent>
        <section>
          <h3 className="text-sm font-medium">{title}</h3>
          {sub ? <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div> : null}
          <div className="mt-3">{children}</div>
        </section>
      </CardContent>
    </Card>
  );
}

async function HealthView({ email }: { email: string }) {
  const isAdmin = canOpen(email, "access");
  // six independent sources (site checks, page speed, Search Console, the app bill, Shopify extras, omni sync): read together
  const [site, speed, seo, bill, { theEdit, recon, catalog }, omni] = await Promise.all([
    getSiteHealth(),
    getSiteSpeed(),
    getSeoGsc(),
    getAppBill(),
    getEcomExtras(),
    isAdmin ? getOmniSync() : Promise.resolve(null),
  ]);

  // read after the loaders above, which set the fallback marks
  return (
    <>
      <FallbackNote text={fallbackFor("site-health")} />
      {isAdmin ? <FallbackNote text={fallbackFor("omni-sync")} /> : null}
      <p className="mt-4 text-sm text-muted-foreground"><Info label="How this works">How the site itself is doing: coverage, the reconcile, the lookbook, SEO, and sync. Each panel reads its live source.</Info></p>
      <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Live products</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{catalog ? num.format(catalog.published) : "—"}</p>
            <p className="mt-1 text-sm text-muted-foreground">{catalog ? `of ${num.format(catalog.active)} active` : "not available"}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Unpublished backlog</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{catalog ? num.format(catalog.unpublished) : "—"}</p>
            <p className="mt-1 text-sm text-muted-foreground">not on the site yet</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">The Edit · orders 30d</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{theEdit ? num.format(theEdit.orders) : "—"}</p>
            <p className="mt-1 text-sm text-muted-foreground">{theEdit ? `${money(theEdit.revenue)} revenue` : "not available"}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Reconcile gap</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{recon ? pct(recon.diff_pct) : "—"}</p>
            <p className="mt-1 text-sm text-muted-foreground">Shopify vs GTech, 30 days</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Pages up</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{site ? `${site.up}/${site.total}` : "—"}</p>
            <p className="mt-1 text-sm text-muted-foreground">{site ? `avg ${site.avg_ms}ms` : "not available"}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">SEO clicks · 28 days</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{seo ? num.format(seo.totals.clicks) : "—"}</p>
            <p className="mt-1 text-sm text-muted-foreground">{seo ? `${num.format(seo.totals.impressions)} impressions` : "not available"}</p>
          </CardContent>
        </Card>
      </section>

      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Shopify ↔ GTech reconcile · 30 days" sub={recon?.note ? <ReadMore text={recon.note} lines={2} /> : null}>
          {recon ? (
            <KvTable
              rows={[
                ["Shopify (live, gross placed)", money(recon.shopify_30d)],
                ["GTech tbl_oe_orders (actual-paid)", money(recon.gtech_30d)],
                ["Difference", `${money(recon.diff)} (${recon.diff_pct}%)`],
              ]}
            />
          ) : (
            <Missing name="Reconcile data" reason={fallbackFor("ecom-report")} />
          )}
        </Panel>
        <Panel title="The Edit · lookbook bundle sales" sub={theEdit?.note ? <ReadMore text={theEdit.note} lines={2} /> : null}>
          {theEdit && theEdit.orders > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Look</TableHead>
                  <TableHead className="text-right">Units</TableHead>
                  <TableHead className="text-right">Revenue</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {theEdit.by_look.map((l) => (
                  <TableRow key={l.look}>
                    <TableCell>{l.look}</TableCell>
                    <TableCell className="text-right">{num.format(l.units)}</TableCell>
                    <TableCell className="text-right">{money(l.revenue)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">No lookbook orders yet.</p>
          )}
        </Panel>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Site speed" sub="Google PageSpeed · mobile is the lever">
          {speed ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {(["mobile", "desktop"] as const).map((k) => {
                const v = speed[k];
                if (!v) return <div key={k}><p className="text-xs uppercase tracking-wide text-muted-foreground">{k}</p><p className="mt-1 text-sm text-muted-foreground">No data</p></div>;
                if (v.error) return <div key={k}><p className="text-xs uppercase tracking-wide text-muted-foreground">{k}</p><p className="mt-1 text-sm text-red-700">Not pulled: {v.error.slice(0, 160)}</p></div>;
                const rows = Object.entries(v)
                  .filter(([, x]) => typeof x === "number" || typeof x === "string")
                  .map(([x, y]) => [x, String(y)] as [string, string]);
                return <div key={k}><p className="text-xs uppercase tracking-wide text-muted-foreground">{k}</p><div className="mt-1"><KvTable rows={rows} /></div></div>;
              })}
            </div>
          ) : (
            <Missing name="Speed data" reason={fallbackFor("site-speed")} />
          )}
        </Panel>
        <Panel title="Site health" sub={site ? `${site.source} · ${site.refreshed_at}` : null}>
          {site ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Page</TableHead>
                  <TableHead className="text-right">Status</TableHead>
                  <TableHead className="text-right">Load</TableHead>
                  <TableHead className="text-right">Size</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {site.checks.map((c) => (
                  <TableRow key={c.path}>
                    <TableCell>{c.label}</TableCell>
                    <TableCell className={`text-right ${c.ok ? "text-emerald-700" : "text-red-700"}`}>{c.status || "ERR"}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{c.ms}ms</TableCell>
                    <TableCell className="text-right text-muted-foreground">{c.kb != null ? `${c.kb}kb` : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <Missing name="Site health" />
          )}
        </Panel>
      </div>

      <Panel title="App bill · monthly" sub="installed apps · confirm = plan price still to enter">
        {bill ? (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>App</TableHead>
                  <TableHead>Cycle</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bill.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell>
                      {i.platform}
                      {i.notes ? <div className="text-xs text-muted-foreground">{i.notes.slice(0, 140)}</div> : null}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{i.billing_cycle.replace("_", " ")}</TableCell>
                    <TableCell className="text-right">
                      {i.amount == null ? (
                        <span className="text-muted-foreground">confirm</span>
                      ) : i.amount === 0 ? (
                        "Free"
                      ) : (
                        `${i.currency} ${num.format(i.amount)}${i.billing_cycle === "annual" ? " / yr" : i.billing_cycle === "monthly" ? " / mo" : ""}`
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="mt-2 text-xs text-muted-foreground">
              {bill.filter((i) => i.amount != null).length} of {bill.length} priced. Amounts are shown in their own currency, not converted.
            </p>
          </>
        ) : (
          <Missing name="App bill" />
        )}
      </Panel>

      <Panel title="SEO · Google Search Console" sub={seo ? `${seo.window} · ${seo.note}` : null}>
        {seo?.top_queries?.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Query</TableHead>
                <TableHead className="text-right">Clicks</TableHead>
                <TableHead className="text-right">Impressions</TableHead>
                <TableHead className="text-right">CTR</TableHead>
                <TableHead className="text-right">Position</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {seo.top_queries.slice(0, 15).map((q) => (
                <TableRow key={q.q}>
                  <TableCell>{q.q}</TableCell>
                  <TableCell className="text-right">{num.format(q.clicks)}</TableCell>
                  <TableCell className="text-right">{num.format(q.impressions)}</TableCell>
                  <TableCell className="text-right">{pct(q.ctr_pct)}</TableCell>
                  <TableCell className="text-right">{q.position.toFixed(1)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <Missing name="Search Console data" reason={fallbackFor("seo-gsc")} />
        )}
      </Panel>

      {isAdmin ? (
        <Panel title="Omnichannel sync · XStak → online" sub={omni ? `${omni.source} · ${omni.refreshed_at}` : null}>
          {omni ? (
            <KvTable
              rows={[
                ["Match rate", pct(omni.match_rate_pct)],
                ["Online units (Shopify)", num.format(omni.totals.online)],
                ["Sellable after buffer (network)", num.format(omni.totals.sellable_after_buffer)],
                ["Online vs sellable", pct(omni.totals.online_vs_sellable_pct)],
                ["Real under-push SKUs", `${num.format(omni.health.real_under_push)} (${num.format(omni.health.real_under_push_units)} units)`],
                ["Thin, buffered", num.format(omni.health.thin_buffered)],
                ["Oversell risk", num.format(omni.health.oversell)],
                ["Retail-only hidden beyond buffer", omni.retail_only ? `${num.format(omni.retail_only.hidden_beyond_buffer)} SKUs` : "—"],
              ]}
            />
          ) : (
            <Missing name="Omnichannel sync" reason={fallbackFor("omni-sync")} />
          )}
        </Panel>
      ) : null}
    </>
  );
}

export default async function EcomReportPage({ searchParams }: { searchParams: Promise<EcomReportQuery> }) {
  // The e-com report is a head-office screen: it needs the ecom module, not just a sign-in.
  const email = await requireModule("ecom");
  const q = await searchParams;
  const view = ECOM_REPORT_VIEWS.some((v) => v.id === q.view) ? (q.view as string) : "plan";

  const tabs = (
    <LinkTabs
      label="E-com report views"
      items={ECOM_REPORT_VIEWS.map((v) => ({ href: v.id === "plan" ? "/ecom-report" : `/ecom-report?view=${v.id}`, label: v.label, current: view === v.id }))}
    />
  );

  // Result of the last save on this page (set by the server actions through the redirect).
  const notice = q.e ? (
    <Alert variant="error" className="mt-4 rounded-xl px-4 py-3">
      <AlertDescription className="text-inherit">{q.e}</AlertDescription>
    </Alert>
  ) : q.ok && NOTICE_TEXT[q.ok] ? (
    <Alert variant="success" className="mt-4 rounded-xl px-4 py-3">
      <AlertDescription className="text-inherit">{NOTICE_TEXT[q.ok]}</AlertDescription>
    </Alert>
  ) : null;

  let body: ReactNode;
  if (view === "health") body = <HealthView email={email} />;
  else if (view === "cockpit") body = <CockpitView profit={canOpen(email, "performance")} />;
  else if (view === "overview") body = <OverviewView q={q} base="/ecom-report?view=overview" profit={canOpen(email, "performance")} />;
  else if (view === "campaigns") body = <CampaignsView period={q.period} />;
  else if (view === "returns") body = <ReturnsView cut={q.cut} />;
  else if (view === "spend") body = <SpendView email={email} />;
  else body = <PlanView email={email} month={q.month} />;

  return (
    <Shell title="E-com report" email={email}>
      {/* The e-com pull sets the "ecom-report" mark. Campaigns shows it here; Site health shows it on its own panels. Plan, Cockpit, Returns and Spend show their own notes. */}
      <FallbackNote text={view === "campaigns" ? fallbackFor("ecom-report") : null} />
      {tabs}
      {notice}
      {/* keyed on the view: the tabs show at once, and a new view shows its own loading block */}
      <Suspense key={view} fallback={<BlockLoading label={ECOM_REPORT_VIEWS.find((v) => v.id === view)?.label || "this view"} kind="dashboard" />}>
        {body}
      </Suspense>
    </Shell>
  );
}
