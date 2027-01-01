import Link from "next/link";
import { AttendanceChart, WorkChart } from "@/components/charts";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DayStatePill, Empty, Heading, MeetingPill, NotSetUp, Notice, PersonCell, PriorityPill, Stat, StatGrid, TableCard, count, dayText, monthText, pct, rateTone, timeText, whenText } from "@/components/workforce/ui";
import { person, requireModule } from "@/lib/access";
import { addDays, pktToday } from "@/lib/hr/leave";
import { dayBoard, getPayrun, rangeBoard } from "@/lib/live/workforce";
import { getHr } from "@/lib/live/hr";
import { listMeetings } from "@/lib/records/meetings";
import { listTasks } from "@/lib/records/tasks";
import { isOpenTask } from "@/lib/tasks-rules";
import { seesWorkforcePay } from "@/lib/workforce/access";
import { meetingStatus } from "@/lib/workforce/meetings";
import { monthsBack, taskMonth, teamStats } from "@/lib/workforce/performance";
import { dayCounts } from "@/lib/workforce/shifts";

export const dynamic = "force-dynamic";

/** The time of this request (kept in a function so the render stays pure for the linter). */
function requestTime() {
  return Date.now();
}

const nameOf = (email: string) => person(email)?.name || email.split("@")[0];

