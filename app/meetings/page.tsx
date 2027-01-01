import Link from "next/link";
import { Disclosure } from "@/components/disclosure";
import { LinkTabs } from "@/components/link-tabs";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MeetingFields } from "@/components/workforce/meeting-form";
import { Empty, MeetingPill, NotSetUp, Notice, Pill, TableCard, dayText, lengthText, monthText, whenText } from "@/components/workforce/ui";
import { createMeetingAction } from "@/lib/actions/meetings";
import { directory, person } from "@/lib/access";
import { addDays, pktToday } from "@/lib/hr/leave";
import { getRoster } from "@/lib/live/workforce";
import { listMeetings } from "@/lib/records/meetings";
import { requireUser } from "@/lib/session";
import { managesWorkforce, writesWorkforce } from "@/lib/workforce/access";
import { inMeeting, meetingDay, meetingMinutes, meetingStatus, monthWeeks, seesRecording, shiftMonth } from "@/lib/workforce/meetings";
import { dayStartMs } from "@/lib/workforce/shifts";
import { cn } from "cn";

export const dynamic = "force-dynamic";

type Search = { e?: string; ok?: string; view?: string; q?: string; month?: string; page?: string; new?: string };
const VIEWS = ["upcoming", "past", "calendar", "recordings"] as const;
const VIEW_LABEL: Record<(typeof VIEWS)[number], string> = { upcoming: "Upcoming", past: "Past", calendar: "Calendar", recordings: "Recordings" };

function requestTime() {
  return Date.now();
}

const nameOf = (email: string) => person(email)?.name || email.split("@")[0];

