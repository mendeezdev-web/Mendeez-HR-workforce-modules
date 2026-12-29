// Small pieces the HR people screens share (server components; the forms post to lib/actions/hr-people.ts).
import type { HrDayState, HrEmployee, HrLeaveBalance, HrLeaveRequest, HrPolicy } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cancelMyLeaveAction, decideLeaveAction, hrAddLeaveAction, hrCancelLeaveAction, requestLeaveAction } from "@/lib/actions/hr-people";
import { hrError, hrOk } from "@/lib/hr/notices";
import { cn } from "@/lib/utils";

export const box = "rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
export const rs = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) ? `Rs ${pkr.format(Math.round(n))}` : "–");

export function dayText(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export function monthText(ym: string) {
  return new Date(`${ym}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function rangeText(r: { from: string; to: string; half?: string }) {
  const half = r.half ? ` (${r.half === "am" ? "morning" : "afternoon"} only)` : "";
  return r.from === r.to ? `${dayText(r.from)}${half}` : `${dayText(r.from)} to ${dayText(r.to)}`;
}

/** The green or red line above a screen after a save. */
export function Flash({ e, ok, className }: { e?: string; ok?: string; className?: string }) {
  const bad = hrError(e);
  const good = hrOk(ok);
  if (!bad && !good) return null;
  return (
    <Card size="sm" role="status" className={className}>
      <CardContent className={bad ? "text-destructive" : undefined}>{bad || good}</CardContent>
    </Card>
  );
}

export function EmployeeList({ employees }: { employees: HrEmployee[] }) {
  return (
    <datalist id="hr-employees">
      {employees.map((e) => (
        <option key={e.id} value={String(e.id)}>{`${e.name} · ${e.designation || ""} · ${e.branch || e.department || ""}`}</option>
      ))}
    </datalist>
  );
}

const STATUS_TONE: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  pending: "secondary",
  approved: "default",
  rejected: "destructive",
  cancelled: "outline",
};

export function StatusBadge({ status, held }: { status: string; held?: boolean }) {
  return <Badge variant={STATUS_TONE[status] || "outline"}>{status === "pending" ? (held ? "Waiting for Ata or finance" : "Waiting for HR") : status[0].toUpperCase() + status.slice(1)}</Badge>;
}

const STATE_TEXT: Record<HrDayState, [string, string]> = {
  present: ["P", "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"],
  late: ["Late", "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"],
  half: ["½", "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300"],
  absent: ["A", "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"],
  leave: ["L", "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300"],
  "leave-unpaid": ["UL", "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300"],
  wfh: ["Duty", "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"],
  off: ["off", "text-muted-foreground"],
  holiday: ["Hol", "text-muted-foreground"],
  none: ["?", "bg-muted text-muted-foreground"],
  future: ["", "text-muted-foreground"],
};

export const stateText = (s: HrDayState) => STATE_TEXT[s][0];
export const stateTone = (s: HrDayState) => STATE_TEXT[s][1];

/** A leave type's days left, for a person: one small card each. */
export function BalanceCards({ list }: { list: HrLeaveBalance[] }) {
  if (!list.length) return <p className="mt-3 text-sm text-muted-foreground">No paid leave types are set up yet.</p>;
  return (
    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {list.map((b) => (
        <Card key={b.type.id} className="py-0">
          <CardContent className="px-4 py-3">
            <p className="text-xs text-muted-foreground">{b.type.name}</p>
            <p className={cn("mt-1 text-xl font-semibold tabular-nums", b.left <= 0 ? "text-destructive" : "")}>{b.left} <span className="text-xs font-normal text-muted-foreground">left</span></p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {b.entitled}{b.granted ? ` ${b.granted > 0 ? "+" : "−"} ${Math.abs(b.granted)} adjusted` : ""} for the year · {b.used} used{b.pending ? ` · ${b.pending} waiting` : ""}
            </p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/** One request form. `employee` shows an employee ID box (HR adding for someone); without it the person asks for themselves. */
export function LeaveForm({ policy, back, employee, defaultEmployee }: { policy: HrPolicy; back: string; employee?: boolean; defaultEmployee?: string }) {
  const action = employee ? hrAddLeaveAction : requestLeaveAction;
  return (
    <form action={action}>
      <Card className="h-full">
        <CardContent className="grid gap-3">
          <input type="hidden" name="back" value={back} />
          <h2 className="text-sm font-medium">{employee ? "Add leave for someone" : "Ask for leave"}</h2>
          {employee ? <p className="text-xs text-muted-foreground">Goes in as approved, without the notice, balance and back-date rules (on HR&apos;s own record it waits for Ata or finance). It still cannot overlap another request.</p> : null}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {employee ? (
              <div className="grid gap-1.5">
                <Label htmlFor="lf-emp">Employee ID</Label>
                <Input id="lf-emp" name="employee_id" list="hr-employees" required defaultValue={defaultEmployee} maxLength={30} />
              </div>
            ) : null}
            <div className="grid gap-1.5">
              <Label htmlFor="lf-type">Type</Label>
              <NativeSelect id="lf-type" name="type" required defaultValue={policy.leave_types[0]?.id} className="w-full">
                {policy.leave_types.map((t) => <NativeSelectOption key={t.id} value={t.id}>{t.name}</NativeSelectOption>)}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="lf-from">First day</Label>
              <Input id="lf-from" name="from" type="date" required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="lf-to">Last day</Label>
              <Input id="lf-to" name="to" type="date" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="lf-half">Half day</Label>
              <NativeSelect id="lf-half" name="half" defaultValue="" className="w-full">
                <NativeSelectOption value="">Full days</NativeSelectOption>
                <NativeSelectOption value="am">Morning only</NativeSelectOption>
                <NativeSelectOption value="pm">Afternoon only</NativeSelectOption>
              </NativeSelect>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="lf-reason">Reason</Label>
            <Textarea id="lf-reason" name="reason" rows={2} maxLength={300} required={!employee} className="field-sizing-fixed" />
          </div>
          <p className="text-xs text-muted-foreground">Leave the last day empty for one day. Weekly off days and holidays are not counted. A half day is for one day only.</p>
          <Button type="submit" className="w-fit">{employee ? "Add approved leave" : "Send to HR"}</Button>
        </CardContent>
      </Card>
    </form>
  );
}

/**
 * Requests as a table. `mine` shows Cancel; `hr` shows the approve, decline and cancel controls. `hrIds` are the employee
 * records whose leave HR may not decide: those rows point to HR > Pay approvals instead.
 */
export function LeaveTable({ rows, policy, mode, back, showWho = false, empty = "No requests.", today = "", hrIds }: { rows: HrLeaveRequest[]; policy: HrPolicy; mode: "mine" | "hr" | "view"; back: string; showWho?: boolean; empty?: string; today?: string; hrIds?: Set<string> }) {
  const held = (r: HrLeaveRequest) => !!hrIds && (!!r.held || hrIds.has(r.employee_id));
  const typeName = (id: string) => policy.leave_types.find((t) => t.id === id)?.name || id;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {showWho ? <TableHead>Who</TableHead> : null}
          <TableHead>Type</TableHead>
          <TableHead>Days</TableHead>
          <TableHead className="text-right">Count</TableHead>
          <TableHead>Reason</TableHead>
          <TableHead>Status</TableHead>
          {mode !== "view" ? <TableHead /> : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id} className="align-top">
            {showWho ? <TableCell className="font-medium">{r.name}<span className="block text-xs font-normal text-muted-foreground">{r.employee_id}</span></TableCell> : null}
            <TableCell>{typeName(r.type)}</TableCell>
            <TableCell>{rangeText(r)}</TableCell>
            <TableCell className="text-right tabular-nums">{r.days}</TableCell>
            <TableCell className="max-w-56 whitespace-normal text-xs text-muted-foreground">
              {r.reason}
              <span className="block">{r.source === "hr" ? `Added by ${r.by}` : `Asked ${r.at.slice(0, 10)}`}</span>
            </TableCell>
            <TableCell>
              <StatusBadge status={r.status} held={r.held || held(r)} />
              {r.decided_by ? <span className="mt-1 block max-w-48 whitespace-normal text-xs text-muted-foreground">{r.decided_by}{r.decision_note ? `: ${r.decision_note}` : ""}</span> : null}
            </TableCell>
            {mode === "mine" ? (
              <TableCell>
                {r.status === "pending" || (r.status === "approved" && r.from > today) ? (
                  <form action={cancelMyLeaveAction}>
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="year" value={r.from.slice(0, 4)} />
                    <Button type="submit" size="sm" variant="outline">Cancel</Button>
                  </form>
                ) : null}
              </TableCell>
            ) : null}
            {mode === "hr" ? (
              <TableCell className="[&:has([role=checkbox])]:pr-3">
                {r.status === "pending" && held(r) ? <span className="text-xs text-muted-foreground">Decided on Pay approvals</span> : r.status === "pending" ? (
                  <form action={decideLeaveAction} className="grid min-w-52 gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="year" value={r.from.slice(0, 4)} />
                    <input type="hidden" name="back" value={back} />
                    <Input name="note" maxLength={300} placeholder="Note (needed to decline)" aria-label="Note" className="h-8" />
                    {policy.leave_types.some((t) => !t.paid) && policy.leave_types.find((t) => t.id === r.type)?.paid ? (
                      <Label className="text-xs font-normal text-muted-foreground"><Checkbox name="as_unpaid" /> Approve as unpaid</Label>
                    ) : null}
                    <div className="flex gap-2">
                      <Button type="submit" size="sm" name="decision" value="approve">Approve</Button>
                      <Button type="submit" size="sm" variant="outline" name="decision" value="reject">Decline</Button>
                    </div>
                  </form>
                ) : r.status === "approved" ? (
                  <form action={hrCancelLeaveAction}>
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="year" value={r.from.slice(0, 4)} />
                    <input type="hidden" name="back" value={back} />
                    <Button type="submit" size="sm" variant="ghost">Cancel leave</Button>
                  </form>
                ) : null}
              </TableCell>
            ) : null}
          </TableRow>
        ))}
        {!rows.length ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">{empty}</TableCell></TableRow> : null}
      </TableBody>
    </Table>
  );
}
