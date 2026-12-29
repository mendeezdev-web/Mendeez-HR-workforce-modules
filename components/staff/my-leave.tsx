// My profile > My leave: days left by type, the form to ask for leave, my requests and their answers, and the
// policy in plain words. Server component; the data is read by app/profile/page.tsx.
import type { HrLeaveDoc, HrPolicy } from "@/lib/types";
import { BalanceCards, LeaveForm, LeaveTable, box, dayText } from "@/components/hr/people-ui";
import { balances, pktToday } from "@/lib/hr/leave";
import { cn } from "@/lib/utils";

const DAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

export function MyLeaveRequests({ doc, policy, employeeId, joined, email, year }: { doc: HrLeaveDoc; policy: HrPolicy; employeeId: string; joined: string | null; email: string; year: number }) {
  const mine = doc.requests.filter((r) => r.employee_id === employeeId || r.email === email).sort((a, b) => b.from.localeCompare(a.from));
  const today = pktToday();
  const upcoming = policy.holidays.filter((h) => h.date >= today).slice(0, 4);
  return (
    <div className="mt-4 grid gap-4">
      <div>
        <h2 className="text-sm font-medium">Your leave, {year}</h2>
        <BalanceCards list={balances(doc, employeeId, year, joined, policy)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <LeaveForm policy={policy} back="/profile?tab=leave" />
        <section className={cn(box, "p-4")}>
          <h2 className="text-sm font-medium">The leave policy</h2>
          <ul className="mt-2 grid gap-1.5 text-sm">
            {policy.leave_types.map((t) => (
              <li key={t.id}>
                <b>{t.name}</b>: {t.paid ? (t.days ? `${t.days} days a year` : "paid") : "unpaid, the day's pay is cut"}
                {t.notice_days ? `, ${t.notice_days} day${t.notice_days === 1 ? "" : "s"} notice` : ""}
                {t.max_run ? `, at most ${t.max_run} at a time` : ""}
                {t.note ? <span className="block text-xs text-muted-foreground">{t.note}</span> : null}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">
            Off days ({policy.week_off.map((d) => DAYS[d]).join(", ") || "none"}) and holidays are not counted. You can ask for leave up to {policy.backdate_days} days back; older, ask HR.
            {upcoming.length ? ` Next holidays: ${upcoming.map((h) => `${h.name} (${dayText(h.date)})`).join(", ")}.` : ""}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">Absent and unpaid days are cut from pay under the company policy, and each cut shows on your payslip. HR looks at late days; nothing is cut for them by itself.</p>
        </section>
      </div>
      <section className={cn(box, "p-4")}>
        <h2 className="text-sm font-medium">Your requests ({mine.length})</h2>
        <div className="mt-2 overflow-x-auto">
          <LeaveTable rows={mine} policy={policy} mode="mine" back="/profile?tab=leave" today={today} empty="You have not asked for leave this year." />
        </div>
      </section>
    </div>
  );
}
