import { Info } from "@/components/info";
import { MONTHLY_ERRORS, SECTION } from "@/lib/constants";
import { runMonthlyReport } from "@/lib/actions/marketing-monthly";
import { geminiConfigured } from "@/lib/api/gemini";
import { canOpen } from "@/lib/access";
import { splitBold } from "@/lib/marketing/briefing-rules";
import { monthOf, previousMonth, reportBlocks } from "@/lib/marketing/monthly-rules";
import { readMonthlyDoc } from "@/lib/live/marketing-monthly";
import { pktToday } from "@/lib/services/dates";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LinkTabs } from "@/components/link-tabs";

function Inline({ text }: { text: string }) {
  return (
    <>
      {splitBold(text).map((part, i) => (part.bold ? <strong key={i}>{part.text}</strong> : <span key={i}>{part.text}</span>))}
    </>
  );
}

/** The monthly performance report: written on demand for a finished month, then stored. Marketing module only. */
export async function MonthlyTab({ email, m, ok, error }: { email: string; m?: string; ok?: string; error?: string }) {
  if (!canOpen(email, "marketing")) {
    return (
      <Card className="mt-4">
        <CardContent>
          <p>The monthly report is not open to this login.</p>
        </CardContent>
      </Card>
    );
  }
  const doc = await readMonthlyDoc();
  const stored = Object.values(doc.reports).sort((a, b) => (a.month < b.month ? 1 : -1));
  const selected = stored.find((r) => r.month === m) ?? stored[0] ?? null;
  const lastFinished = previousMonth(monthOf(pktToday()));
  const notice = ok ? "Report written and stored." : error ? MONTHLY_ERRORS[error] ?? MONTHLY_ERRORS.failed : "";

  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground"><Info label="How this works">A written report for one finished month, from placed Shopify orders. Meta is blank for a past month, because Meta is read for the current month only. Nothing runs on a schedule; write it when you need it.</Info></p>

      {notice ? (
        <Alert variant={ok ? "success" : "error"} className="mt-4">
          <AlertDescription className="text-inherit">{notice}</AlertDescription>
        </Alert>
      ) : null}

      {geminiConfigured() ? (
        <form action={runMonthlyReport} className="mt-4">
          <Card>
            <CardContent className="flex flex-wrap items-end gap-3">
              <Label className="grid justify-items-start gap-1 leading-normal font-normal">
                <span className="text-muted-foreground">Month</span>
                <Input type="month" name="month" defaultValue={lastFinished} max={lastFinished} className="w-auto" />
              </Label>
              <Button type="submit">Write report</Button>
              <span className="text-muted-foreground">Writing again replaces the stored report for that month.</span>
            </CardContent>
          </Card>
        </form>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">{MONTHLY_ERRORS["missing-key"]}</p>
      )}

      <h2 className={SECTION}>Stored reports</h2>
      {stored.length ? (
        <LinkTabs
          label="Stored reports"
          className="mt-2"
          items={stored.map((r) => ({ href: `/marketing?view=monthly&m=${r.month}`, label: r.label, current: selected?.month === r.month }))}
        />
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">No report is stored yet.</p>
      )}

      {selected ? (
        <article className="mt-4">
          <Card>
            <CardContent className="leading-relaxed">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                {selected.label} · written {new Date(selected.generated_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} PKT
              </p>
              <div className="mt-3 space-y-3">
                {reportBlocks(selected.text).map((block, i) => {
                  if (block.kind === "h1") return <h2 key={i} className="text-lg font-semibold"><Inline text={block.text} /></h2>;
                  if (block.kind === "h2") return <h3 key={i} className="text-base font-semibold"><Inline text={block.text} /></h3>;
                  if (block.kind === "h3") return <h4 key={i} className="text-sm font-semibold"><Inline text={block.text} /></h4>;
                  if (block.kind === "li") return <p key={i} className="pl-4"><span aria-hidden>• </span><Inline text={block.text} /></p>;
                  if (block.kind === "table")
                    return (
                      <Card key={i} className="mt-2 py-0">
                        <CardContent className="px-0">
                          <Table>
                            <TableHeader>
                              <TableRow>{block.header.map((h, j) => <TableHead key={j} className="h-auto py-2 whitespace-normal">{h}</TableHead>)}</TableRow>
                            </TableHeader>
                            <TableBody>
                              {block.rows.map((row, r) => (
                                <TableRow key={r}>
                                  {row.map((c, j) => <TableCell key={j} className="py-2 tabular-nums"><Inline text={c} /></TableCell>)}
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </CardContent>
                      </Card>
                    );
                  return <p key={i}><Inline text={block.text} /></p>;
                })}
              </div>
            </CardContent>
          </Card>
        </article>
      ) : null}
    </>
  );
}
