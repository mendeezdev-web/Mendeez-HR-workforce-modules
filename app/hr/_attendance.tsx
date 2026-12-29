// HR > Month sheet: each person's month in one line (present, late, half days, absent, leave, no record) from the
// phone check-ins, the days HR marked, and approved leave; and a form to mark a day for someone who cannot check in.
import type { HrEmployee } from "@/lib/types";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmployeeList, Flash, box, monthText } from "@/components/hr/people-ui";
import { markAttendanceAction } from "@/lib/actions/hr-people";
import { HR_ATT_STATUSES, WRAP } from "@/lib/constants";
import { pktToday } from "@/lib/hr/leave";
import { computeMonth } from "@/lib/live/hr-people";
import { cn } from "@/lib/utils";

export async function MonthSheet({ employees, month, q, e, ok }: { employees: HrEmployee[]; month: string; q?: string; e?: string; ok?: string }) {
  const today = pktToday();
  const { rows, checkinsReady, fromLatest } = await computeMonth(month);
  const needle = (q || "").toLowerCase();
  const list = rows.filter((r) => !needle || `${r.e.name} ${r.e.id} ${r.e.branch}`.toLowerCase().includes(needle));
  const back = `/hr?tab=attendance&month=${month}`;
  const num = (n: number) => (n ? String(Math.round(n * 10) / 10) : "–");

  return (
    <div className="mt-4 grid gap-4">
      <Flash e={e} ok={ok} />
      <EmployeeList employees={employees} />
      <form action="/hr" className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="tab" value="attendance" />
        <div className="grid gap-1.5">
          <Label htmlFor="ms-month">Month</Label>
          <Input id="ms-month" name="month" type="month" max={today.slice(0, 7)} defaultValue={month} className="w-44" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="ms-q">Find</Label>
          <Input id="ms-q" name="q" defaultValue={q || ""} placeholder="Name, ID or shop" className="w-56" />
        </div>
        <Button type="submit" variant="outline">Show</Button>
      </form>
      {!checkinsReady ? <p className={cn(box, "p-3 text-sm text-muted-foreground")}>Phone check-ins are not switched on yet (scripts/sql/staff-attendance.sql). The sheet uses the days HR marks and approved leave.</p> : null}
      {fromLatest ? <p className={cn(box, "p-3 text-sm text-muted-foreground")}>{monthText(month)} has no payroll file yet, so the people on the latest file are listed.</p> : null}

      <form action={markAttendanceAction} className={cn(box, "grid gap-3 p-4")}>
        <input type="hidden" name="back" value={back} />
        <h2 className="text-sm font-medium">Mark a day</h2>
        <p className="text-xs text-muted-foreground">For people who cannot check in by phone, or to correct a check-in. A mark wins over the phone. A day with nothing is “no record”, not absent, until you mark it.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="grid gap-1.5"><Label htmlFor="mk-emp">Employee ID</Label><Input id="mk-emp" name="employee_id" list="hr-employees" required maxLength={30} /></div>
          <div className="grid gap-1.5"><Label htmlFor="mk-day">Day</Label><Input id="mk-day" name="day" type="date" max={today} defaultValue={today} required /></div>
          <div className="grid gap-1.5">
            <Label htmlFor="mk-status">Mark as</Label>
            <NativeSelect id="mk-status" name="status" defaultValue="present" className="w-full">
              {HR_ATT_STATUSES.map((s) => <NativeSelectOption key={s.key} value={s.key}>{s.label}</NativeSelectOption>)}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5"><Label htmlFor="mk-late">Minutes late</Label><Input id="mk-late" name="late_mins" type="number" min={0} max={600} placeholder="if late" /></div>
          <div className="grid gap-1.5"><Label htmlFor="mk-note">Note</Label><Input id="mk-note" name="note" maxLength={200} /></div>
        </div>
        <Button type="submit" className="w-fit">Mark</Button>
      </form>

      <div className={WRAP}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Person</TableHead>
              <TableHead className="text-right">Working days</TableHead>
              <TableHead className="text-right">Present</TableHead>
              <TableHead className="text-right">Late</TableHead>
              <TableHead className="text-right">Half</TableHead>
              <TableHead className="text-right">Absent</TableHead>
              <TableHead className="text-right">Leave</TableHead>
              <TableHead className="text-right">Unpaid leave</TableHead>
              <TableHead className="text-right">No record</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((r) => {
              const id = String(r.e.id).trim();
              return (
                <TableRow key={id}>
                  <TableCell><Link href={`/hr/person/${encodeURIComponent(id)}?tab=attendance&month=${month}`} className="font-medium hover:underline">{r.e.name}</Link><span className="block text-xs text-muted-foreground">{id} · {r.e.branch || r.e.department}</span></TableCell>
                  <TableCell className="text-right tabular-nums">{r.att.working_days}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(r.att.present)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", r.att.late >= 3 ? "text-amber-700" : "")}>{num(r.att.late)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(r.att.half)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", r.att.absent ? "font-medium text-destructive" : "")}>{num(r.att.absent)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(r.att.leave_paid)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(r.att.leave_unpaid)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{r.att.recorded ? num(r.att.none) : "–"}</TableCell>
                </TableRow>
              );
            })}
            {!list.length ? <TableRow><TableCell colSpan={9} className="text-muted-foreground">Nobody matches.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">A person with no check-ins or marks shows “–” for no record: HR&apos;s payroll file counts for them apply when the pay cuts are worked out. Late days come from the first check-in against the shift start on HR &gt; Policies and cut nothing. Half days are the ones HR marked.</p>
    </div>
  );
}
