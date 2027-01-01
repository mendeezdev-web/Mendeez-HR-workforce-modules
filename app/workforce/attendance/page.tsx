import Link from "next/link";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DayStatePill, Empty, NotSetUp, Notice, PersonCell, Pill, Stat, StatGrid, TableCard, count, dayStateText, longDayText, timeText } from "@/components/workforce/ui";
import { requireModule } from "@/lib/access";
import { addDays, isDay, pktToday } from "@/lib/hr/leave";
import { agreed, dayBoard, getWfConsents } from "@/lib/live/workforce";
import type { WfDayState } from "@/lib/types";
import { seesLocation } from "@/lib/workforce/access";
import type { BoardLine } from "@/lib/workforce/board";
import { dayCounts } from "@/lib/workforce/shifts";

export const dynamic = "force-dynamic";

type Search = { e?: string; ok?: string; day?: string; state?: string; dept?: string; q?: string; page?: string };
const STATES: WfDayState[] = ["on_time", "late", "waiting", "not_seen", "upcoming", "leave", "off", "holiday", "no_shift"];

function requestTime() {
  return Date.now();
}

/** Where the person's phone was seen last, in words. Never a point: those are on the person's own page, for the few who may see them. */
function where(l: BoardLine, tracking: boolean, hasAgreed: boolean, now: number): { text: string; tone: "good" | "warn" | "muted" | "info" } {
  if (!l.person.email) return { text: "No login", tone: "muted" };
  if (!tracking) return { text: "Switch is off", tone: "muted" };
  if (!hasAgreed) return { text: "Not agreed", tone: "muted" };
  if (l.lastAtMs == null) return { text: "No reading", tone: "muted" };
  const ago = Math.max(0, Math.round((now - l.lastAtMs) / 60_000));
  const when = ago < 60 ? `${ago} min ago` : timeText(l.lastAtMs);
  return l.lastInside ? { text: `At their place, ${when}`, tone: "good" } : { text: `Away from it, ${when}`, tone: "warn" };
}

