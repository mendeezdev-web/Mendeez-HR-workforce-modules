// HR > Pay approvals: pay and leave changes that wait for Ata or the finance head, HR's own leave requests, and what was
// decided. Nothing on this page counts as pay until it is approved. The reason a change waits is not shown: it would
// give the private limit away.
import type { HrChangeRequest, HrLeaveRequest } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Flash, LeaveTable, box, rs } from "@/components/hr/people-ui";
import { person } from "@/lib/access";
import { decideChangesAction, withdrawChangeAction } from "@/lib/actions/hr-people";
import { decideProblem, isPayApprover } from "@/lib/hr/pay-control";
import { pktToday } from "@/lib/hr/leave";
import { getChanges, hrRecords } from "@/lib/live/hr-changes";
import { getLeaveDoc, getPolicy } from "@/lib/live/hr-docs";
import { staffLoginOf } from "@/lib/services/staff-logins";
import { cn } from "@/lib/utils";

const when = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });
const STATUS: Record<HrChangeRequest["status"], string> = { waiting: "Waiting", approved: "Approved", declined: "Declined", withdrawn: "Taken back" };

export async function Changes({ me, e, ok }: { me: string; e?: string; ok?: string }) {
  const year = Number(pktToday().slice(0, 4));
  const [all, hr, login, policy, ...docs] = await Promise.all([
    getChanges({ fresh: true }),
    hrRecords(),
    staffLoginOf(me),
    getPolicy(),
    ...[year - 1, year, year + 1].map((y) => getLeaveDoc(y)),
  ]);
  const myId = login?.employee_id?.trim() || "";
  const approver = isPayApprover(me);
  const waiting = all.filter((r) => r.status === "waiting" || r.unfinished).sort((a, b) => a.at.localeCompare(b.at));
  const mine = waiting.filter((r) => !decideProblem(r, { email: me, myId }));
  const others = waiting.filter((r) => !mine.includes(r));
  const decided = all.filter((r) => r.status !== "waiting" && !r.unfinished).sort((a, b) => (b.decided_at || "").localeCompare(a.decided_at || "")).slice(0, 40);
  const held = (r: HrLeaveRequest) => !!r.held || hr.ids.has(r.employee_id) || ["hr", "owner", "techmaster"].includes(person(r.email)?.role || "");
  const leave = docs.flatMap((d) => d.requests).filter((r) => r.status === "pending" && held(r));

  return (
    <div className="mt-4 grid gap-4">
      <Flash e={e} ok={ok} />
      <p className="text-sm text-muted-foreground">Some pay changes, and every pay or leave change on HR&apos;s own record, wait here for Ata or the finance head. Nothing reaches a payslip before that, and nobody approves what they asked for or their own record.</p>
      {hr.unlinked.length ? (
        <p className={cn(box, "p-4 text-sm text-destructive")}>No employee record is linked to {hr.unlinked.join(", ")}, so the app cannot tell which record is HR&apos;s own. Until it is linked (the person&apos;s page &gt; HR file &gt; Login), everything HR adds waits here.</p>
      ) : null}

      <section className={cn(box, "p-4")}>
        <h2 className="text-sm font-medium">{approver ? `For you to decide (${mine.length})` : `Waiting for Ata or finance (${others.length})`}</h2>
        {approver ? (
          mine.length ? (
            <form action={decideChangesAction} className="mt-2 grid gap-3">
              <ChangeTable rows={mine} tick />
              <div className="flex flex-wrap items-center gap-2">
                <Input name="note" maxLength={200} placeholder="Reason (needed to decline)" aria-label="Reason" className="w-72" />
                <Button type="submit" name="decision" value="approve">Approve ticked</Button>
                <Button type="submit" name="decision" value="decline" variant="outline">Decline ticked</Button>
              </div>
            </form>
          ) : <p className="mt-2 text-sm text-muted-foreground">Nothing is waiting for you.</p>
        ) : null}
        {others.length ? (
          <div className={approver ? "mt-6" : "mt-2"}>
            {approver ? <h3 className="text-sm font-medium">For someone else to decide ({others.length})</h3> : null}
            <ChangeTable rows={others} me={me} why={approver ? (r) => decideProblem(r, { email: me, myId }) : undefined} />
          </div>
        ) : !approver ? <p className="mt-2 text-sm text-muted-foreground">Nothing is waiting.</p> : null}
      </section>

      <section className={cn(box, "p-4")}>
        <h2 className="text-sm font-medium">HR&apos;s own leave, waiting ({leave.length})</h2>
        <div className="mt-2 overflow-x-auto">
          <LeaveTable rows={leave} policy={policy} mode={approver ? "hr" : "view"} back="/hr?tab=changes" showWho empty="No leave on HR's own record is waiting." />
        </div>
      </section>

      <section className={cn(box, "p-4")}>
        <h2 className="text-sm font-medium">Decided lately</h2>
        {decided.length ? <ChangeTable rows={decided} /> : <p className="mt-2 text-sm text-muted-foreground">Nothing yet.</p>}
      </section>
    </div>
  );
}

function ChangeTable({ rows, tick, me, why }: { rows: HrChangeRequest[]; tick?: boolean; me?: string; why?: (r: HrChangeRequest) => string }) {
  return (
    <Table className="mt-2">
      <TableHeader>
        <TableRow>
          {tick ? <TableHead className="w-8" /> : null}
          <TableHead>Person</TableHead>
          <TableHead>Change</TableHead>
          <TableHead className="text-right">Rs</TableHead>
          <TableHead>Asked by</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id} className="align-top">
            {tick ? <TableCell><Checkbox name="id" value={r.id} aria-label={`Pick: ${r.name}, ${r.text}`} /></TableCell> : null}
            <TableCell className="font-medium">{r.name}<span className="block text-xs font-normal text-muted-foreground">{r.employee_id}</span></TableCell>
            <TableCell className="max-w-md whitespace-normal">{r.text}</TableCell>
            <TableCell className="text-right tabular-nums">{r.amount ? rs(r.amount) : "–"}</TableCell>
            <TableCell>{r.by}<span className="block text-xs text-muted-foreground">{when(r.at)}</span></TableCell>
            <TableCell className="max-w-56 whitespace-normal">
              <Badge variant={r.status === "approved" && !r.unfinished ? "default" : r.status === "declined" ? "destructive" : "secondary"}>{r.unfinished ? "Approved, not saved yet" : STATUS[r.status]}</Badge>
              {r.unfinished ? <span className="mt-1 block text-xs text-muted-foreground">The save stopped halfway. Approve it again to finish.</span> : null}
              {r.decided_by && !r.unfinished ? <span className="mt-1 block text-xs text-muted-foreground">{r.decided_by}, {when(r.decided_at || r.at)}{r.note ? `: ${r.note}` : ""}</span> : null}
              {why ? <span className="mt-1 block text-xs text-muted-foreground">{why(r)}</span> : null}
              {me && r.by_email === me && r.status === "waiting" ? (
                <form action={withdrawChangeAction} className="mt-1">
                  <input type="hidden" name="id" value={r.id} />
                  <Button type="submit" size="sm" variant="ghost">Take back</Button>
                </form>
              ) : null}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
