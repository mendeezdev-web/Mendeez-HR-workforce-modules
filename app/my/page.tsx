import Link from "next/link";
import { Disclosure } from "@/components/disclosure";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { InstallApp } from "@/components/install-app";
import { DeviceAlerts } from "@/components/workforce/device-alerts";
import { PhoneLocation } from "@/components/workforce/phone-location";
import { Avatar, DayStatePill, Heading, MeetingPill, Notice, PayPill, Pill, PriorityPill, Stat, StatGrid, TaskStatusPill, count, dayText, monthText, pct, rateTone, rs, timeText, whenText } from "@/components/workforce/ui";
import { agreeLocationAction, withdrawLocationAction } from "@/lib/actions/workforce";
import { canOpen, person } from "@/lib/access";
import { addDays, pktToday } from "@/lib/hr/leave";
import { myPay } from "@/lib/live/my-pay";
import { agreed, deviceOf, getPayrun, getReviews, getWfConsents, ownPlace, rangeBoard, rosterPersonOf } from "@/lib/live/workforce";
import { listMeetings } from "@/lib/records/meetings";
import { listTasks } from "@/lib/records/tasks";
import { alertsPage } from "@/lib/services/alerts";
import { requireUser } from "@/lib/session";
import { isOpenTask } from "@/lib/tasks-rules";
import { inMeeting, meetingStatus } from "@/lib/workforce/meetings";
import { isTaskFor, monthsBack, reviewScore, taskMonth, taskStats } from "@/lib/workforce/performance";
import { shiftMoment, shiftText } from "@/lib/workforce/shifts";

export const dynamic = "force-dynamic";

function requestTime() {
  return Date.now();
}

const PHASE_TEXT = { off: "No shift today", before: "Your shift has not started", early: "Your shift starts soon", on: "You are on shift", after: "Your shift is over" } as const;

