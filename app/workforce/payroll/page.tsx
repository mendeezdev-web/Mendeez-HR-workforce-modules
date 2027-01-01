import Link from "next/link";
import { WF_PAY_STATUSES, WF_PAY_STATUS_LABEL } from "@/lib/constants";
import type { WfPayStatus } from "@/lib/types";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Empty, Notice, PayPill, PersonCell, Pill, Stat, StatGrid, TableCard, count, dayText, monthText, rs } from "@/components/workforce/ui";
import { setPayStatusAction, startPayrunAction } from "@/lib/actions/workforce";
import { requireModule } from "@/lib/access";
import { payslip, standingItems } from "@/lib/hr/pay";
import { pktToday } from "@/lib/hr/leave";
import { listHrCycles } from "@/lib/live/hr";
import { getPayDoc, getRecurring } from "@/lib/live/hr-docs";
import { cycleEmployees } from "@/lib/live/hr-people";
import { getPayrun } from "@/lib/live/workforce";
import { runsWorkforce, seesWorkforcePay } from "@/lib/workforce/access";

export const dynamic = "force-dynamic";

type Search = { e?: string; ok?: string; period?: string; status?: string; dept?: string; q?: string; page?: string };

export default async function PayrollPage({ searchParams }: { searchParams: Promise<Search> }) {
  const email = await requireModule("workforce");
  const q = await searchParams;
  const seesPay = seesWorkforcePay(email);
  const mayRun = runsWorkforce(email);
  const cycles = await listHrCycles().catch(() => null);
  const period = cycles?.find((c) => c.period === q.period)?.period || cycles?.[0]?.period || "";
  const [employees, payDoc, standing, payrun] = period ? await Promise.all([cycleEmployees(period), getPayDoc(period), getRecurring(), getPayrun(period)]) : [[], null, null, null];
  const started = !!payrun && Object.keys(payrun.rows).length > 0;
  const lines = employees.map((e) => {
    const id = String(e.id).trim();
    const slip = payslip(period, id, { gross: e.gross, net: e.net, penalty: e.penalty, loan: e.loan, advance: e.advance, ot_amount: e.ot_amount }, payDoc?.items || [], standing ? standingItems(standing, id, period) : []);
    const status: WfPayStatus | "" = payrun?.rows[id]?.status || "";
    return { e, id, slip, status, paidOn: payrun?.rows[id]?.paid_on || "", fileCuts: e.penalty + e.loan + e.advance };
  });
  const depts = [...new Set(employees.map((e) => e.department).filter(Boolean))].sort();
  const find = (q.q || "").trim().toLowerCase();
  const shown = lines.filter((l) => (!q.status || (q.status === "none" ? !l.status : l.status === q.status)) && (!q.dept || l.e.department === q.dept) && (!find || l.e.name.toLowerCase().includes(find) || l.id.toLowerCase().includes(find)));
  const page = slicePage(shown, readPage(q.page));
  const keep = { period: q.period, status: q.status, dept: q.dept, q: q.q };
  const sum = (f: (l: (typeof lines)[number]) => number) => lines.reduce((s, l) => s + f(l), 0);
  const n = (s: WfPayStatus) => lines.filter((l) => l.status === s).length;
  const today = pktToday();

  return (
    <Shell
      title="Payroll"
      email={email}
      info={<>Each month&apos;s pay by person, and whether it has been paid. The amounts are the payroll file&apos;s, with the added pay and cuts from HR, Pay items. This page adds the payment status and date; the file itself is uploaded and corrected on HR. An employee sees only their own pay, on My profile.</>}
    >
      <Notice e={q.e} ok={q.ok} />
      {!cycles ? (
        <Alert variant="warning" className="mb-4">
          <AlertDescription className="text-inherit">The payroll months could not be read just now. Reload in a minute.</AlertDescription>
        </Alert>
      ) : null}
      {!seesPay ? (
        <Alert className="mb-4">
          <AlertDescription>Pay amounts are shown to HR, finance and the owner only. You see who is on the payroll month and whether they are paid.</AlertDescription>
        </Alert>
      ) : null}

      {cycles?.length ? (
        <form method="get" className="flex flex-wrap items-center gap-2">
          <NativeSelect name="period" defaultValue={period} aria-label="Payroll month" className="w-48">
            {cycles.slice(0, 36).map((c) => <NativeSelectOption key={c.period} value={c.period}>{monthText(c.period)}</NativeSelectOption>)}
          </NativeSelect>
          <Input name="q" defaultValue={q.q} placeholder="Name or ID" aria-label="Search people" className="w-44" />
          <NativeSelect name="dept" defaultValue={q.dept || ""} aria-label="Department" className="w-44">
            <NativeSelectOption value="">All departments</NativeSelectOption>
            {depts.map((d) => <NativeSelectOption key={d} value={d}>{d}</NativeSelectOption>)}
          </NativeSelect>
          <NativeSelect name="status" defaultValue={q.status || ""} aria-label="Payment status" className="w-40">
            <NativeSelectOption value="">Any status</NativeSelectOption>
            {WF_PAY_STATUSES.map((s) => <NativeSelectOption key={s} value={s}>{WF_PAY_STATUS_LABEL[s]}</NativeSelectOption>)}
            <NativeSelectOption value="none">No status yet</NativeSelectOption>
          </NativeSelect>
          <Button type="submit" variant="outline">Show</Button>
          {seesPay && period ? <Link href={`/workforce/reports/export?kind=payroll&month=${period}`} prefetch={false} className="ml-auto text-sm underline underline-offset-4">Download this month (CSV)</Link> : null}
        </form>
      ) : null}

      {period ? (
        <>
          <StatGrid className="mt-4">
            <Stat label="People paid this month" value={count(lines.length)} sub={monthText(period)} />
            {seesPay ? <Stat label="Gross" value={rs(sum((l) => l.e.gross))} /> : null}
            {seesPay ? <Stat label="Added pay and overtime" value={rs(sum((l) => l.slip.add_total + l.e.ot_amount))} sub="Allowances, bonuses, overtime" /> : null}
            {seesPay ? <Stat label="Deductions" value={rs(sum((l) => l.fileCuts + l.slip.cut_total))} sub="Penalties, loans, advances, cuts" /> : null}
            {seesPay ? <Stat label="Net to pay" value={rs(sum((l) => l.slip.net ?? 0))} /> : null}
            <Stat label="Paid" value={started ? `${n("paid")} of ${lines.length}` : "Not started"} sub={started ? `${n("processing")} processing, ${lines.length - n("paid") - n("processing")} pending` : "No status sheet for this month"} tone={started && n("paid") === lines.length ? "good" : "plain"} />
          </StatGrid>

          {mayRun && !started && lines.length ? (
            <Card className="mt-4">
              <CardContent className="flex flex-wrap items-center gap-3">
                <p className="min-w-0 flex-1 basis-72">No payment status is kept for {monthText(period)} yet. Start the sheet to mark everyone on the file as Pending, then tick people as they are paid.</p>
                <form action={startPayrunAction}>
                  <input type="hidden" name="period" value={period} />
                  <Button type="submit">Start the status sheet</Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {mayRun && lines.length ? (
            <form id="pay-status" action={setPayStatusAction} className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-muted/50 p-3 ring-1 ring-foreground/10">
              <input type="hidden" name="period" value={period} />
              <span className="text-sm">Set the ticked people to</span>
              <NativeSelect name="status" defaultValue="paid" aria-label="New status" className="w-36 bg-card">
                {WF_PAY_STATUSES.map((s) => <NativeSelectOption key={s} value={s}>{WF_PAY_STATUS_LABEL[s]}</NativeSelectOption>)}
              </NativeSelect>
              <span className="text-sm">paid on</span>
              <Input name="paid_on" type="date" defaultValue={today} max={today} aria-label="Day paid" className="w-40 bg-card" />
              <Button type="submit">Save status</Button>
              <span className="text-xs text-muted-foreground">A person newly marked Paid gets an alert. It holds no amount.</span>
            </form>
          ) : null}

          {page.total ? (
            <TableCard className="mt-3">
              <Table>
                <TableHeader>
                  <TableRow>
                    {mayRun ? <TableHead className="w-8" /> : null}
                    <TableHead>Employee</TableHead>
                    <TableHead>Department</TableHead>
                    {seesPay ? <TableHead className="text-right">Gross</TableHead> : null}
                    {seesPay ? <TableHead className="text-right">Overtime</TableHead> : null}
                    {seesPay ? <TableHead className="text-right">Added pay</TableHead> : null}
                    {seesPay ? <TableHead className="text-right">Deductions</TableHead> : null}
                    {seesPay ? <TableHead className="text-right">Net</TableHead> : null}
                    <TableHead>Status</TableHead>
                    <TableHead>Paid on</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {page.rows.map((l) => (
                    <TableRow key={l.id}>
                      {mayRun ? <TableCell><Checkbox name="ids" value={l.id} form="pay-status" aria-label={`Pick ${l.e.name}`} /></TableCell> : null}
                      <TableCell><PersonCell name={l.e.name} sub={`ID ${l.id}${l.e.designation ? `, ${l.e.designation}` : ""}`} href={`/workforce/employees/${encodeURIComponent(l.id)}${seesPay ? "?tab=pay" : ""}`} /></TableCell>
                      <TableCell className="text-muted-foreground">{l.e.department || "–"}</TableCell>
                      {seesPay ? <TableCell className="text-right tabular-nums">{rs(l.e.gross)}</TableCell> : null}
                      {seesPay ? <TableCell className="text-right tabular-nums">{l.e.ot_amount ? rs(l.e.ot_amount) : "–"}</TableCell> : null}
                      {seesPay ? <TableCell className="text-right tabular-nums" title={l.slip.adds.map((i) => `${i.type} ${i.amount}`).join(", ")}>{l.slip.add_total ? rs(l.slip.add_total) : "–"}</TableCell> : null}
                      {seesPay ? <TableCell className="text-right tabular-nums" title={l.slip.cuts.map((i) => `${i.type} ${i.amount}`).join(", ")}>{l.fileCuts + l.slip.cut_total ? rs(l.fileCuts + l.slip.cut_total) : "–"}</TableCell> : null}
                      {seesPay ? <TableCell className="text-right font-medium tabular-nums">{rs(l.slip.net)}</TableCell> : null}
                      <TableCell>{l.status ? <PayPill status={l.status} /> : <Pill tone="muted">No status</Pill>}</TableCell>
                      <TableCell className="tabular-nums">{l.paidOn ? dayText(l.paidOn) : "–"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableCard>
          ) : (
            <Empty title={lines.length ? "Nobody matches these filters" : "Nobody is on this payroll month"} className="mt-4" />
          )}
          <Pager {...page} href={(n2) => pageHref("/workforce/payroll", keep, n2)} />
          {seesPay ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Gross, overtime and net are the payroll file&apos;s. Added pay is the allowances and bonuses on HR, Pay items. Deductions are the file&apos;s penalties, loan and advance, with the cuts on Pay items. Net is the file&apos;s net, plus added pay, minus those cuts.
              Marking a person Paid records that the salary was sent; the app does not move money.
            </p>
          ) : null}
        </>
      ) : cycles ? (
        <Empty title="No payroll month is stored yet" className="mt-4">Upload a payroll file on HR. Its people and amounts show here, and you can then mark who is paid.</Empty>
      ) : null}
    </Shell>
  );
}
