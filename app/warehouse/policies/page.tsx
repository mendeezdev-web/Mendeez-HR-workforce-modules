import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { getWarehousePolicies } from "@/lib/live/warehouse-policies";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");

function when(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function tone(status: string) {
  if (status === "approved") return "text-emerald-700";
  if (status === "needs_input") return "text-red-700";
  return "text-amber-700";
}

export default async function WarehousePoliciesPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const email = await requireModule("warehouse");
  const raw = await searchParams;
  const data = await getWarehousePolicies();
  const rows = slicePage(data.policies, readPage(raw.page));

  return (
    <Shell title="Warehouse policies" email={email}>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`The rules this desk runs on. A blank is a question the written rule still needs. Answering it, or proposing a change, still happens on the current dashboard. Nothing on this page changes a rule.${data.updated ? ` Last updated ${when(data.updated)}.` : ""}`}
      />
      {data.error ? (
        <Card className="mt-4">
          <CardContent>{data.error}</CardContent>
        </Card>
      ) : null}
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Live and binding</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.live)}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Rules</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.total)}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Blanks still open</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.blanks)}</p></CardContent></Card>
      </div>
      <div className="mt-4 flex flex-col gap-3">
        {rows.rows.map((row) => (
          <article key={row.id}>
            <Card>
              <CardContent>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-base font-medium">{row.title}</h2>
                  <p className={`text-sm ${tone(row.status)}`}>{row.label}</p>
                </div>
                <p className="text-sm text-muted-foreground">{row.id}{row.version ? ` · version ${row.version}` : ""}</p>
                {row.rule ? <ReadMore className="mt-2 text-sm" lines={3} text={row.rule} /> : <p className="mt-2 text-sm text-muted-foreground">No rule written yet.</p>}
                {row.chosen ? <ReadMore className="mt-2 text-sm" lines={2} text={row.chosen} /> : null}
                {row.options.length ? <p className="mt-1 text-sm text-muted-foreground">{row.options.map((option) => `${option.key} — ${option.title}${option.chosen ? " · chosen" : ""}`).join(" · ")}</p> : null}
                {row.why ? <ReadMore className="mt-2 text-sm text-muted-foreground" lines={2} text={row.why} /> : null}
                {row.evidence.length ? <ul className="mt-2 list-disc pl-5 text-sm text-muted-foreground">{row.evidence.map((line) => <li key={line}><ReadMore text={line} lines={2} /></li>)}</ul> : null}
                {row.lines.length ? <div className="mt-3 flex flex-col gap-2 text-sm">{row.lines.map((line, index) => <ReadMore key={`${row.id}-${index}`} text={line} lines={2} />)}</div> : null}
                {row.gaps.length ? (
                  <div className="mt-3 flex flex-col gap-2">
                    {row.gaps.map((gap) => (
                      <Alert key={gap.field} variant="warning">
                        <AlertDescription className="text-inherit">
                          <p className="font-medium">{gap.field}</p>
                          {gap.prompt ? <ReadMore className="mt-1 text-muted-foreground" lines={2} text={gap.prompt} /> : null}
                        </AlertDescription>
                      </Alert>
                    ))}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </article>
        ))}
        {!rows.total ? (
          <Card>
            <CardContent className="text-muted-foreground">No warehouse rules on file.</CardContent>
          </Card>
        ) : null}
      </div>
      <Pager {...rows} href={(n) => pageHref("/warehouse/policies", {}, n)} />
    </Shell>
  );
}
