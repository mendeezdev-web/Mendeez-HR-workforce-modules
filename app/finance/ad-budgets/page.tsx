import type { AdSpendRow, BillingItem, EcomTargets } from "@/lib/types";
import { Info } from "@/components/info";
import { Shell } from "@/components/shell";
import { TargetField } from "@/components/target-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BILLING_KEY, ECOM_TARGETS_KEY } from "@/lib/constants";
import { requireModule } from "@/lib/access";
import { saveAdBudgetsAction, saveToolBudgetAction } from "@/lib/actions/ad-budgets";
import { budgetFields, maySetAdBudgets } from "@/lib/ad-budgets";
import { fieldName, valueAt } from "@/lib/ecom-targets-form";
import { adSpendRows, budgetHistory } from "@/lib/live/ad-spend";
import { readAppConfigRow } from "@/lib/live/app-config";
import { toolRows } from "@/lib/live/ecom-spend";
import { pktToday } from "@/lib/services/dates";
import { FinanceNav } from "../_nav";

export const dynamic = "force-dynamic";

const pkr = (n: number | null | undefined) => (n == null ? "—" : `Rs ${new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 }).format(n)}`);
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

// The ad budgets: Ata and finance set them here. The e-com team enters the spend on the e-com report's Spend tab.
export default async function AdBudgetsPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const month = pktToday().slice(0, 7);
  const may = maySetAdBudgets(email);
  let row: { value: EcomTargets; updated_at: string; updated_by: string | null } | null = null;
  let spend: AdSpendRow[] | null = null;
  let tools: BillingItem[] = [];
  try {
    const [targets, rows, billing] = await Promise.all([readAppConfigRow<EcomTargets>(ECOM_TARGETS_KEY), adSpendRows(month), readAppConfigRow<{ items?: BillingItem[] }>(BILLING_KEY)]);
    row = targets;
    spend = rows.rows;
    tools = toolRows(billing?.value.items ?? [], month).paid;
  } catch {
    row = null;
  }
  const history = await budgetHistory();
  const groups = [
    { title: "This month", fields: budgetFields.filter((f) => f.path[0] === "spend_target_pkr") },
    { title: "Share of each channel (must add up to 100)", fields: budgetFields.filter((f) => f.path[0] === "channel_split_pct") },
    { title: `Next month${row && valueAt(row.value, ["next_month", "month"]) ? ` (from ${valueAt(row.value, ["next_month", "month"])})` : ""}`, fields: budgetFields.filter((f) => f.path[0] === "next_month") },
  ];

  return (
    <Shell title="Finance: ad budgets" email={email} info={<>Ata and finance set the budgets here. The e-com team enters what was really spent, on the e-com report under Spend &amp; budgets. Every budget change is kept below.</>}>
      <FinanceNav active="ad-budgets" />
      {q.ok ? <Alert variant="success" className="mt-4"><AlertDescription className="text-inherit">Saved.</AlertDescription></Alert> : null}
      {q.e ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">{q.e}</AlertDescription></Alert> : null}

      {!row || !spend ? (
        <Alert variant="warning" className="mt-4"><AlertDescription className="text-inherit">The budgets could not be read, so the form is not shown and nothing can be overwritten.</AlertDescription></Alert>
      ) : (
        <>
          <Card className="mt-4 py-0">
            <CardContent className="px-0">
              <Table>
                <TableHeader><TableRow><TableHead>{month}</TableHead><TableHead className="text-right">Budget</TableHead><TableHead className="text-right">Spent, typed by e-com</TableHead><TableHead className="text-right">Left</TableHead></TableRow></TableHeader>
                <TableBody>
                  {spend.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{r.label}</TableCell>
                      <TableCell className="text-right tabular-nums">{pkr(r.budget)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pkr(r.actual?.amount_pkr)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pkr(r.budget != null && r.actual ? r.budget - r.actual.amount_pkr : null)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <form action={saveAdBudgetsAction} className="mt-4 grid gap-4">
            <input type="hidden" name="seen" value={row.updated_at} />
            {groups.map((g) => (
              <Card key={g.title}>
                <CardContent>
                  <fieldset className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <legend className="mb-3 text-sm font-medium">{g.title}</legend>
                    {g.fields.map((f) => <TargetField key={fieldName(f)} field={f} value={valueAt(row!.value, f.path)} disabled={!may} />)}
                  </fieldset>
                </CardContent>
              </Card>
            ))}
            {may ? <div><Button type="submit">Save budgets</Button></div> : <p className="text-sm text-muted-foreground">Only Ata and finance change these.</p>}
          </form>

          {tools.length ? (
            <section className="mt-8">
              <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Tools and subscriptions, budget a month</h2>
              <Card className="mt-2">
                <CardContent className="divide-y divide-foreground/10">
                  {tools.map((t) => (
                    <form key={t.id} action={saveToolBudgetAction} className="flex flex-wrap items-center gap-2 py-2">
                      <input type="hidden" name="id" value={t.id} />
                      <span className="min-w-[180px] flex-1 text-sm">{t.platform}</span>
                      <Input name="budget" type="number" min="0" step="1" defaultValue={t.budget_pkr ?? ""} placeholder="Rs" aria-label={`Budget of ${t.platform}`} disabled={!may} className="w-32 text-right tabular-nums" />
                      {may ? <Button type="submit" variant="outline">Save</Button> : null}
                    </form>
                  ))}
                </CardContent>
              </Card>
            </section>
          ) : null}

          <section className="mt-8">
            <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Budget changes <Info>Who changed an ad budget, when, and from what to what.</Info></h2>
            {!history ? (
              <p className="mt-2 text-sm text-amber-700">The history could not be read. If it is not set up, run scripts/sql/security-logs.sql once in Supabase.</p>
            ) : history.length ? (
              <Card className="mt-2">
                <CardContent className="grid gap-3 text-sm">
                  {history.map((h) => (
                    <div key={h.id}>
                      <p className="text-muted-foreground">{when(h.at)} by {h.by}</p>
                      {h.changes.map((c) => <p key={c}>{c}</p>)}
                    </div>
                  ))}
                </CardContent>
              </Card>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No change yet.</p>
            )}
          </section>
        </>
      )}
    </Shell>
  );
}
