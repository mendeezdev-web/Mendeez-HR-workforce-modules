import type { BoardPlan } from "@/lib/types";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BOARD_PLAN_ERRORS, BOARD_PLAN_KEY } from "@/lib/constants";
import { requireModule } from "@/lib/access";
import { saveBoardPlan } from "@/lib/actions/board-plan";
import { pakistanNow } from "@/lib/cron/promote-month";
import { readAppConfigRow } from "@/lib/live/app-config";
import { holdsPower } from "@/lib/powers";
import { boardMonths } from "@/lib/projection/board";
import { monthLabel } from "@/lib/projection/engine";
import { FinanceNav } from "../_nav";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function errorText(code: string | undefined) {
  if (!code) return "";
  const month = /^amount:(\d{4}-\d{2})$/.exec(code)?.[1];
  if (month) return `The total for ${monthLabel(month)} must be the full amount in rupees, for example 30,000,000. Nothing was saved.`;
  return BOARD_PLAN_ERRORS[code] ?? "";
}

// One company total a month, typed by the finance head. The CEO's targets page splits it over the shops and Online.
export default async function CompanyTargetPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const may = holdsPower(email, "finance_head");
  const error = errorText(q.e);
  let row: { value: BoardPlan; updated_at: string } | null = null;
  let unread = false;
  try {
    row = await readAppConfigRow<BoardPlan>(BOARD_PLAN_KEY);
  } catch {
    unread = true;
  }

  return (
    <Shell title="Finance: company target" email={email}>
      <FinanceNav active="company-target" />
      <p className="mt-4 max-w-3xl text-sm text-muted-foreground">
        One total a month for the whole company: all shops and online together. Use sales after returns, with GST, as the till counts them. The app splits the total over the shops for Ata to see. It changes no target and no pay: only Ata approves targets.
      </p>
      {q.ok ? <Alert variant="success" className="mt-4"><AlertDescription className="text-inherit">Saved. Ata sees the split on Sales targets.</AlertDescription></Alert> : null}
      {error ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">{error}</AlertDescription></Alert> : null}
      {unread ? (
        <Alert variant="warning" className="mt-4"><AlertDescription className="text-inherit">The totals could not be read, so the form is not shown. Reload in a minute.</AlertDescription></Alert>
      ) : (
        <form action={saveBoardPlan} className="mt-4 grid max-w-3xl gap-4">
          <input type="hidden" name="seen" value={row?.updated_at ?? ""} />
          <Card className="py-0">
            <CardContent className="px-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Month</TableHead>
                    <TableHead>Company total (Rs)</TableHead>
                    <TableHead>Entered</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {boardMonths(pakistanNow(new Date()).month).map((month) => {
                    const saved = row?.value.months?.[month];
                    return (
                      <TableRow key={month}>
                        <TableCell>{monthLabel(month)}</TableCell>
                        <TableCell>
                          {may ? (
                            <Input name={`total.${month}`} inputMode="numeric" defaultValue={saved ? num.format(saved.total) : ""} aria-label={`Company total for ${monthLabel(month)}`} className="w-44" />
                          ) : saved ? num.format(saved.total) : "—"}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{saved ? `${saved.by}, ${saved.at}` : "Not entered"}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          {may ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit">Save totals</Button>
              <span className="text-sm text-muted-foreground">Leave a month blank if there is no total yet.</span>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Only Shoaib enters these.</p>
          )}
        </form>
      )}
    </Shell>
  );
}