export default async function AttendancePage({ searchParams }: { searchParams: Promise<Search> }) {
  const email = await requireModule("workforce");
  const q = await searchParams;
  const now = requestTime();
  const today = pktToday(now);
  const day = q.day && isDay(q.day) && q.day <= today ? q.day : today;
  const [board, consents] = await Promise.all([dayBoard(day, now), getWfConsents()]);
  const counts = dayCounts(board.lines.map((l) => l.verdict));
  const depts = [...new Set(board.people.map((p) => p.department).filter(Boolean))].sort();
  const find = (q.q || "").trim().toLowerCase();
  const wanted = q.state === "not_seen" ? ["not_seen", "waiting"] : q.state ? [q.state] : null;
  const lines = board.lines
    .filter((l) => (!wanted || wanted.includes(l.verdict.state)) && (!q.dept || l.person.department === q.dept) && (!find || l.person.name.toLowerCase().includes(find) || l.person.id.toLowerCase().includes(find)))
    .sort((a, b) => STATES.indexOf(a.verdict.state) - STATES.indexOf(b.verdict.state) || a.person.name.localeCompare(b.person.name));
  const page = slicePage(lines, readPage(q.page));
  const keep = { day: q.day, state: q.state, dept: q.dept, q: q.q };
  const sharing = board.people.filter((p) => p.email && agreed(consents[p.email])).length;

  return (
    <Shell
      title="Attendance & Location"
      email={email}
      info={
        <>
          Nobody punches in. A person is signed in the first time their phone is seen at their own shop or office during their shift (from the run-up before it), and signed out when the shift ends. Their own fingerprint check-in counts too.
          Location is read only for a person who agreed to it, only during their own shift, and only while the app is open on their phone.
        </>
      }
    >
      <Notice e={q.e} ok={q.ok} />
      {!board.ok ? (
        <Alert variant="warning" className="mb-4">
          <AlertDescription className="text-inherit">The staff list could not be read: {board.reason}</AlertDescription>
        </Alert>
      ) : null}
      {!board.ready ? <NotSetUp what="Shift attendance" className="mt-0 mb-4" /> : null}
      {board.ready && !board.settings.tracking_on ? (
        <Alert className="mb-4">
          <AlertDescription>
            The location switch is off, so nobody&apos;s phone is asked for its location. Until HR turns it on in <Link href="/workforce/settings" className="underline underline-offset-4">Settings</Link>, a person counts as signed in only from their own fingerprint check-in.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-heading text-lg font-semibold tracking-tight">{longDayText(day)}{day === today ? ", today" : ""}</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link href={pageHref("/workforce/attendance", { ...keep, day: addDays(day, -1) }, 1)} className="underline underline-offset-4">Day before</Link>
          {day < today ? <Link href={pageHref("/workforce/attendance", { ...keep, day: addDays(day, 1) === today ? undefined : addDays(day, 1) }, 1)} className="underline underline-offset-4">Day after</Link> : null}
          {day !== today ? <Link href={pageHref("/workforce/attendance", { ...keep, day: undefined }, 1)} className="underline underline-offset-4">Today</Link> : null}
        </div>
      </div>

      <StatGrid className="mt-3">
        <Stat label="Due in" value={count(counts.expected)} sub={`${counts.off} off, ${counts.leave} on leave`} />
        <Stat label="Signed in" value={count(counts.signedIn)} tone={counts.expected && counts.signedIn === counts.expected ? "good" : "plain"} />
        <Stat label="On time" value={count(counts.signedIn - counts.late)} tone="good" />
        <Stat label="Late" value={count(counts.late)} tone={counts.late ? "warn" : "plain"} />
        <Stat label="Not seen" value={count(counts.notSeen + counts.waiting)} sub={counts.waiting ? `${counts.waiting} still in their shift` : undefined} tone={counts.notSeen ? "bad" : "plain"} />
        <Stat label="Sharing location" value={`${sharing} of ${board.people.length}`} sub={board.settings.tracking_on ? "Agreed on My workspace" : "The switch is off"} />
      </StatGrid>

      <form method="get" className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <Input name="day" type="date" defaultValue={day} max={today} aria-label="Day" />
        <Input name="q" defaultValue={q.q} placeholder="Name or ID" aria-label="Search people" />
        <NativeSelect name="state" defaultValue={q.state || ""} className="w-full" aria-label="Status">
          <NativeSelectOption value="">Every status</NativeSelectOption>
          {STATES.filter((s) => s !== "waiting").map((s) => <NativeSelectOption key={s} value={s}>{dayStateText(s)}</NativeSelectOption>)}
        </NativeSelect>
        <NativeSelect name="dept" defaultValue={q.dept || ""} className="w-full" aria-label="Department">
          <NativeSelectOption value="">All departments</NativeSelectOption>
          {depts.map((d) => <NativeSelectOption key={d} value={d}>{d}</NativeSelectOption>)}
        </NativeSelect>
        <Button type="submit" variant="outline" className="w-fit">Apply</Button>
      </form>

      {page.total ? (
        <TableCard className="mt-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead>Shift</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Signed in</TableHead>
                <TableHead>Signed out</TableHead>
                <TableHead>Location</TableHead>
                <TableHead>Readings</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.rows.map((l) => {
                const w = where(l, board.settings.tracking_on, !!l.person.email && agreed(consents[l.person.email]), now);
                return (
                  <TableRow key={l.person.id}>
                    <TableCell><PersonCell name={l.person.name} sub={[l.person.department, l.person.branch].filter(Boolean).join(", ")} href={`/workforce/employees/${encodeURIComponent(l.person.id)}?tab=attendance`} /></TableCell>
                    <TableCell className="text-muted-foreground tabular-nums">{l.person.shift ? `${l.person.shift.start} to ${l.person.shift.end}` : "–"}</TableCell>
                    <TableCell><DayStatePill state={l.verdict.state} lateMins={l.verdict.lateMins} /></TableCell>
                    <TableCell className="tabular-nums">{timeText(l.verdict.inMs)}{l.checkedIn && l.verdict.inMs ? <span className="text-xs text-muted-foreground"> check-in</span> : null}</TableCell>
                    <TableCell className="tabular-nums">{l.verdict.outMs ? timeText(l.verdict.outMs) : "–"}</TableCell>
                    <TableCell>{day === today ? <Pill tone={w.tone}>{w.text}</Pill> : <span className="text-muted-foreground">{l.pings ? `${l.pings - l.outside} of ${l.pings} at their place` : "–"}</span>}</TableCell>
                    <TableCell className="tabular-nums">{l.pings || "–"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableCard>
      ) : (
        <Empty title={board.people.length ? "Nobody matches these filters" : "No employees yet"} className="mt-4">{board.people.length ? "Clear a filter, or pick another day." : "The list comes from the payroll file on HR."}</Empty>
      )}
      <Pager {...page} href={(n) => pageHref("/workforce/attendance", keep, n)} />
      <p className="mt-3 text-xs text-muted-foreground">
        {seesLocation(email) ? "You can open a person to see the readings of a day: the time, and how far from their place the phone was." : "You see whether a person was seen at their place, and when. Where exactly a phone was is shown to HR, the owner and the tech master only."}
        {" "}&quot;Not seen&quot; means the shift ran and the phone was never read at the place; it is not &quot;absent&quot;. HR marks absences on the HR month sheet, and pay cuts come from there, not from this page.
      </p>
    </Shell>
  );
}
