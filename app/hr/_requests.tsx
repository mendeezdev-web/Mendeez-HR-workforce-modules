// HR > Leave requests: what is waiting for a decision, who is out, every request of the year, leave added by HR, and
// balance changes. Only for hrFullAccess people (the page shows the tab to them only).
import type { HrEmployee } from "@/lib/types";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmployeeList, Flash, LeaveForm, LeaveTable, box, dayText } from "@/components/hr/people-ui";
import { grantLeaveAction } from "@/lib/actions/hr-people";
import { balances, pktToday } from "@/lib/hr/leave";
import { hrRecords } from "@/lib/live/hr-changes";
import { getLeaveDoc, getPolicy } from "@/lib/live/hr-docs";
import { WRAP } from "@/lib/constants";
import { cn } from "@/lib/utils";

export async function Requests({ employees, year, status, e, ok }: { employees: HrEmployee[]; year?: string; status?: string; e?: string; ok?: string }) {
  const today = pktToday();
  const yr = year && /^\d{4}$/.test(year) ? year : today.slice(0, 4);
  const [doc, policy, hr] = await Promise.all([getLeaveDoc(yr, { fresh: true }).catch(() => getLeaveDoc(yr)), getPolicy(), hrRecords()]);
  const back = `/hr?tab=requests&year=${yr}`;
  const pending = doc.requests.filter((r) => r.status === "pending").sort((a, b) => a.from.localeCompare(b.from));
  const out = doc.requests.filter((r) => r.status === "approved" && r.to >= today).sort((a, b) => a.from.localeCompare(b.from));
  const filter = ["pending", "approved", "rejected", "cancelled"].includes(status || "") ? status! : "";
  const all = doc.requests.filter((r) => !filter || r.status === filter).sort((a, b) => b.at.localeCompare(a.at));
  const joined = new Map(employees.map((x) => [String(x.id).trim(), x.doj]));
  const paidTypes = policy.leave_types.filter((t) => t.paid && t.days > 0);
  const byId = new Map(employees.map((x) => [String(x.id).trim(), x]));

  return (
    <div className="mt-4 grid gap-4">
      <Flash e={e} ok={ok} />
      <EmployeeList employees={employees} />

      <section className={cn(box, "p-4")}>
        <h2 className="text-sm font-medium">Waiting for a decision ({pending.length})</h2>
        <p className="mt-1 text-xs text-muted-foreground">Approve, or decline with a reason the person will see. “Approve as unpaid” turns a paid type into unpaid leave: the day&apos;s pay is then cut by the pay-cut policy.</p>
        <div className="mt-2 overflow-x-auto">
          <LeaveTable rows={pending} policy={policy} hrIds={hr.ids} mode="hr" back={back} showWho empty="Nothing is waiting." />
        </div>
      </section>

      <section className={cn(box, "p-4")}>
        <h2 className="text-sm font-medium">Out now and coming up ({out.length})</h2>
        <div className="mt-2 overflow-x-auto">
          <LeaveTable rows={out} policy={policy} hrIds={hr.ids} mode="hr" back={back} showWho empty="Nobody has approved leave from today on." />
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <LeaveForm policy={policy} back={back} employee />
        <form action={grantLeaveAction} className={cn(box, "grid content-start gap-3 p-4")}>
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="year" value={yr} />
          <h2 className="text-sm font-medium">Add or take away leave days ({yr})</h2>
          <p className="text-xs text-muted-foreground">For carry-over, a day given back for working a holiday, or a correction. Every change is kept with its reason.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="g-emp">Employee ID</Label>
              <Input id="g-emp" name="employee_id" list="hr-employees" required maxLength={30} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="g-type">Type</Label>
              <NativeSelect id="g-type" name="type" required defaultValue={paidTypes[0]?.id} className="w-full">
                {paidTypes.map((t) => <NativeSelectOption key={t.id} value={t.id}>{t.name}</NativeSelectOption>)}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="g-days">Days (− to take away)</Label>
              <Input id="g-days" name="days" type="number" step="0.5" required />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="g-note">Why</Label>
            <Input id="g-note" name="note" required maxLength={200} />
          </div>
          <Button type="submit" className="w-fit">Save</Button>
          {doc.grants.length ? (
            <ul className="grid gap-1 text-xs text-muted-foreground">
              {[...doc.grants].reverse().slice(0, 6).map((g) => (
                <li key={g.id}>{byId.get(g.employee_id)?.name || g.employee_id}: {g.days > 0 ? "+" : ""}{g.days} {policy.leave_types.find((t) => t.id === g.type)?.name || g.type} — {g.note} ({g.by}, {g.at.slice(0, 10)})</li>
              ))}
            </ul>
          ) : null}
        </form>
      </div>

      <section className={cn(box, "p-4")}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-sm font-medium">Every request in {yr}</h2>
          <form action="/hr" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="tab" value="requests" />
            <Input name="year" type="number" min={2020} max={2100} defaultValue={yr} className="h-9 w-24" aria-label="Year" />
            <NativeSelect name="status" defaultValue={filter} aria-label="Status">
              <NativeSelectOption value="">All</NativeSelectOption>
              <NativeSelectOption value="pending">Waiting</NativeSelectOption>
              <NativeSelectOption value="approved">Approved</NativeSelectOption>
              <NativeSelectOption value="rejected">Declined</NativeSelectOption>
              <NativeSelectOption value="cancelled">Cancelled</NativeSelectOption>
            </NativeSelect>
            <Button type="submit" size="sm" variant="outline">Show</Button>
          </form>
        </div>
        <div className="mt-2 overflow-x-auto">
          <LeaveTable rows={all} policy={policy} hrIds={hr.ids} mode="hr" back={back} showWho empty="No requests." />
        </div>
      </section>

      <section>
        <h2 className="text-sm font-medium">Leave left, everyone ({yr})</h2>
        <p className="mt-1 text-xs text-muted-foreground">From the policy, the days approved above and the adjustments. Open a person for their whole record: <Link href="/hr?tab=workforce" className="underline">Workforce</Link>.</p>
        <div className={WRAP}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                {paidTypes.map((t) => <TableHead key={t.id} className="text-right">{t.name}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {employees.map((x) => {
                const id = String(x.id).trim();
                const b = balances(doc, id, Number(yr), joined.get(id), policy);
                return (
                  <TableRow key={id}>
                    <TableCell><Link href={`/hr/person/${encodeURIComponent(id)}?tab=leave`} className="font-medium hover:underline">{x.name}</Link><span className="block text-xs text-muted-foreground">{id} · {x.branch || x.department}</span></TableCell>
                    {paidTypes.map((t) => {
                      const v = b.find((y) => y.type.id === t.id);
                      return <TableCell key={t.id} className={cn("text-right tabular-nums", v && v.left <= 0 ? "text-destructive" : "")}>{v ? v.left : "–"}{v?.pending ? <span className="block text-xs text-muted-foreground">{v.pending} waiting</span> : null}</TableCell>;
                    })}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </section>
      <p className="text-xs text-muted-foreground">Today is {dayText(today)}.</p>
    </div>
  );
}
