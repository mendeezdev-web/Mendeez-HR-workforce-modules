// One person's HR record, for HR (hr, owner, techmaster): pay and pay items, leave and balances, attendance, HR file,
// and feedback for the CEO (written here, readable by the CEO only). Finance opens the Pay tab only, to read. Reached from HR > Workforce, Payroll and the
// month sheet, by the payroll employee ID.
import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { LinkTabs } from "@/components/link-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { HrPayItem } from "@/lib/types";
import { Tiles } from "@/components/user-activity";
import { BalanceCards, EmployeeList, Flash, LeaveForm, LeaveTable, box, dayText, monthText, rs, stateText, stateTone } from "@/components/hr/people-ui";
import { addFeedbackAction, addIncrementAction, addPayItemAction, applyPolicyCutsAction, clearMarkAction, deletePayItemAction, grantLeaveAction, linkEmployeeAction, markAttendanceAction, saveHrFileAction } from "@/lib/actions/hr-people";
import { directory, requireModule } from "@/lib/access";
import { HR_ADD_TYPES, HR_ATT_STATUSES, HR_CUT_TYPES, HR_FEEDBACK_KINDS } from "@/lib/constants";
import { balances, pktToday } from "@/lib/hr/leave";
import { loanState, payslip, standingItems } from "@/lib/hr/pay";
import { hrFullAccess, hrPayReader } from "@/lib/live/hr";
import { hrRecords } from "@/lib/live/hr-changes";
import { getAttDoc, getFiles, getLeaveDoc, getPayDoc, getPolicy, getRecurring } from "@/lib/live/hr-docs";
import { feedbackFor, isCeo } from "@/lib/live/hr-feedback";
import { computeMonth, employeeOf } from "@/lib/live/hr-people";
import { myPay } from "@/lib/live/my-pay";
import { userKey } from "@/lib/services/auth";
import { attendanceOfEmployee } from "@/lib/services/staff-attendance";
import { emailOfEmployee } from "@/lib/services/staff-logins";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "pay", label: "Pay" },
  { id: "leave", label: "Leave" },
  { id: "attendance", label: "Attendance" },
  { id: "file", label: "HR file" },
  { id: "feedback", label: "Feedback" },
] as const;

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" });