export default async function MeetingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const email = await requireUser();
  const q = await searchParams;
  const now = requestTime();
  const today = pktToday(now);
  const view = VIEWS.find((v) => v === q.view) || "upcoming";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month || "") ? q.month! : today.slice(0, 7);
  const weeks = monthWeeks(month);
  const iso = (ms: number) => new Date(ms).toISOString();
  const [from, to] =
    view === "upcoming"
      ? [iso(now - 12 * 3_600_000), iso(now + 120 * 86_400_000)]
      : view === "past"
        ? [iso(now - 365 * 86_400_000), iso(now)]
        : view === "calendar"
          ? [iso(dayStartMs(weeks[0][0].day)), iso(dayStartMs(addDays(weeks[weeks.length - 1][6].day, 1)))]
          : [iso(now - 730 * 86_400_000), iso(now + 86_400_000)];
  const [read, roster] = await Promise.all([listMeetings(from, to), getRoster()]);
  const manager = managesWorkforce(email);
  const mayWrite = writesWorkforce(email);
  const myDept = roster.people.find((p) => p.email === email.toLowerCase())?.department || "";
  const find = (q.q || "").trim().toLowerCase();
  const mine = read.rows.filter((m) => manager || inMeeting(m, email, myDept));
  const shown = mine.filter((m) => !find || [m.title, m.agenda, m.description, m.summary, m.ai?.summary || "", nameOf(m.host)].some((v) => v.toLowerCase().includes(find)));
  const rows =
    view === "upcoming"
      ? shown.filter((m) => ["upcoming", "ongoing"].includes(meetingStatus(m, now)) || (m.cancelled && Date.parse(m.ends_at) > now))
      : view === "past"
        ? shown.filter((m) => Date.parse(m.ends_at) <= now).reverse()
        : shown;
  const page = slicePage(rows, readPage(q.page));
  const keep = { view: q.view, q: q.q, month: q.month };
  const people = directory().filter((p) => p.active).map((p) => ({ email: p.email, name: p.name }));
  const departments = [...new Set(roster.people.map((p) => p.department).filter(Boolean))].sort();
  const recordings = mine
    .flatMap((m) => m.recordings.filter((r) => seesRecording(r, inMeeting(m, email, myDept), email, manager)).map((r) => ({ m, r })))
    .filter(({ m, r }) => !find || [r.title, m.title].some((v) => v.toLowerCase().includes(find)))
    .sort((a, b) => (b.r.recorded_on || b.m.starts_at).localeCompare(a.r.recorded_on || a.m.starts_at));

  return (
    <Shell title="Meetings" email={email} info={<>{manager ? "Every meeting of the company." : "The meetings you host or are invited to."} A meeting&apos;s page holds its agenda, notes, action items and recordings. The app does not record a call itself: a recording is added as a link to where the meeting platform saved it.</>}>
      <Notice e={q.e} ok={q.ok} />
      {!read.ready ? <NotSetUp what="Meetings" className="mt-0 mb-4" /> : null}

      {mayWrite && read.ready ? (
        <Card className="py-0">
          <CardContent className="px-0">
            <Disclosure key={q.new || ""} defaultOpen={q.new === "1"} summary="Schedule a meeting" triggerClassName="p-4" contentClassName="pb-0">
              <form action={createMeetingAction} className="grid gap-3 p-4 pt-0">
                <MeetingFields people={people} departments={departments} me={email.toLowerCase()} today={today} />
                <Button type="submit" className="w-fit">Schedule meeting</Button>
              </form>
            </Disclosure>
          </CardContent>
        </Card>
      ) : null}

      <LinkTabs label="Meeting views" items={VIEWS.map((v) => ({ href: v === "upcoming" ? "/meetings" : `/meetings?view=${v}`, label: VIEW_LABEL[v], current: v === view }))} />

      {view !== "calendar" ? (
        <form method="get" className="mt-4 flex max-w-md gap-2">
          {view !== "upcoming" ? <input type="hidden" name="view" value={view} /> : null}
          <Input name="q" defaultValue={q.q} placeholder={view === "recordings" ? "Search recordings" : "Search meetings"} aria-label="Search" />
          <Button type="submit" variant="outline">Search</Button>
        </form>
      ) : null}

      {view === "upcoming" || view === "past" ? (
        page.total ? (
          <>
            <TableCard className="mt-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Meeting</TableHead>
                    <TableHead>When</TableHead>
                    <TableHead>Length</TableHead>
                    <TableHead>Host</TableHead>
                    <TableHead>People</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {page.rows.map((m) => {
                    const status = meetingStatus(m, now);
                    return (
                      <TableRow key={m.id} className={m.cancelled ? "opacity-60" : ""}>
                        <TableCell className="max-w-sm whitespace-normal">
                          <Link href={`/meetings/${m.id}`} className="font-medium underline-offset-4 hover:underline">{m.title}</Link>
                          <span className="flex flex-wrap gap-1 pt-0.5">
                            {m.ai?.summary ? <Pill tone="info">Summary</Pill> : null}
                            {m.recordings.length ? <Pill tone="muted">{m.recordings.length} {m.recordings.length === 1 ? "recording" : "recordings"}</Pill> : null}
                            {m.actions.some((a) => !a.done && !a.task_id) ? <Pill tone="warn">{m.actions.filter((a) => !a.done && !a.task_id).length} to assign</Pill> : null}
                          </span>
                        </TableCell>
                        <TableCell className="tabular-nums">{whenText(m.starts_at)}</TableCell>
                        <TableCell className="text-muted-foreground">{lengthText(meetingMinutes(m))}</TableCell>
                        <TableCell>{nameOf(m.host)}</TableCell>
                        <TableCell className="text-muted-foreground">{m.people.length + 1}{m.teams.length ? ` + ${m.teams.join(", ")}` : ""}</TableCell>
                        <TableCell><MeetingPill status={status} /></TableCell>
                        <TableCell>{m.link && (status === "upcoming" || status === "ongoing") ? <a href={m.link} target="_blank" rel="noopener noreferrer" className="text-sm font-medium underline underline-offset-4">Join</a> : null}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableCard>
            <Pager {...page} href={(n) => pageHref("/meetings", keep, n)} />
          </>
        ) : (
          <Empty title={find ? "No meeting matches that search" : view === "upcoming" ? "No upcoming meetings" : "No past meetings"} className="mt-4">
            {view === "upcoming" ? (mayWrite ? "Schedule one above. Everyone invited gets an alert, and a reminder before it starts." : "A meeting you are invited to shows here, and you get an alert for it.") : "Meetings that have ended are listed here for a year."}
          </Empty>
        )
      ) : null}

      {view === "calendar" ? (
        <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <p className="font-heading text-lg font-semibold tracking-tight">{monthText(month)}</p>
            <div className="flex gap-3 text-sm">
              <Link href={`/meetings?view=calendar&month=${shiftMonth(month, -1)}`} className="underline underline-offset-4">Month before</Link>
              <Link href="/meetings?view=calendar" className="underline underline-offset-4">This month</Link>
              <Link href={`/meetings?view=calendar&month=${shiftMonth(month, 1)}`} className="underline underline-offset-4">Month after</Link>
            </div>
          </div>
          <Card className="mt-2 overflow-x-auto py-0">
            <CardContent className="min-w-[44rem] px-0">
              <div className="grid grid-cols-7 border-b text-xs font-medium text-muted-foreground">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="px-2 py-1.5">{d}</div>)}
              </div>
              {weeks.map((week) => (
                <div key={week[0].day} className="grid grid-cols-7 border-b last:border-b-0">
                  {week.map((d) => {
                    const onDay = shown.filter((m) => meetingDay(m) === d.day);
                    return (
                      <div key={d.day} className={cn("min-h-24 border-r p-1.5 last:border-r-0", !d.inMonth && "bg-muted/40 text-muted-foreground")}>
                        <p className={cn("mb-1 w-fit rounded-full px-1.5 text-xs tabular-nums", d.day === today && "bg-primary font-semibold text-primary-foreground")}>{Number(d.day.slice(8))}</p>
                        {onDay.slice(0, 3).map((m) => (
                          <Link key={m.id} href={`/meetings/${m.id}`} title={`${whenText(m.starts_at)}: ${m.title}`} className={cn("mb-0.5 block truncate rounded px-1 py-0.5 text-xs hover:bg-muted", m.cancelled ? "text-muted-foreground line-through" : "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200")}>
                            <span className="tabular-nums">{whenText(m.starts_at).slice(-5)}</span> {m.title}
                          </Link>
                        ))}
                        {onDay.length > 3 ? <p className="px-1 text-xs text-muted-foreground">{onDay.length - 3} more</p> : null}
                      </div>
                    );
                  })}
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      ) : null}

      {view === "recordings" ? (
        recordings.length ? (
          <TableCard className="mt-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Recording</TableHead>
                  <TableHead>Meeting</TableHead>
                  <TableHead>Recorded</TableHead>
                  <TableHead>Length</TableHead>
                  <TableHead>Who can open it</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recordings.slice(0, 200).map(({ m, r }) => (
                  <TableRow key={r.id}>
                    <TableCell><Link href={`/meetings/${m.id}#recordings`} className="font-medium underline-offset-4 hover:underline">{r.title}</Link></TableCell>
                    <TableCell className="max-w-xs truncate text-muted-foreground">{m.title}</TableCell>
                    <TableCell className="tabular-nums">{dayText(r.recorded_on || meetingDay(m))}</TableCell>
                    <TableCell className="text-muted-foreground">{r.duration_mins ? lengthText(r.duration_mins) : "–"}</TableCell>
                    <TableCell>{r.share === "people" ? <Pill tone="info">Everyone in the meeting</Pill> : <Pill tone="muted">Managers{r.shared_with.length ? ` + ${r.shared_with.length}` : ""}</Pill>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableCard>
        ) : (
          <Empty title={find ? "No recording matches that search" : "No recordings yet"} className="mt-4">A recording is added on its meeting&apos;s page, as a link to where the meeting platform saved it. You only see the ones shared with you.</Empty>
        )
      ) : null}
    </Shell>
  );
}
