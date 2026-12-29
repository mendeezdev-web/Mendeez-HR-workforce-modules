// HR > Overview, top: who is late (today and this month) and everything that needs HR's attention: requests waiting,
// repeat lates and absences, pay cuts not posted, probation and contract dates, empty leave balances, missing links and
// data, and setup that is not finished. Every line links to where it is fixed. Read-only.
import type { HrEmployee, HrSnapshot } from "@/lib/types";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { box, monthText, rs } from "@/components/hr/people-ui";
import { balances, daysBetween, pktToday } from "@/lib/hr/leave";
import { getFiles, getLeaveDoc, getPayDoc, getPolicy } from "@/lib/live/hr-docs";
import { computeMonth } from "@/lib/live/hr-people";
import { readStaffLogins } from "@/lib/services/staff-logins";
import { HR_LATE_REPEAT } from "@/lib/constants";
import { getChanges } from "@/lib/live/hr-changes";
import { cn } from "@/lib/utils";

type Level = "high" | "medium" | "low";
type Issue = { level: Level; text: string; href: string; cta: string };

const ORDER: Record<Level, number> = { high: 0, medium: 1, low: 2 };
const TONE: Record<Level, "destructive" | "secondary" | "outline"> = { high: "destructive", medium: "secondary", low: "outline" };
const LABEL: Record<Level, string> = { high: "Act now", medium: "Soon", low: "Tidy up" };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const names = (list: string[], max = 3) => (list.length <= max ? list.join(", ") : `${list.slice(0, max).join(", ")} and ${list.length - max} more`);