export default async function PersonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; period?: string; month?: string; year?: string; e?: string; ok?: string }> }) {
  const viewer = await requireModule("hr");
  const full = hrFullAccess(viewer);
  if (!full && !hrPayReader(viewer)) notFound();
  const tabs = full ? TABS : TABS.filter((t) => t.id === "pay");
  const id = decodeURIComponent((await params).id).trim();
  const sp = await searchParams;
  const emp = await employeeOf(id);
  if (!emp) notFound();
  const { e: x } = emp;
  const tab: string = tabs.find((t) => t.id === sp.tab)?.id || tabs[0].id;
  const today = pktToday();
  const base = `/hr/person/${encodeURIComponent(id)}`;
  const ceo = isCeo(viewer);

  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) && sp.month <= today.slice(0, 7) ? sp.month : today.slice(0, 7);
  const year = sp.year && /^\d{4}$/.test(sp.year) ? sp.year : today.slice(0, 4);

  const [policy, pay, loginEmail, files] = await Promise.all([getPolicy(), myPay(id), emailOfEmployee(id), getFiles()]);
  const file = files[id] || {};
  const cycles = pay.ok ? pay.rows : [];
  const period = sp.period && /^\d{4}-\d{2}$/.test(sp.period) ? sp.period : cycles[0]?.period || today.slice(0, 7);
  const fileRow = cycles.find((c) => c.period === period)?.e;
  const user = directory().find((p) => p.email === loginEmail);

  return (
    <Shell title={x.name} email={viewer} info={<>One person&apos;s HR record. Pay items, leave and attendance feed the payslip and the pay cuts; bank details stay on HR &gt; Payroll. Feedback is for the CEO only.</>}>
      <p className="text-sm"><Link href={full ? "/hr?tab=workforce" : "/hr?tab=payroll"} className="text-muted-foreground hover:underline">← {full ? "Workforce" : "Payroll"}</Link></p>
      <Flash e={sp.e} ok={sp.ok} className="mt-3" />
      <section className={cn(box, "mt-3 flex flex-wrap items-center justify-between gap-3 p-4")}>
        <div>
          <p className="text-lg font-semibold">{x.name} <span className="text-sm font-normal text-muted-foreground">{id}</span></p>
          <p className="text-sm text-muted-foreground">{[x.designation, x.branch, x.department].filter(Boolean).join(" · ")}{x.doj ? ` · joined ${x.doj}` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {emp.left ? <Badge variant="destructive">Left the company</Badge> : null}
          {!full ? null : user ? <Link href={`/users/${userKey(user.email)}`} className="underline">Login: {user.name || user.email}</Link> : <Badge variant="outline">No login linked</Badge>}
        </div>
      </section>

      <LinkTabs label="Person sections" items={tabs.map((t) => ({ href: `${base}?tab=${t.id}`, label: t.label, current: t.id === tab }))} />
      <EmployeeList employees={[x]} />

      {tab === "overview" ? <Overview id={id} x={x} policy={policy} year={year} month={month} today={today} period={period} fileRow={fileRow} /> : null}
      {tab === "pay" ? <PayTab id={id} period={period} cycles={cycles.map((c) => c.period)} fileRow={fileRow} back={`${base}?tab=pay&period=${period}`} canEdit={full} /> : null}
      {tab === "leave" ? <LeaveTab id={id} x={x} policy={policy} year={year} base={base} /> : null}
      {tab === "attendance" ? <AttendanceTab id={id} month={month} today={today} base={base} /> : null}
      {tab === "file" ? <FileTab id={id} file={file} users={directory().filter((p) => p.active)} loginEmail={loginEmail} gross={x.gross} base={base} /> : null}
      {tab === "feedback" ? <FeedbackTab id={id} viewer={viewer} ceo={ceo} base={base} /> : null}
    </Shell>
  );
}

type Emp = NonNullable<Awaited<ReturnType<typeof employeeOf>>>["e"];

async function Overview({ id, x, policy, year, month, today, period, fileRow }: { id: string; x: Emp; policy: Awaited<ReturnType<typeof getPolicy>>; year: string; month: string; today: string; period: string; fileRow?: Emp }) {
  const [doc, m, pay, standing] = await Promise.all([getLeaveDoc(year), computeMonth(month, [id]), getPayDoc(period), getRecurring()]);
  const bal = balances(doc, id, Number(year), x.doj, policy);
  const a = m.rows[0]?.att;
  const slip = payslip(period, id, fileRow ? { gross: fileRow.gross, net: fileRow.net, penalty: fileRow.penalty, loan: fileRow.loan, advance: fileRow.advance, ot_amount: fileRow.ot_amount } : null, pay.items, standingItems(standing, id, period));
  const pending = doc.requests.filter((r) => r.employee_id === id && r.status === "pending").length;
  return (
    <>
      <Tiles items={[
        { label: "Gross", value: rs(x.gross) },
        { label: `Net, ${monthText(period)}`, value: rs(slip.net ?? x.net), note: slip.add_total || slip.cut_total ? "after HR pay items" : "payroll file", tone: "text-emerald-700 dark:text-emerald-400" },
        { label: "Late days", value: a?.recorded ? a.late : x.att_days_late || 0, note: monthText(month) },
        { label: "Absent days", value: a?.recorded ? a.absent : x.absent_days || 0 },
        { label: "Leave requests waiting", value: pending },
        { label: "Today", value: dayText(today) },
      ]} />
      <h2 className="mt-6 text-sm font-medium">Leave left, {year}</h2>
      <BalanceCards list={bal} />
    </>
  );
}