export default async function MyWorkspacePage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const email = await requireUser();
  const q = await searchParams;
  const now = requestTime();
  const today = pktToday(now);
  const month = today.slice(0, 7);
  const who = person(email);
  const { me, settings } = await rosterPersonOf(email);
  const [tasks, meetings, alerts, consents, place, range, pay, reviewDocs, phoneSince] = await Promise.all([
    listTasks().catch(() => null),
    listMeetings(new Date(now - 6 * 3_600_000).toISOString(), new Date(now + 14 * 86_400_000).toISOString()),
    alertsPage(email, { offset: 0, size: 5 }).catch(() => null),
    getWfConsents(),
    ownPlace(email).catch(() => null),
    me ? rangeBoard(today, today, [me.id], now) : Promise.resolve(null),
    me ? myPay(me.id) : Promise.resolve(null),
    me ? Promise.all(monthsBack(month, 3).map((m) => getReviews(m))) : Promise.resolve([]),
    deviceOf(email),
  ]);
  const name = me?.name || who?.name || email.split("@")[0];
  const hour = Number(new Date(now + 5 * 3_600_000).toISOString().slice(11, 13));
  const moment = shiftMoment(me?.shift || null, now, settings.early_mins);
  const line = me && range ? range.byPerson.get(me.id)?.[0] : undefined;
  const hasAgreed = agreed(consents[email.toLowerCase()]);
  const mine = (tasks || []).filter((t) => isTaskFor(t, email));
  const open = mine.filter(isOpenTask).sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
  const overdue = open.filter((t) => t.due && t.due < today);
  const soon = open.filter((t) => t.due && t.due >= today && t.due <= addDays(today, 7));
  const stats = taskStats(mine.filter((t) => taskMonth(t) === month), email, today);
  const coming = meetings.rows.filter((m) => inMeeting(m, email, me?.department || "") && ["upcoming", "ongoing"].includes(meetingStatus(m, now)));
  const latestPay = pay?.ok ? pay.rows[0] : undefined;
  const payStatus = latestPay && me ? (await getPayrun(latestPay.period)).rows[me.id] : undefined;
  const shared = reviewDocs.flatMap((d) => d.reviews).filter((r) => me && r.employee_id === me.id && r.shared).sort((a, b) => b.at.localeCompare(a.at));
  const canTasks = canOpen(email, "tasks");

  const locationText = !me
    ? "Your login is not linked to your employee record yet, so nothing is read."
    : !me.shift
      ? "No shift is set for you, so nothing is read."
      : !settings.tracking_on
        ? "The company has not turned location on. Nothing is read."
        : !hasAgreed
          ? "You have not agreed, so nothing is read."
          : moment.phase === "on" || moment.phase === "early"
            ? line?.lastAtMs
              ? `Being read during your shift. Last read at ${timeText(line.lastAtMs)}: ${line.lastInside ? "at your place" : "away from your place"}.`
              : "Being read during your shift. No reading yet: keep this app open and allow location when the phone asks."
            : "Not being read now: it is read only during your shift.";

  return (
    <Shell title="My workspace" email={email} info={<>Your own day: your shift, your tasks and deadlines, your meetings, your alerts, your pay status and how your work is going. Only you see this page.</>}>
      <Notice e={q.e} ok={q.ok} />

      <Card>
        <CardContent className="flex flex-wrap items-center gap-4">
          <Avatar name={name} size="lg" />
          <div className="min-w-0 flex-1 basis-60">
            <p className="font-heading text-xl font-semibold tracking-tight">Good {hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"}, {name.split(/\s+/)[0]}</p>
            <p className="text-muted-foreground">{me ? [me.designation, me.department].filter(Boolean).join(", ") || `Employee ${me.id}` : "HR has not linked this login to your employee record yet. Your shift and pay show once they do."}</p>
          </div>
          <Link href="/profile" className="text-sm underline underline-offset-4">My profile, pay and leave</Link>
        </CardContent>
      </Card>

      <StatGrid className="mt-4 xl:grid-cols-4">
        <Stat label="Today's shift" value={me?.shift ? `${me.shift.start} to ${me.shift.end}` : "None set"} sub={me?.shift ? `${me.shift.name}. ${PHASE_TEXT[moment.phase]}.` : me ? "Ask HR to set your shift" : undefined} />
        <Stat label="Attendance today" value={line ? <DayStatePill state={line.verdict.state} lateMins={line.verdict.lateMins} /> : "–"} sub={line?.verdict.inMs ? `Signed in at ${timeText(line.verdict.inMs)}${line.verdict.outMs ? `, signed out at ${timeText(line.verdict.outMs)}` : ""}` : "Signed in by itself when you are seen at your place"} />
        <Stat label="Open tasks" value={tasks ? count(open.length) : "–"} sub={tasks ? `${overdue.length} overdue, ${soon.length} due this week` : "The tasks could not be read"} tone={overdue.length ? "bad" : "plain"} href={canTasks ? "/tasks" : undefined} />
        <Stat label="Unread alerts" value={alerts ? count(alerts.unread) : "–"} tone={alerts?.unread ? "warn" : "plain"} href="/notifications" />
      </StatGrid>

      <div className="grid gap-x-6 lg:grid-cols-2">
        <section>
          <Heading action={canTasks ? <Link href="/tasks" className="underline underline-offset-4">All my tasks</Link> : null}>My tasks and deadlines</Heading>
          {open.length ? (
            <Card className="mt-2 py-0">
              <CardContent className="px-0">
                <ul className="divide-y">
                  {open.slice(0, 7).map((t) => (
                    <li key={t.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                      <span className="min-w-0 flex-1 basis-48">
                        {canTasks ? <Link href={`/tasks/${encodeURIComponent(t.id)}`} className="font-medium underline-offset-4 hover:underline">{t.title}</Link> : <span className="font-medium">{t.title}</span>}
                        <span className="block text-xs text-muted-foreground">{t.due ? `Due ${dayText(t.due)}` : "No due date"}, from {person(t.createdBy || t.assignedBy)?.name || "someone"}</span>
                      </span>
                      <PriorityPill priority={t.priority} />
                      <TaskStatusPill status={t.status} overdue={!!t.due && t.due < today} />
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">{tasks ? "No open tasks. A task given to you shows here, and you get an alert." : "The tasks could not be read just now."}</p>
          )}
          {open.length > 7 ? <p className="mt-2 text-xs text-muted-foreground">{open.length - 7} more on Tasks.</p> : null}
        </section>

        <section>
          <Heading action={<Link href="/meetings" className="underline underline-offset-4">All my meetings</Link>}>Upcoming meetings</Heading>
          {coming.length ? (
            <Card className="mt-2 py-0">
              <CardContent className="px-0">
                <ul className="divide-y">
                  {coming.slice(0, 6).map((m) => (
                    <li key={m.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                      <span className="min-w-0 flex-1 basis-48">
                        <Link href={`/meetings/${m.id}`} className="font-medium underline-offset-4 hover:underline">{m.title}</Link>
                        <span className="block text-xs text-muted-foreground">{whenText(m.starts_at)}, hosted by {person(m.host)?.name || m.host}{m.recorded ? ". Will be recorded." : ""}</span>
                      </span>
                      <MeetingPill status={meetingStatus(m, now)} />
                      {m.link ? <a href={m.link} target="_blank" rel="noopener noreferrer" className="text-sm font-medium underline underline-offset-4">Join</a> : null}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">{meetings.ready ? "No meetings in the next two weeks." : "Meetings are not set up yet."}</p>
          )}
        </section>
      </div>

      <div className="grid gap-x-6 lg:grid-cols-2">
        <section>
          <Heading action={<Link href="/notifications" className="underline underline-offset-4">All alerts</Link>}>Latest alerts</Heading>
          {alerts?.rows.length ? (
            <Card className="mt-2 py-0">
              <CardContent className="px-0">
                <ul className="divide-y">
                  {alerts.rows.slice(0, 5).map((a) => (
                    <li key={a.id}>
                      <Link href={a.url} className="flex gap-2.5 px-4 py-2.5 hover:bg-muted/60">
                        <span className={`mt-2 size-2 shrink-0 rounded-full ${a.read_at ? "bg-transparent" : "bg-red-600"}`} aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{a.title}</span>
                          <span className="block text-xs text-muted-foreground">{whenText(a.at)}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">No alerts yet.</p>
          )}
          <div className="mt-3"><DeviceAlerts email={email} /></div>
          <InstallApp className="mt-3" />
        </section>

        <section id="performance" className="scroll-mt-16">
          <Heading>My work this month</Heading>
          <StatGrid className="mt-2 grid-cols-3 md:grid-cols-3 xl:grid-cols-3">
            <Stat label="Tasks" value={count(stats.assigned)} sub={`${stats.completed} finished`} />
            <Stat label="Finished" value={pct(stats.rate)} tone={rateTone(stats.rate)} />
            <Stat label="On time" value={pct(stats.on_time)} tone={rateTone(stats.on_time)} />
          </StatGrid>
          {shared[0] ? (
            <Card size="sm" className="mt-3">
              <CardContent>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">Latest evaluation</p>
                  <Pill tone="info">{reviewScore(shared[0].scores, settings.criteria) ?? "–"} of 5</Pill>
                  <span className="ml-auto text-xs text-muted-foreground">{person(shared[0].by)?.name || "Your manager"}, {whenText(shared[0].at)}</span>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{settings.criteria.filter((c) => shared[0].scores[c.id]).map((c) => `${c.name} ${shared[0].scores[c.id]}`).join(" · ")}</p>
                {shared[0].comment ? <p className="mt-2 whitespace-pre-line">{shared[0].comment}</p> : null}
              </CardContent>
            </Card>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">No evaluation has been shared with you yet.</p>
          )}
          <p className="mt-2 text-xs text-muted-foreground">You are scored on: {settings.criteria.map((c) => c.name).join(", ")}. Where you were during a shift is never part of it.</p>
        </section>
      </div>

      <div className="grid gap-x-6 lg:grid-cols-2">
        <section>
          <Heading action={<Link href="/profile?tab=pay" className="underline underline-offset-4">My pay slip</Link>}>My pay</Heading>
          <Card className="mt-2">
            <CardContent>
              {latestPay ? (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                  <div>
                    <p className="text-xs text-muted-foreground">{monthText(latestPay.period)}, net on the payroll file</p>
                    <p className="text-2xl font-semibold tabular-nums">{rs(latestPay.e.net)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Status</p>
                    <p className="mt-1">{payStatus ? <PayPill status={payStatus.status} /> : <Pill tone="muted">No status yet</Pill>}{payStatus?.paid_on ? <span className="ml-2 text-sm text-muted-foreground">on {dayText(payStatus.paid_on)}</span> : null}</p>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{!me ? "Your pay shows here once HR links your login to your employee record." : pay && !pay.ok ? pay.reason : "You are not on a stored payroll month yet."}</p>
              )}
              <p className="mt-3 text-xs text-muted-foreground">Only you, HR and finance see your pay. The full slip, with added pay and cuts, is on My profile.</p>
            </CardContent>
          </Card>
        </section>

        <section id="location" className="scroll-mt-16">
          <Heading>My location during shifts</Heading>
          <Card className="mt-2">
            <CardContent className="grid gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Pill tone={hasAgreed && settings.tracking_on ? "good" : "muted"}>{hasAgreed ? (settings.tracking_on ? "You agreed" : "You agreed, but it is off for the company") : "Not agreed"}</Pill>
                {me?.shift ? <span className="text-sm text-muted-foreground">Shift: {shiftText(me.shift)}</span> : null}
                {place ? <span className="text-sm text-muted-foreground">Your place: {place.name}</span> : <span className="text-sm text-muted-foreground">No place is set for you yet</span>}
              </div>
              <p>{locationText}</p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                <li>It is read only during your own shift (from {settings.early_mins} minutes before it), and only while this app is open on your phone, unless you turn on the closed app yourself in the Android app. Never at home, never on a day off.</li>
                <li>What is kept: the time, the point, and how far it was from your own shop or office. It signs you in by itself, so you do not punch in.</li>
                <li>Who sees it: you. HR, the owner and the tech master see the points. Other managers see only whether you were seen at your place, and when.</li>
                <li>It is deleted after {settings.keep_days} days. It is not used to score your performance or to cut your pay.</li>
                <li>You can take your agreement back here at any time.</li>
              </ul>
              {!hasAgreed ? (
                <form action={agreeLocationAction} className="grid gap-3">
                  <Label className="flex items-start gap-2 leading-normal font-normal">
                    <Checkbox name="agree" required className="mt-0.5" />
                    <span>I have read the above and agree to my location being read during my shifts.</span>
                  </Label>
                  <Button type="submit" className="w-fit">Agree</Button>
                </form>
              ) : (
                <PhoneLocation since={phoneSince} every={settings.ping_every_mins} />
              )}
              {!hasAgreed ? null : (
                <Disclosure summary="Take my agreement back" triggerClassName="py-1 text-sm text-muted-foreground" contentClassName="pb-0">
                  <form action={withdrawLocationAction} className="grid gap-3">
                    <Label className="flex items-start gap-2 leading-normal font-normal">
                      <Checkbox name="erase" className="mt-0.5" />
                      <span>Also delete the location history kept for me</span>
                    </Label>
                    <Button type="submit" variant="outline" className="w-fit">Stop reading my location</Button>
                  </form>
                </Disclosure>
              )}
            </CardContent>
          </Card>
        </section>
      </div>
    </Shell>
  );
}