export async function Issues({ d }: { d: HrSnapshot }) {
  const today = pktToday();
  const month = today.slice(0, 7);
  const employees: HrEmployee[] = d.employees;
  const [m, policy, leave, files, logins, pay, changes] = await Promise.all([
    computeMonth(month),
    getPolicy(),
    getLeaveDoc(today.slice(0, 4)),
    getFiles(),
    readStaffLogins().catch(() => ({}) as Record<string, { employee_id: string }>),
    getPayDoc(month),
    getChanges(),
  ]);
  const issues: Issue[] = [];
  const cut = policy.pay_cut;

  // ---- lates ----
  const lateToday = m.rows.filter((r) => ["late", "half"].includes(r.att.days.find((x) => x.day === today)?.state || ""));
  const lateRows = m.rows.filter((r) => r.att.late + r.att.half > 0).sort((a, b) => b.att.late + b.att.half - (a.att.late + a.att.half) || b.att.late_mins - a.att.late_mins);

  if (lateToday.length) issues.push({ level: "medium", text: `${plural(lateToday.length, "person")} late today: ${names(lateToday.map((r) => r.e.name))}.`, href: "/hr?tab=attendance", cta: "Month sheet" });
  const repeat = m.rows.filter((r) => r.att.late >= HR_LATE_REPEAT);
  if (repeat.length) issues.push({ level: "medium", text: `${plural(repeat.length, "person was", "people were")} late ${HR_LATE_REPEAT} days or more this month: ${names(repeat.map((r) => `${r.e.name} (${r.att.late})`))}. No pay is cut for it unless HR adds a pay item.`, href: "/hr?tab=checkins", cta: "Late check-ins" });
  const absent = m.rows.filter((r) => r.att.absent > 0);
  if (absent.length) issues.push({ level: "medium", text: `${plural(absent.length, "person", "people")} marked absent this month (${absent.reduce((s, r) => s + r.att.absent, 0)} days): ${names(absent.map((r) => r.e.name))}.`, href: "/hr?tab=attendance", cta: "Month sheet" });
  const norec = m.rows.filter((r) => r.att.recorded && r.att.none >= 3);
  if (norec.length) issues.push({ level: "medium", text: `${plural(norec.length, "person", "people")} with 3 or more past days that have no check-in and no mark: ${names(norec.map((r) => `${r.e.name} (${r.att.none})`))}. Mark them present, absent or on duty.`, href: "/hr?tab=attendance", cta: "Mark days" });

  // ---- pay cuts ----
  const held = changes.filter((r) => r.status === "waiting" || r.unfinished).length;
  if (held) issues.push({ level: "medium", text: `${plural(held, "change waits", "changes wait")} for Ata or finance and ${held === 1 ? "is" : "are"} not in anybody's pay yet.`, href: "/hr?tab=changes", cta: "Pay approvals" });
  const previewTotal = m.rows.reduce((s, r) => s + r.cut.amount, 0);
  const postedTotal = pay.items.filter((i) => i.source === "policy").reduce((s, i) => s + i.amount, 0);
  if (previewTotal > 0 && postedTotal !== previewTotal) issues.push({ level: "medium", text: postedTotal ? `Pay cuts posted for ${monthText(month)} (${rs(postedTotal)}) differ from what the policy works out now (${rs(previewTotal)}).` : `Pay cuts of ${rs(previewTotal)} for ${monthText(month)} are worked out but not posted to the payslips.`, href: `/hr?tab=payitems&period=${month}`, cta: "Post cuts" });
  const capped = m.rows.filter((r) => r.cut.capped);
  if (capped.length) issues.push({ level: "low", text: `${plural(capped.length, "cut")} hit the ${cut.max_cut_pct}% cap: ${names(capped.map((r) => r.e.name))}.`, href: `/hr?tab=payitems&period=${month}`, cta: "Review" });

  // ---- leave ----
  const waiting = leave.requests.filter((r) => r.status === "pending");
  if (waiting.length) {
    const oldest = Math.max(...waiting.map((r) => daysBetween(r.at.slice(0, 10), today)));
    issues.push({ level: oldest >= 2 ? "high" : "medium", text: `${plural(waiting.length, "leave request")} waiting for a decision${oldest >= 1 ? `, the oldest for ${plural(oldest, "day")}` : ""}.`, href: "/hr?tab=requests", cta: "Decide" });
  }
  const joined = new Map(employees.map((e) => [String(e.id).trim(), e.doj]));
  const empty = employees.filter((e) => balances(leave, String(e.id).trim(), Number(today.slice(0, 4)), joined.get(String(e.id).trim()), policy).some((b) => b.left <= 0));
  if (empty.length) issues.push({ level: "low", text: `${plural(empty.length, "person", "people")} with no days left in at least one paid leave type: ${names(empty.map((e) => e.name))}.`, href: "/hr?tab=requests", cta: "Balances" });

  // ---- dates in HR files ----
  const probation: string[] = [];
  const contracts: string[] = [];
  for (const e of employees) {
    const f = files[String(e.id).trim()];
    if (f?.probation_end && !f.confirmed_on && daysBetween(today, f.probation_end) <= 14) probation.push(`${e.name} (${f.probation_end})`);
    if (f?.contract_end && daysBetween(today, f.contract_end) <= 30) contracts.push(`${e.name} (${f.contract_end})`);
  }
  if (probation.length) issues.push({ level: "high", text: `Probation ends within 14 days, not yet confirmed: ${names(probation)}.`, href: "/hr?tab=workforce", cta: "Workforce" });
  if (contracts.length) issues.push({ level: "high", text: `Contract ends within 30 days or has ended: ${names(contracts)}.`, href: "/hr?tab=workforce", cta: "Workforce" });

  // ---- payroll findings ----
  const crit = d.red_flags.filter((f) => f.severity === "Critical").length;
  if (crit) issues.push({ level: "high", text: `${plural(crit, "critical red flag")} in the ${monthText(d.meta.latest_period || month)} payroll.`, href: "/hr?tab=flags", cta: "Red flags" });
  if (d.salary_outliers.length) issues.push({ level: "low", text: `${plural(d.salary_outliers.length, "salary", "salaries")} far from the role median.`, href: "/hr?tab=workforce", cta: "Outliers" });

  // ---- missing data and setup ----
  const linked = new Set(Object.values(logins).map((l) => l.employee_id.trim()).filter(Boolean));
  const unlinked = employees.filter((e) => !linked.has(String(e.id).trim()));
  if (unlinked.length) issues.push({ level: "low", text: `${unlinked.length} of ${employees.length} people on the payroll have no login linked, so they cannot ask for leave or check in.`, href: "/users/staff", cta: "Staff logins" });
  const noDoj = employees.filter((e) => !e.doj);
  if (noDoj.length) issues.push({ level: "low", text: `${plural(noDoj.length, "person", "people")} without a joining date, so first-year leave cannot be pro-rated: ${names(noDoj.map((e) => e.name))}.`, href: "/hr?tab=workforce", cta: "Workforce" });
  if (!m.checkinsReady) issues.push({ level: "high", text: "Phone check-ins are not switched on (the staff_attendance table is missing), so lates come only from days HR marks.", href: "/hr?tab=checkins", cta: "Check-ins" });
  if (!policy.updated_at) issues.push({ level: "medium", text: "The leave and pay-cut policy has never been saved: the starting numbers are in use.", href: "/hr?tab=policy", cta: "Policies" });
  if (!policy.holidays.some((h) => h.date.startsWith(today.slice(0, 4)))) issues.push({ level: "medium", text: `No public holidays are listed for ${today.slice(0, 4)}, so they count as working days.`, href: "/hr?tab=policy", cta: "Add holidays" });
  if (m.fromLatest) issues.push({ level: "low", text: `${monthText(month)} has no payroll file yet: figures use the latest file's people and pay.`, href: "/hr/upload", cta: "Upload" });

  issues.sort((a, b) => ORDER[a.level] - ORDER[b.level]);

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <section className={cn(box, "p-4")}>
        <h2 className="text-sm font-medium">Problems and issues ({issues.length})</h2>
        {issues.length ? (
          <ul className="mt-2 grid gap-2.5">
            {issues.map((i, n) => (
              <li key={n} className="flex items-start gap-2 text-sm">
                <Badge variant={TONE[i.level]} className="mt-0.5 shrink-0">{LABEL[i.level]}</Badge>
                <span className="grow">{i.text}</span>
                <Link href={i.href} className="shrink-0 text-xs underline">{i.cta}</Link>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-sm text-muted-foreground">Nothing needs attention.</p>}
      </section>

      <section className={cn(box, "p-4")}>
        <h2 className="text-sm font-medium">Lates, {monthText(month)} (shift starts {cut.shift_start}, grace {cut.late_grace_mins} min)</h2>
        <p className="mt-1 text-xs text-muted-foreground">{plural(lateToday.length, "person", "people")} late today · {plural(lateRows.reduce((s, r) => s + r.att.late, 0), "late day")} and {plural(lateRows.reduce((s, r) => s + r.att.half, 0), "half day")} this month.{!m.rows.some((r) => r.att.recorded) ? " No check-ins or marks yet this month." : ""}</p>
        <Table className="mt-2">
          <TableHeader>
            <TableRow>
              <TableHead>Person</TableHead>
              <TableHead className="text-right">Late</TableHead>
              <TableHead className="text-right">Half</TableHead>
              <TableHead className="text-right">Minutes</TableHead>
              <TableHead className="text-right">Cut</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lateRows.slice(0, 10).map((r) => {
              const id = String(r.e.id).trim();
              return (
                <TableRow key={id}>
                  <TableCell><Link href={`/hr/person/${encodeURIComponent(id)}?tab=attendance`} className="font-medium hover:underline">{r.e.name}</Link><span className="block text-xs text-muted-foreground">{r.e.branch || r.e.department}</span></TableCell>
                  <TableCell className={cn("text-right tabular-nums", r.att.late >= HR_LATE_REPEAT ? "font-semibold text-destructive" : "")}>{r.att.late || "–"}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.att.half || "–"}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.att.late_mins || "–"}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.cut.amount ? rs(r.cut.amount) : "–"}</TableCell>
                </TableRow>
              );
            })}
            {!lateRows.length ? <TableRow><TableCell colSpan={5} className="text-muted-foreground">No late days recorded this month.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
        {lateRows.length > 10 ? <p className="mt-2 text-xs"><Link href="/hr?tab=attendance" className="underline">All {lateRows.length} on the Month sheet</Link></p> : null}
      </section>
    </div>
  );
}