async function PayTab({ id, period, cycles, fileRow, back, canEdit }: { canEdit: boolean; id: string; period: string; cycles: string[]; fileRow?: Emp; back: string }) {
  const [pay, standing, month] = await Promise.all([getPayDoc(period), getRecurring(), computeMonth(period, [id])]);
  const slip = payslip(period, id, fileRow ? { gross: fileRow.gross, net: fileRow.net, penalty: fileRow.penalty, loan: fileRow.loan, advance: fileRow.advance, ot_amount: fileRow.ot_amount } : null, pay.items, standingItems(standing, id, period));
  const row = month.rows[0];
  const loans = standing.loans.filter((l) => l.employee_id === id);
  return (
    <div className="mt-4 grid gap-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Cycle:</span>
        {(cycles.length ? cycles : [period]).map((c) => (
          <Link key={c} href={`${back.split("&period")[0]}&period=${c}`} className={cn("rounded-md px-2 py-1", c === period ? "bg-muted font-medium" : "hover:underline")}>{monthText(c)}</Link>
        ))}
      </div>
      <section className={cn(box, "p-4")}>
        <h2 className="text-sm font-medium">Payslip, {monthText(period)}</h2>
        {slip.file ? (
          <Table className="mt-2">
            <TableBody>
              <TableRow><TableCell>Gross</TableCell><TableCell className="text-right tabular-nums">{rs(slip.file.gross)}</TableCell></TableRow>
              <TableRow><TableCell>Overtime (in the file)</TableCell><TableCell className="text-right tabular-nums">{rs(slip.file.ot_amount)}</TableCell></TableRow>
              <TableRow><TableCell>Penalty, loan and advance (in the file)</TableCell><TableCell className="text-right tabular-nums">{rs(slip.file.penalty + slip.file.loan + slip.file.advance)}</TableCell></TableRow>
              <TableRow className="font-medium"><TableCell>Net in the payroll file</TableCell><TableCell className="text-right tabular-nums">{rs(slip.file.net)}</TableCell></TableRow>
              {slip.adds.map((i) => <TableRow key={i.id}><TableCell>+ {i.type}<span className="block text-xs text-muted-foreground">{i.note}</span></TableCell><TableCell className="text-right tabular-nums text-emerald-700 dark:text-emerald-400">{rs(i.amount)}</TableCell></TableRow>)}
              {slip.cuts.map((i) => <TableRow key={i.id}><TableCell>− {i.type}<span className="block text-xs text-muted-foreground">{i.note}</span></TableCell><TableCell className="text-right tabular-nums text-destructive">{rs(i.amount)}</TableCell></TableRow>)}
              <TableRow className="font-semibold"><TableCell>Net after HR items</TableCell><TableCell className="text-right tabular-nums">{rs(slip.net)}</TableCell></TableRow>
            </TableBody>
          </Table>
        ) : <p className="mt-2 text-sm text-muted-foreground">This person is not on the {monthText(period)} payroll file. Items below still apply once they are.</p>}
        <p className="mt-2 text-xs text-muted-foreground">HR items are on top of the file. If the file already holds the same loan or penalty, do not add it twice.</p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="grid content-start gap-4">
        {canEdit ? <form action={addPayItemAction} className={cn(box, "grid content-start gap-3 p-4")}>
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="period" value={period} />
          <input type="hidden" name="employee_id" value={id} />
          <h2 className="text-sm font-medium">Add a pay item for {monthText(period)}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="pp-type">Type</Label>
              <NativeSelect id="pp-type" name="type" defaultValue="Bonus" className="w-full">
                <optgroup label="Add to pay">{HR_ADD_TYPES.map((t) => <option key={t}>{t}</option>)}</optgroup>
                <optgroup label="Take from pay">{HR_CUT_TYPES.map((t) => <option key={t}>{t}</option>)}</optgroup>
              </NativeSelect>
            </div>
            <div className="grid gap-1.5"><Label htmlFor="pp-amt">Amount (Rs)</Label><Input id="pp-amt" name="amount" type="number" min={1} required /></div>
          </div>
          <Input name="note" maxLength={200} placeholder="What it is for" aria-label="Note" />
          <Button type="submit" className="w-fit">Add</Button>
        </form> : null}
        {canEdit ? <ItemList items={pay.items.filter((i) => i.employee_id === id && i.source !== "policy")} period={period} back={back} /> : null}
        </div>

        <section className={cn(box, "grid content-start gap-3 p-4")}>
          <h2 className="text-sm font-medium">Pay cut under the policy</h2>
          {row ? (
            <>
              <p className="text-sm">{row.cut.lines.length ? row.cut.lines.map((l) => `${l.label}: ${rs(l.amount)}`).join(" · ") : "Nothing to cut this month."}</p>
              <p className="text-xs text-muted-foreground">Rs {row.cut.daily} a day, counts from {row.counts.from}. Late days are not cut. Total {rs(row.cut.amount)}{row.cut.capped ? " (capped)" : ""}.</p>
              {canEdit ? <form action={applyPolicyCutsAction}>
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="period" value={period} />
                <input type="hidden" name="employee_id" value={id} />
                <Button type="submit" variant="outline" disabled={!row.cut.amount && !row.applied.length}>Post this cut to the payslip</Button>
              </form> : null}
              {row.applied.length ? <p className="text-xs text-muted-foreground">Posted: {rs(row.applied.reduce((s, i) => s + i.amount, 0))}. Posting again replaces it.</p> : null}
            </>
          ) : <p className="text-sm text-muted-foreground">Not on this month&apos;s file.</p>}
          {loans.length ? (
            <div className="grid gap-1 border-t pt-3 text-sm">
              <h3 className="font-medium">Loans and advances</h3>
              {loans.map((l) => { const s = loanState(l, period); return <p key={l.id}>{l.kind === "loan" ? "Loan" : "Advance"} {rs(l.total)}: {rs(s.due)} this month, {rs(s.left)} left after it.</p>; })}
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">Monthly items and new loans are added on <Link href={`/hr?tab=payitems&period=${period}`} className="underline">HR &gt; Pay items</Link>.</p>
        </section>
      </div>
    </div>
  );
}

/** The items HR added for this person and cycle, each with its own Remove form. */
function ItemList({ items, period, back }: { items: HrPayItem[]; period: string; back: string }) {
  if (!items.length) return null;
  return (
    <section className={cn(box, "grid gap-2 p-4")}>
      <h2 className="text-sm font-medium">Added by HR ({items.length})</h2>
      {items.map((i) => (
        <form key={i.id} action={deletePayItemAction} className="flex items-center justify-between gap-2 text-sm">
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="period" value={period} />
          <input type="hidden" name="id" value={i.id} />
          <span>{i.kind === "cut" ? "−" : "+"}{rs(i.amount)} {i.type}<span className="block text-xs text-muted-foreground">{i.note}</span></span>
          <Button type="submit" size="sm" variant="ghost">Remove</Button>
        </form>
      ))}
    </section>
  );
}

async function LeaveTab({ id, x, policy, year, base }: { id: string; x: Emp; policy: Awaited<ReturnType<typeof getPolicy>>; year: string; base: string }) {
  const [doc, hr] = await Promise.all([getLeaveDoc(year), hrRecords()]);
  const mine = doc.requests.filter((r) => r.employee_id === id).sort((a, b) => b.from.localeCompare(a.from));
  const bal = balances(doc, id, Number(year), x.doj, policy);
  const back = `${base}?tab=leave&year=${year}`;
  const paid = policy.leave_types.filter((t) => t.paid && t.days > 0);
  return (
    <div className="mt-4 grid gap-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Year:</span>
        {[Number(year) - 1, Number(year), Number(year) + 1].map((y) => <Link key={y} href={`${base}?tab=leave&year=${y}`} className={cn("rounded-md px-2 py-1", String(y) === year ? "bg-muted font-medium" : "hover:underline")}>{y}</Link>)}
      </div>
      <BalanceCards list={bal} />
      <section className={cn(box, "p-4")}>
        <h2 className="text-sm font-medium">Requests ({mine.length})</h2>
        <div className="mt-2 overflow-x-auto"><LeaveTable rows={mine} policy={policy} hrIds={hr.ids} mode="hr" back={back} empty="No leave in this year." /></div>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <LeaveForm policy={policy} back={back} employee defaultEmployee={id} />
        <form action={grantLeaveAction} className={cn(box, "grid content-start gap-3 p-4")}>
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="year" value={year} />
          <input type="hidden" name="employee_id" value={id} />
          <h2 className="text-sm font-medium">Add or take away days</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5"><Label htmlFor="pg-type">Type</Label>
              <NativeSelect id="pg-type" name="type" defaultValue={paid[0]?.id} className="w-full">{paid.map((t) => <NativeSelectOption key={t.id} value={t.id}>{t.name}</NativeSelectOption>)}</NativeSelect></div>
            <div className="grid gap-1.5"><Label htmlFor="pg-days">Days (− to take away)</Label><Input id="pg-days" name="days" type="number" step="0.5" required /></div>
          </div>
          <Input name="note" required maxLength={200} placeholder="Why" aria-label="Why" />
          <Button type="submit" className="w-fit">Save</Button>
        </form>
      </div>
    </div>
  );
}

async function AttendanceTab({ id, month, today, base }: { id: string; month: string; today: string; base: string }) {
  const { rows } = await computeMonth(month, [id]);
  const a = rows[0]?.att;
  const [marks, checks] = await Promise.all([getAttDoc(month), attendanceOfEmployee(id, month).catch(() => ({ ready: false, rows: [] }))]);
  const firstIn = new Map<string, string>();
  for (const r of [...checks.rows].sort((p, q) => p.at.localeCompare(q.at))) if (r.kind === "in" && !firstIn.has(r.day)) firstIn.set(r.day, r.at);
  const back = `${base}?tab=attendance&month=${month}`;
  return (
    <div className="mt-4 grid gap-4">
      <form action={base} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="tab" value="attendance" />
        <div className="grid gap-1.5"><Label htmlFor="pa-m">Month</Label><Input id="pa-m" name="month" type="month" max={today.slice(0, 7)} defaultValue={month} className="w-44" /></div>
        <Button type="submit" variant="outline">Show</Button>
      </form>
      {a ? (
        <Tiles items={[
          { label: "Working days", value: a.working_days }, { label: "Present", value: a.present }, { label: "Late", value: a.late, note: `${a.late_mins} min` },
          { label: "Half days", value: a.half }, { label: "Absent", value: a.absent }, { label: "Leave", value: a.leave_paid + a.leave_unpaid, note: a.leave_unpaid ? `${a.leave_unpaid} unpaid` : undefined },
        ]} />
      ) : null}
      <form action={markAttendanceAction} className={cn(box, "grid gap-3 p-4")}>
        <input type="hidden" name="back" value={back} />
        <input type="hidden" name="employee_id" value={id} />
        <h2 className="text-sm font-medium">Mark a day</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <Input name="day" type="date" max={today} defaultValue={today} required aria-label="Day" />
          <NativeSelect name="status" defaultValue="present" aria-label="Mark as" className="w-full">{HR_ATT_STATUSES.map((s) => <NativeSelectOption key={s.key} value={s.key}>{s.label}</NativeSelectOption>)}</NativeSelect>
          <Input name="late_mins" type="number" min={0} max={600} placeholder="Minutes late" aria-label="Minutes late" />
          <Input name="note" maxLength={200} placeholder="Note" aria-label="Note" />
        </div>
        <Button type="submit" className="w-fit">Mark</Button>
      </form>
      <div className={cn(box, "overflow-x-auto")}>
        <Table>
          <TableHeader><TableRow><TableHead>Day</TableHead><TableHead>State</TableHead><TableHead>First check-in</TableHead><TableHead>Late (min)</TableHead><TableHead>Note</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {(a?.days || []).filter((d) => d.state !== "future").map((d) => (
              <TableRow key={d.day}>
                <TableCell>{dayText(d.day)}</TableCell>
                <TableCell><span className={cn("rounded px-1.5 py-0.5 text-xs", stateTone(d.state))}>{stateText(d.state) || d.state}</span> <span className="text-xs text-muted-foreground">{d.source === "mark" ? "marked by HR" : d.source === "checkin" ? "phone" : d.source === "leave" ? "approved leave" : ""}</span></TableCell>
                <TableCell className="tabular-nums">{firstIn.has(d.day) ? hhmm(firstIn.get(d.day)!) : "–"}</TableCell>
                <TableCell className="tabular-nums">{d.mins_late || "–"}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{d.note || (d.state === "holiday" ? "Holiday" : d.state === "off" ? "Off day" : "")}</TableCell>
                <TableCell>{marks.marks[`${id}|${d.day}`] ? (
                  <form action={clearMarkAction}><input type="hidden" name="back" value={back} /><input type="hidden" name="employee_id" value={id} /><input type="hidden" name="day" value={d.day} /><Button type="submit" size="sm" variant="ghost">Clear mark</Button></form>
                ) : null}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function FileTab({ id, file, users, loginEmail, gross, base }: { id: string; file: Awaited<ReturnType<typeof getFiles>>[string]; users: ReturnType<typeof directory>; loginEmail: string; gross: number; base: string }) {
  const back = `${base}?tab=file`;
  const inc = file.increments || [];
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <form action={saveHrFileAction} className={cn(box, "grid content-start gap-3 p-4")}>
        <input type="hidden" name="employee_id" value={id} />
        <input type="hidden" name="back" value={back} />
        <h2 className="text-sm font-medium">HR file</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5"><Label htmlFor="f-pe">Probation ends</Label><Input id="f-pe" name="probation_end" type="date" defaultValue={file.probation_end || ""} /></div>
          <div className="grid gap-1.5"><Label htmlFor="f-co">Confirmed on</Label><Input id="f-co" name="confirmed_on" type="date" defaultValue={file.confirmed_on || ""} /></div>
          <div className="grid gap-1.5"><Label htmlFor="f-ce">Contract ends</Label><Input id="f-ce" name="contract_end" type="date" defaultValue={file.contract_end || ""} /></div>
          <div className="grid gap-1.5"><Label htmlFor="f-ss">Shift starts</Label><Input id="f-ss" name="shift_start" defaultValue={file.shift_start || ""} placeholder="policy default" pattern="([01]?[0-9]|2[0-3]):[0-5][0-9]" /></div>
          <div className="grid gap-1.5"><Label htmlFor="f-en">Emergency contact</Label><Input id="f-en" name="emergency_name" defaultValue={file.emergency_name || ""} maxLength={80} /></div>
          <div className="grid gap-1.5"><Label htmlFor="f-ep">Emergency phone</Label><Input id="f-ep" name="emergency_phone" defaultValue={file.emergency_phone || ""} maxLength={80} /></div>
        </div>
        <div className="grid gap-1.5"><Label htmlFor="f-ad">Address</Label><Textarea id="f-ad" name="address" rows={2} maxLength={600} defaultValue={file.address || ""} /></div>
        <div className="grid gap-1.5"><Label htmlFor="f-no">HR notes</Label><Textarea id="f-no" name="notes" rows={3} maxLength={600} defaultValue={file.notes || ""} /></div>
        <Button type="submit" className="w-fit">Save</Button>
        {file.updated_at ? <p className="text-xs text-muted-foreground">Saved {file.updated_at.slice(0, 10)} by {file.updated_by}. CNIC and bank details are not kept here.</p> : null}
      </form>
      <div className="grid content-start gap-4">
        <form action={addIncrementAction} className={cn(box, "grid gap-3 p-4")}>
          <input type="hidden" name="employee_id" value={id} />
          <input type="hidden" name="back" value={back} />
          <h2 className="text-sm font-medium">Increments</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input name="date" type="date" required aria-label="Date" />
            <Input name="from" type="number" min={0} required defaultValue={gross} aria-label="From (Rs)" />
            <Input name="to" type="number" min={1} required placeholder="To (Rs)" aria-label="To (Rs)" />
          </div>
          <Input name="note" maxLength={200} placeholder="Reason" aria-label="Reason" />
          <Button type="submit" variant="outline" className="w-fit">Record increment</Button>
          <p className="text-xs text-muted-foreground">A record only. The pay itself changes in the next payroll file.</p>
          {inc.length ? <ul className="grid gap-1 text-sm">{inc.map((i, n) => <li key={n}>{i.date}: {rs(i.from)} → {rs(i.to)}{i.note ? ` · ${i.note}` : ""} <span className="text-xs text-muted-foreground">({i.by})</span></li>)}</ul> : null}
        </form>
        <form action={linkEmployeeAction} className={cn(box, "grid gap-3 p-4")}>
          <input type="hidden" name="employee_id" value={id} />
          <input type="hidden" name="back" value={back} />
          <h2 className="text-sm font-medium">Login for this person</h2>
          <p className="text-xs text-muted-foreground">Links a login to this payroll record, so the person sees their pay and leave and can ask for leave on My profile.{loginEmail ? ` Linked now: ${loginEmail}.` : ""}</p>
          <NativeSelect name="email" required defaultValue={loginEmail} className="w-full" aria-label="Login">
            <NativeSelectOption value="" disabled>Pick a login</NativeSelectOption>
            {users.map((p) => <NativeSelectOption key={p.email} value={p.email}>{`${p.name || p.email} (${p.email})`}</NativeSelectOption>)}
          </NativeSelect>
          <Button type="submit" variant="outline" className="w-fit">Link</Button>
        </form>
      </div>
    </div>
  );
}

async function FeedbackTab({ id, viewer, ceo, base }: { id: string; viewer: string; ceo: boolean; base: string }) {
  const list = await feedbackFor(viewer, id);
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <form action={addFeedbackAction} className={cn(box, "grid content-start gap-3 p-4")}>
        <input type="hidden" name="employee_id" value={id} />
        <input type="hidden" name="back" value={`${base}?tab=feedback`} />
        <h2 className="text-sm font-medium">Feedback for the CEO</h2>
        <p className="text-xs text-muted-foreground">Only the CEO can read what is written here. Nobody else sees it, and it is not shown to the person.</p>
        <NativeSelect name="kind" defaultValue="note" aria-label="Kind" className="w-full">{HR_FEEDBACK_KINDS.map((k) => <NativeSelectOption key={k.key} value={k.key}>{k.label}</NativeSelectOption>)}</NativeSelect>
        <Textarea name="text" rows={5} required minLength={5} maxLength={1500} placeholder="What the CEO should know about this person" aria-label="Feedback" />
        <Button type="submit" className="w-fit">Send to the CEO</Button>
      </form>
      {ceo ? (
        <section className={cn(box, "p-4")}>
          <h2 className="text-sm font-medium">Feedback from HR ({list.length})</h2>
          {list.length ? (
            <ul className="mt-2 grid gap-3">
              {list.map((f) => (
                <li key={f.id} className="text-sm">
                  <Badge variant={f.kind === "concern" ? "destructive" : f.kind === "praise" ? "default" : "secondary"}>{HR_FEEDBACK_KINDS.find((k) => k.key === f.kind)?.label}</Badge>
                  <span className="ml-2 text-xs text-muted-foreground">{f.by}, {f.at.slice(0, 10)}</span>
                  <p className="mt-1 whitespace-pre-wrap">{f.text}</p>
                </li>
              ))}
            </ul>
          ) : <p className="mt-2 text-sm text-muted-foreground">Nothing yet.</p>}
        </section>
      ) : null}
    </div>
  );
}