export default async function WorkforcePage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const email = await requireModule("workforce");
  const q = await searchParams;
  const now = requestTime();
  const today = pktToday(now);
  const [board, range, tasks, meetings, hr] = await Promise.all([
    dayBoard(today, now),
    rangeBoard(addDays(today, -13), today, undefined, now),
    listTasks().catch(() => null),
    listMeetings(new Date(now - 3 * 3_600_000).toISOString(), new Date(now + 7 * 86_400_000).toISOString()),
    getHr(),
  ]);
  const period = hr.ok ? hr.period : "";
  const payrun = period ? await getPayrun(period) : null;
  const counts = dayCounts(board.lines.map((l) => l.verdict));
  const attention = board.lines.filter((l) => l.verdict.state === "late" || l.verdict.state === "not_seen" || l.verdict.state === "waiting").sort((a, b) => a.verdict.state.localeCompare(b.verdict.state) || a.person.name.localeCompare(b.person.name));
  const team = tasks ? teamStats(tasks, today) : null;
  const overdue = (tasks || []).filter((t) => isOpenTask(t) && !!t.due && t.due < today).sort((a, b) => a.due.localeCompare(b.due));
  const coming = meetings.rows.filter((m) => ["upcoming", "ongoing"].includes(meetingStatus(m, now)));
  const todays = coming.filter((m) => pktToday(Date.parse(m.starts_at)) === today);
  const noShift = board.people.filter((p) => !p.shift).length;
  const noLogin = board.people.filter((p) => !p.email).length;
  const paid = payrun ? Object.values(payrun.rows).filter((r) => r.status === "paid").length : 0;
  const onRun = payrun ? Object.keys(payrun.rows).length : 0;

  const byDay = range.days.map((day) => {
    const lines = [...range.byPerson.values()].flatMap((l) => l.filter((x) => x.day === day));
    const n = (s: string) => lines.filter((l) => l.verdict.state === s).length;
    return { day, onTime: n("on_time"), late: n("late"), notSeen: n("not_seen"), leave: n("leave") };
  });
  const months = monthsBack(today.slice(0, 7), 6).map((month) => {
    const inMonth = (tasks || []).filter((t) => taskMonth(t) === month && t.status !== "cancelled");
    return { month, assigned: inMonth.length, completed: inMonth.filter((t) => t.status === "done").length };
  });

  return (
    <Shell
      title="HR & Workforce"
      email={email}
      info={<>The people, their shifts, their work, their meetings and their pay in one place. Attendance here is worked out from each person&apos;s shift and from where their phone was seen during it; nobody punches in.</>}
    >
      <Notice e={q.e} ok={q.ok} />
      {!board.ok ? (
        <Alert variant="warning" className="mb-4">
          <AlertDescription className="text-inherit">The staff list could not be read: {board.reason} The figures below are empty until it can.</AlertDescription>
        </Alert>
      ) : null}
      {!board.ready ? <NotSetUp what="Shift attendance" className="mt-0 mb-4" /> : null}

      <StatGrid>
        <Stat label="Employees" value={count(board.people.length)} sub={period ? `On the ${monthText(period)} payroll` : undefined} href="/workforce/employees" />
        <Stat label="Signed in today" value={`${counts.signedIn} of ${counts.expected}`} sub={counts.upcoming ? `${counts.upcoming} not due yet` : "Of the people due in"} tone={counts.expected && counts.signedIn === counts.expected ? "good" : "plain"} href="/workforce/attendance" />
        <Stat label="Late today" value={count(counts.late)} tone={counts.late ? "warn" : "plain"} href="/workforce/attendance?state=late" />
        <Stat label="Not seen" value={count(counts.notSeen + counts.waiting)} sub={counts.waiting ? `${counts.waiting} still in their shift` : undefined} tone={counts.notSeen ? "bad" : "plain"} href="/workforce/attendance?state=not_seen" />
        <Stat label="Open tasks" value={team ? count(team.pending) : "–"} sub={team ? `${team.overdue} overdue` : "The tasks could not be read"} tone={team?.overdue ? "warn" : "plain"} href="/workforce/tasks" />
        <Stat label="Meetings today" value={count(todays.length)} sub={`${coming.length} in the next 7 days`} href="/meetings" />
      </StatGrid>

      <StatGrid className="mt-3">
        <Stat label="On leave today" value={count(counts.leave)} href="/workforce/attendance?state=leave" />
        <Stat label="Tasks finished" value={team ? pct(team.rate) : "–"} sub="Of all tasks that are not cancelled" tone={rateTone(team?.rate ?? null)} href="/workforce/performance" />
        <Stat label="Finished on time" value={team ? pct(team.on_time) : "–"} sub="Of finished tasks with a due date" tone={rateTone(team?.on_time ?? null)} href="/workforce/performance" />
        <Stat label="Pay status" value={onRun ? `${paid} of ${onRun} paid` : "Not started"} sub={period ? monthText(period) : "No payroll stored"} tone={onRun && paid === onRun ? "good" : "plain"} href="/workforce/payroll" />
        <Stat label="No shift set" value={count(noShift)} sub="Their attendance cannot be worked out" tone={noShift ? "warn" : "plain"} href="/workforce/settings" />
        <Stat label="No login linked" value={count(noLogin)} sub="No tasks, alerts or location for them" tone={noLogin ? "warn" : "plain"} href="/workforce/employees?login=none" />
      </StatGrid>

      <div className="grid gap-x-6 lg:grid-cols-2">
        <section>
          <Heading action={<Link href="/workforce/attendance" className="underline underline-offset-4">Attendance</Link>}>Late or not seen today</Heading>
          {attention.length ? (
            <TableCard>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Person</TableHead>
                    <TableHead>Shift</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Signed in</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {attention.slice(0, 8).map((l) => (
                    <TableRow key={l.person.id}>
                      <TableCell><PersonCell name={l.person.name} sub={l.person.department} href={`/workforce/employees/${encodeURIComponent(l.person.id)}`} /></TableCell>
                      <TableCell className="text-muted-foreground">{l.person.shift ? `${l.person.shift.start} to ${l.person.shift.end}` : "–"}</TableCell>
                      <TableCell><DayStatePill state={l.verdict.state} lateMins={l.verdict.lateMins} /></TableCell>
                      <TableCell className="tabular-nums">{timeText(l.verdict.inMs)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableCard>
          ) : (
            <Empty title={counts.expected ? "Everyone due in so far has been seen" : "Nobody is due in yet"}>{noShift === board.people.length && board.people.length ? "No shift is set for anyone yet. Set the shifts on Settings and this fills by itself." : "People who are late, or not seen at their place, show here."}</Empty>
          )}
          {attention.length > 8 ? <p className="mt-2 text-xs text-muted-foreground">{attention.length - 8} more on Attendance.</p> : null}
        </section>

        <section>
          <Heading action={<Link href="/meetings" className="underline underline-offset-4">All meetings</Link>}>Upcoming meetings</Heading>
          {!meetings.ready ? (
            <NotSetUp what="Meetings" className="mt-2" />
          ) : coming.length ? (
            <TableCard>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Meeting</TableHead>
                    <TableHead>When</TableHead>
                    <TableHead>Host</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {coming.slice(0, 6).map((m) => (
                    <TableRow key={m.id}>
                      <TableCell className="max-w-56 whitespace-normal"><Link href={`/meetings/${m.id}`} className="font-medium underline-offset-4 hover:underline">{m.title}</Link></TableCell>
                      <TableCell className="tabular-nums">{whenText(m.starts_at)}</TableCell>
                      <TableCell className="text-muted-foreground">{nameOf(m.host)}</TableCell>
                      <TableCell><MeetingPill status={meetingStatus(m, now)} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableCard>
          ) : (
            <Empty title="No meetings in the next 7 days">Schedule one on Meetings. Everyone invited gets an alert.</Empty>
          )}
        </section>
      </div>

      <div className="grid gap-x-6 lg:grid-cols-2">
        <section>
          <Heading>Attendance, last 14 days</Heading>
          <Card className="mt-2">
            <CardContent>
              {byDay.some((d) => d.onTime + d.late + d.notSeen + d.leave > 0) ? <AttendanceChart days={byDay} /> : <p className="py-8 text-center text-sm text-muted-foreground">Nothing to draw yet: no shift day has been worked out in the last 14 days.</p>}
            </CardContent>
          </Card>
        </section>
        <section>
          <Heading>Work finished, last 6 months</Heading>
          <Card className="mt-2">
            <CardContent>
              {months.some((m) => m.assigned) ? <WorkChart months={months} height={220} /> : <p className="py-8 text-center text-sm text-muted-foreground">Nothing to draw yet: no task fell due in the last 6 months.</p>}
            </CardContent>
          </Card>
        </section>
      </div>

      <Heading action={<Link href="/workforce/tasks?status=overdue" className="underline underline-offset-4">All overdue tasks</Link>}>Overdue the longest</Heading>
      {overdue.length ? (
        <TableCard>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Task</TableHead>
                <TableHead>Assigned to</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Was due</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {overdue.slice(0, 6).map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="max-w-md whitespace-normal"><Link href={`/tasks/${encodeURIComponent(t.id)}`} className="font-medium underline-offset-4 hover:underline">{t.title}</Link></TableCell>
                  <TableCell>{nameOf(t.owner)}{t.assignees.length ? <span className="text-muted-foreground"> +{t.assignees.length}</span> : null}</TableCell>
                  <TableCell><PriorityPill priority={t.priority} /></TableCell>
                  <TableCell className="text-red-700 tabular-nums dark:text-red-400">{dayText(t.due)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableCard>
      ) : (
        <Empty title="Nothing is overdue">{tasks ? "Every open task is still inside its due date." : "The tasks could not be read just now."}</Empty>
      )}
      {!seesWorkforcePay(email) ? <p className="mt-6 text-xs text-muted-foreground">Pay by person is shown to HR, finance and the owner only. You see how many people are paid, never an amount.</p> : null}
    </Shell>
  );
}
