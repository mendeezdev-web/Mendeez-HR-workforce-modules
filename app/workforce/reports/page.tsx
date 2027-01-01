import Link from "next/link";
import { LinkTabs } from "@/components/link-tabs";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Empty, TableCard, monthText } from "@/components/workforce/ui";
import { requireModule } from "@/lib/access";
import { pktToday } from "@/lib/hr/leave";
import { attendanceReport, payrollReport, performanceReport, REPORT_KINDS, type Report } from "@/lib/live/workforce-reports";
import { seesWorkforcePay } from "@/lib/workforce/access";
import { monthsBack } from "@/lib/workforce/performance";

export const dynamic = "force-dynamic";

type Search = { kind?: string; month?: string; page?: string };
const LABEL: Record<(typeof REPORT_KINDS)[number], string> = { attendance: "Attendance", performance: "Performance", payroll: "Payroll" };

function requestTime() {
  return Date.now();
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const email = await requireModule("workforce");
  const q = await searchParams;
  const now = requestTime();
  const months = monthsBack(pktToday(now).slice(0, 7), 12);
  const month = months.includes(q.month || "") ? q.month! : months[months.length - 1];
  const seesPay = seesWorkforcePay(email);
  const kind = REPORT_KINDS.find((k) => k === q.kind) || "attendance";
  let report: Report | null = null;
  try {
    report = kind === "attendance" ? await attendanceReport(month, now) : kind === "performance" ? await performanceReport(month, now) : await payrollReport(month, seesPay);
  } catch {
    report = null;
  }
  const page = slicePage(report?.rows || [], readPage(q.page));
  const keep = { kind: q.kind, month: q.month };
  const numeric = (v: string | number) => typeof v === "number";

  return (
    <Shell title="Reports" email={email} info={<>One month of attendance, performance or payroll for everyone, on the screen and as a file for Excel. The file holds exactly the rows shown here.</>}>
      <LinkTabs label="Report" className="mt-0" items={REPORT_KINDS.map((k) => ({ href: pageHref("/workforce/reports", { kind: k === "attendance" ? undefined : k, month: q.month }, 1), label: LABEL[k], current: k === kind }))} />
      <form method="get" className="mt-4 flex flex-wrap items-center gap-2">
        {kind !== "attendance" ? <input type="hidden" name="kind" value={kind} /> : null}
        <NativeSelect name="month" defaultValue={month} aria-label="Month" className="w-44">
          {[...months].reverse().map((m) => <NativeSelectOption key={m} value={m}>{monthText(m)}</NativeSelectOption>)}
        </NativeSelect>
        <Button type="submit" variant="outline">Show</Button>
        {report?.rows.length && (kind !== "payroll" || seesPay) ? (
          <Link href={`/workforce/reports/export?kind=${kind}&month=${month}`} prefetch={false} className={buttonVariants({ className: "ml-auto" })}>Download as CSV</Link>
        ) : null}
      </form>
      {kind === "payroll" && !seesPay ? (
        <Alert className="mt-4">
          <AlertDescription>Pay amounts and the payroll file are for HR, finance and the owner only. You see who is paid.</AlertDescription>
        </Alert>
      ) : null}

      {!report ? (
        <Empty title="The report could not be built just now" className="mt-4">Reload in a minute.</Empty>
      ) : page.total ? (
        <>
          <TableCard className="mt-4">
            <Table>
              <TableHeader>
                <TableRow>
                  {report.columns.map((c, i) => <TableHead key={c} className={report.rows[0] && numeric(report.rows[0][i]) ? "text-right" : ""}>{c}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.rows.map((row) => (
                  <TableRow key={String(row[0])}>
                    {row.map((v, i) => <TableCell key={i} className={numeric(v) ? "text-right tabular-nums" : i === 1 ? "font-medium" : "text-muted-foreground"}>{numeric(v) ? (v as number).toLocaleString("en-PK") : v || "–"}</TableCell>)}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableCard>
          <Pager {...page} href={(n) => pageHref("/workforce/reports", keep, n)} />
        </>
      ) : (
        <Empty title={`Nothing to report for ${monthText(month)}`} className="mt-4">{kind === "payroll" ? "No payroll file is stored for that month." : "Nobody is on the staff list."}</Empty>
      )}
      {report ? <p className="mt-3 text-xs text-muted-foreground">{report.title}, {monthText(month)}. {report.note}</p> : null}
    </Shell>
  );
}
