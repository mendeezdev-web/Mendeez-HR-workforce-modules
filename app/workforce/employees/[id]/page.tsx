import Link from "next/link";
import { notFound } from "next/navigation";
import { WF_EMPLOYMENT_STATUSES, WF_EMPLOYMENT_TYPES } from "@/lib/constants";
import { WorkChart } from "@/components/charts";
import { Disclosure } from "@/components/disclosure";
import { LinkTabs } from "@/components/link-tabs";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, DayStatePill, Empty, Heading, NotSetUp, Notice, PayPill, Pill, PriorityPill, Stat, StatGrid, TableCard, TaskStatusPill, count, dayText, lengthText, longDayText, monthText, pct, rateTone, rs, timeText, whenText } from "@/components/workforce/ui";
import { saveReviewAction, saveWfProfileAction } from "@/lib/actions/workforce";
import { person, requireModule } from "@/lib/access";
import { addDays, pktToday } from "@/lib/hr/leave";
import { myPay } from "@/lib/live/my-pay";
import { agreed, getPayrun, getReviews, getRoster, getWfConsents, pingsOf, rangeBoard } from "@/lib/live/workforce";
import { listTasks } from "@/lib/records/tasks";
import { isStaffEmail } from "@/lib/services/staff-logins";
import { isOpenTask } from "@/lib/tasks-rules";
import { runsWorkforce, seesLocation, seesWorkforcePay, writesWorkforce } from "@/lib/workforce/access";
import { monthOf } from "@/lib/workforce/board";
import { shiftMonth } from "@/lib/workforce/meetings";
import { isTaskFor, monthsBack, reviewScore, taskMonth, taskStats } from "@/lib/workforce/performance";
import { shiftText } from "@/lib/workforce/shifts";

export const dynamic = "force-dynamic";

type Search = { e?: string; ok?: string; tab?: string; month?: string; day?: string };
const TABS = ["overview", "attendance", "tasks", "performance", "pay"] as const;
const TAB_LABEL: Record<(typeof TABS)[number], string> = { overview: "Profile", attendance: "Attendance", tasks: "Tasks", performance: "Performance", pay: "Pay" };

function requestTime() {
  return Date.now();
}

const Field = ({ text, children }: { text: string; children: React.ReactNode }) => (
  <Label className="grid content-start gap-1 leading-normal font-normal">
    <span className="text-muted-foreground">{text}</span>
    {children}
  </Label>
);

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div>
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="mt-0.5 font-medium wrap-anywhere">{children || "–"}</dd>
  </div>
);

export default async function EmployeePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const email = await requireModule("workforce");
  const id = decodeURIComponent((await params).id);
  const q = await searchParams;
  const roster = await getRoster();
  const who = roster.people.find((p) => p.id === id);
  if (!who) notFound();
  const now = requestTime();
  const today = pktToday(now);
  const mayRun = runsWorkforce(email);
  const mayWrite = writesWorkforce(email);
  const seesPay = seesWorkforcePay(email);
  const seesWhere = seesLocation(email);
  const tabs = TABS.filter((t) => t !== "pay" || seesPay);
  const tab = tabs.find((t) => t === q.tab) || "overview";
  const here = `/workforce/employees/${encodeURIComponent(id)}`;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month || "") && q.month! <= today.slice(0, 7) ? q.month! : today.slice(0, 7);
  const manager = roster.people.find((p) => p.id === who.profile.manager_id);
  const reports = roster.people.filter((p) => p.profile.manager_id === who.id);
  const consents = tab === "overview" || tab === "attendance" ? await getWfConsents() : {};
  const sharing = !who.email ? "No login linked, so no location is read" : !roster.settings.tracking_on ? "The company's location switch is off" : agreed(consents[who.email]) ? "Agreed: read during their shift, while the app is open" : "Has not agreed, so no location is read";

  return (
    <Shell title={who.name} email={email}>
      <Link href="/workforce/employees" className="text-sm underline underline-offset-4">Back to employees</Link>
      <Notice e={q.e} ok={q.ok} className="mt-4 mb-0" />

      <Card className="mt-4">
        <CardContent className="flex flex-wrap items-center gap-4">
          <Avatar name={who.name} size="lg" />
          <div className="min-w-0 flex-1 basis-60">
            <p className="font-heading text-xl font-semibold tracking-tight">{who.name}</p>
            <p className="text-muted-foreground">{[who.designation, who.department].filter(Boolean).join(", ") || "No job title on the payroll file"}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Pill tone="plain">ID {who.id}</Pill>
              <Pill tone={who.profile.status && who.profile.status !== "Active" ? "warn" : "good"}>{who.profile.status || "Active"}</Pill>
              {who.profile.type ? <Pill tone="muted">{who.profile.type}</Pill> : null}
              {who.shift ? <Pill tone="info">{who.shift.name}, {shiftText(who.shift)}</Pill> : <Pill tone="warn">No shift set</Pill>}
            </div>
          </div>
          <Link href={`/hr/person/${encodeURIComponent(id)}`} className="text-sm underline underline-offset-4">HR file</Link>
        </CardContent>
      </Card>

      <LinkTabs label="Parts of this employee's record" items={tabs.map((t) => ({ href: t === "overview" ? here : `${here}?tab=${t}`, label: TAB_LABEL[t], current: t === tab }))} />

      {tab === "overview" ? (
        <>
          <Card className="mt-4">
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Fact label="Email">{who.profile.email || (who.email && !isStaffEmail(who.email) ? who.email : "")}</Fact>
                <Fact label="Phone">{who.profile.phone}</Fact>
                <Fact label="Designation">{who.designation}</Fact>
                <Fact label="Department">{who.department}</Fact>
                <Fact label="Branch">{who.branch}</Fact>
                <Fact label="Reports to">{manager ? <Link href={`/workforce/employees/${encodeURIComponent(manager.id)}`} className="underline underline-offset-4">{manager.name}</Link> : ""}</Fact>
                <Fact label="Joined">{who.joined ? longDayText(who.joined.slice(0, 10)).replace(/^\w+ /, "") : ""}</Fact>
                <Fact label="Employment">{[who.profile.type, who.profile.status || "Active"].filter(Boolean).join(", ")}</Fact>
                <Fact label="Shift">{who.shift ? `${who.shift.name}, ${shiftText(who.shift)}` : "None set"}</Fact>
                <Fact label="Login">{who.email ? "Linked" : "None linked"}</Fact>
                <Fact label="Location">{sharing}</Fact>
                <Fact label="People reporting to them">{reports.length ? count(reports.length) : ""}</Fact>
              </dl>
              <p className="mt-4 text-xs text-muted-foreground">Name, job, department, branch and joining date come from the payroll file. A profile picture cannot be uploaded yet; the initials stand in for it.</p>
            </CardContent>
          </Card>
          {mayRun ? (
            <Card className="mt-4 py-0">
              <CardContent className="px-0">
                <Disclosure summary="Change contact, manager, employment and shift" triggerClassName="p-4" contentClassName="pb-0">
                  <form action={saveWfProfileAction} className="grid gap-3 p-4 pt-0 sm:grid-cols-2 lg:grid-cols-3">
                    <input type="hidden" name="employee_id" value={who.id} />
                    <Field text="Email"><Input name="email" type="email" maxLength={120} defaultValue={who.profile.email} /></Field>
                    <Field text="Phone"><Input name="phone" maxLength={30} defaultValue={who.profile.phone} /></Field>
                    <Field text="Reports to">
                      <NativeSelect name="manager_id" defaultValue={who.profile.manager_id || ""} className="w-full">
                        <NativeSelectOption value="">Nobody set</NativeSelectOption>
                        {roster.people.filter((p) => p.id !== who.id).map((p) => <NativeSelectOption key={p.id} value={p.id}>{p.name}{p.designation ? `, ${p.designation}` : ""}</NativeSelectOption>)}
                      </NativeSelect>
                    </Field>
                    <Field text="Employment type">
                      <NativeSelect name="type" defaultValue={who.profile.type || ""} className="w-full">
                        <NativeSelectOption value="">Not set</NativeSelectOption>
                        {WF_EMPLOYMENT_TYPES.map((t) => <NativeSelectOption key={t} value={t}>{t}</NativeSelectOption>)}
                      </NativeSelect>
                    </Field>
                    <Field text="Employment status">
                      <NativeSelect name="status" defaultValue={who.profile.status || ""} className="w-full">
                        <NativeSelectOption value="">Active</NativeSelectOption>
                        {WF_EMPLOYMENT_STATUSES.filter((s) => s !== "Active").map((t) => <NativeSelectOption key={t} value={t}>{t}</NativeSelectOption>)}
                      </NativeSelect>
                    </Field>
                    <Field text="Shift">
                      <NativeSelect name="shift" defaultValue={roster.settings.assign[who.id] || ""} className="w-full">
                        <NativeSelectOption value="">The default shift{roster.settings.default_shift ? "" : " (none is set)"}</NativeSelectOption>
                        {roster.settings.shifts.filter((s) => s.active).map((s) => <NativeSelectOption key={s.id} value={s.id}>{s.name}, {shiftText(s)}</NativeSelectOption>)}
                      </NativeSelect>
                    </Field>
                    <Button type="submit" className="w-fit">Save profile</Button>
                  </form>
                </Disclosure>
              </CardContent>
            </Card>
          ) : null}
        </>
      ) : null}

      {tab === "attendance" ? <Attendance id={who.id} here={here} month={month} today={today} now={now} day={q.day} seesWhere={seesWhere} sharing={sharing} /> : null}
      {tab === "tasks" ? <Tasks email={who.email} today={today} /> : null}
      {tab === "performance" ? <Performance id={who.id} email={who.email} here={here} today={today} mayWrite={mayWrite && who.email !== email.toLowerCase()} /> : null}
      {tab === "pay" && seesPay ? <Pay id={who.id} /> : null}
    </Shell>
  );
}

async function Attendance({ id, here, month, today, now, day, seesWhere, sharing }: { id: string; here: string; month: string; today: string; now: number; day?: string; seesWhere: boolean; sharing: string }) {
  const end = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const range = await rangeBoard(`${month}-01`, end, [id], now);
  const lines = range.byPerson.get(id) || [];
  const sum = monthOf(lines);
  const picked = day && lines.some((l) => l.day === day) ? day : "";
  const pings = picked && seesWhere ? await pingsOf(id, picked) : null;
  return (
    <>
      {!range.ready ? <NotSetUp what="Shift attendance" /> : null}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{monthText(month)}</p>
        <div className="flex gap-3 text-sm">
          <Link href={`${here}?tab=attendance&month=${shiftMonth(month, -1)}`} className="underline underline-offset-4">Month before</Link>
          {month < today.slice(0, 7) ? <Link href={`${here}?tab=attendance&month=${shiftMonth(month, 1)}`} className="underline underline-offset-4">Month after</Link> : null}
        </div>
      </div>
      <StatGrid className="mt-2 xl:grid-cols-5">
        <Stat label="Days seen" value={count(sum.worked)} sub={sum.seenRate == null ? "No shift day yet" : `${sum.seenRate}% of the days due`} tone={rateTone(sum.seenRate)} />
        <Stat label="On time" value={count(sum.onTime)} />
        <Stat label="Late" value={count(sum.late)} sub={sum.lateMins ? `${lengthText(sum.lateMins)} in all` : undefined} tone={sum.late ? "warn" : "plain"} />
        <Stat label="Not seen" value={count(sum.notSeen)} tone={sum.notSeen ? "bad" : "plain"} />
        <Stat label="On leave" value={count(sum.leave)} />
      </StatGrid>
      <p className="mt-2 text-xs text-muted-foreground">Location: {sharing}. A day counts as seen when the phone was read at their place during the shift, or they checked in there with their fingerprint. &quot;Not seen&quot; is not &quot;absent&quot;: HR decides that on the HR month sheet.</p>
      {lines.length ? (
        <TableCard className="mt-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Day</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Signed in</TableHead>
                <TableHead>Signed out</TableHead>
                <TableHead>Readings</TableHead>
                <TableHead>Away from place</TableHead>
                {seesWhere ? <TableHead /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...lines].reverse().map((l) => (
                <TableRow key={l.day}>
                  <TableCell>{dayText(l.day)}</TableCell>
                  <TableCell><DayStatePill state={l.verdict.state} lateMins={l.verdict.lateMins} /></TableCell>
                  <TableCell className="tabular-nums">{timeText(l.verdict.inMs)}{l.checkedIn && l.verdict.inMs ? <span className="text-xs text-muted-foreground"> check-in</span> : null}</TableCell>
                  <TableCell className="tabular-nums">{l.verdict.outMs ? <>{timeText(l.verdict.outMs)} <span className="text-xs text-muted-foreground">shift end</span></> : "–"}</TableCell>
                  <TableCell className="tabular-nums">{l.pings || "–"}</TableCell>
                  <TableCell className="tabular-nums">{l.pings ? `${l.outside} of ${l.pings}` : "–"}</TableCell>
                  {seesWhere ? <TableCell>{l.pings ? <Link href={`${here}?tab=attendance&month=${month}&day=${l.day}#readings`} className="text-sm underline underline-offset-4">Readings</Link> : null}</TableCell> : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableCard>
      ) : (
        <Empty title="No days to show" className="mt-4">This month has not started for this person, or they are not on the list for it.</Empty>
      )}
      {pings ? (
        <section id="readings">
          <Heading>Location readings, {dayText(picked)}</Heading>
          {pings.rows.length ? (
            <TableCard>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Time</TableHead>
                    <TableHead>At their place</TableHead>
                    <TableHead>Distance from it</TableHead>
                    <TableHead>Phone&apos;s own error</TableHead>
                    <TableHead>Point</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pings.rows.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="tabular-nums">{timeText(p.at)}</TableCell>
                      <TableCell>{p.inside ? <Pill tone="good">Yes</Pill> : <Pill tone="warn">No</Pill>}</TableCell>
                      <TableCell className="tabular-nums">{p.dist_m == null ? "–" : `${count(p.dist_m)} m`}</TableCell>
                      <TableCell className="tabular-nums">{p.acc == null ? "–" : `${Math.round(p.acc)} m`}</TableCell>
                      <TableCell className="text-muted-foreground tabular-nums">{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableCard>
          ) : (
            <Empty title="No readings kept for that day">They are deleted after the number of days set on Settings.</Empty>
          )}
          <p className="mt-2 text-xs text-muted-foreground">Only HR, the owner and the tech master see these points. They are read during the shift only, with the person&apos;s agreement.</p>
        </section>
      ) : null}
    </>
  );
}

async function Tasks({ email, today }: { email: string; today: string }) {
  if (!email) return <Empty title="No login linked" className="mt-4">Tasks are given to a login. Link this employee to one on Users, Staff logins, and their tasks show here.</Empty>;
  const all = await listTasks().catch(() => null);
  if (!all) return <Empty title="The tasks could not be read" className="mt-4">Reload in a minute.</Empty>;
  const mine = all.filter((t) => isTaskFor(t, email)).sort((a, b) => Number(isOpenTask(b)) - Number(isOpenTask(a)) || (a.due || "9999").localeCompare(b.due || "9999"));
  const stats = taskStats(all, email, today);
  return (
    <>
      <StatGrid className="mt-4 xl:grid-cols-5">
        <Stat label="Tasks given" value={count(stats.assigned)} />
        <Stat label="Finished" value={count(stats.completed)} sub={stats.rate == null ? undefined : `${stats.rate}% of them`} tone={rateTone(stats.rate)} />
        <Stat label="Open" value={count(stats.pending)} />
        <Stat label="Overdue" value={count(stats.overdue)} tone={stats.overdue ? "bad" : "plain"} />
        <Stat label="Finished on time" value={pct(stats.on_time)} tone={rateTone(stats.on_time)} />
      </StatGrid>
      {mine.length ? (
        <TableCard className="mt-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Task</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Due</TableHead>
                <TableHead>Given by</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {mine.slice(0, 100).map((t) => (
                <TableRow key={t.id} className={isOpenTask(t) ? "" : "opacity-60"}>
                  <TableCell className="max-w-md whitespace-normal"><Link href={`/tasks/${encodeURIComponent(t.id)}`} className="font-medium underline-offset-4 hover:underline">{t.title}</Link></TableCell>
                  <TableCell><PriorityPill priority={t.priority} /></TableCell>
                  <TableCell><TaskStatusPill status={t.status} overdue={isOpenTask(t) && !!t.due && t.due < today} /></TableCell>
                  <TableCell className="tabular-nums">{t.due ? dayText(t.due) : "–"}</TableCell>
                  <TableCell className="text-muted-foreground">{person(t.createdBy || t.assignedBy)?.name || "–"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableCard>
      ) : (
        <Empty title="No tasks yet" className="mt-4">Give this person a task on Team tasks.</Empty>
      )}
      {mine.length > 100 ? <p className="mt-2 text-xs text-muted-foreground">The first 100 are shown. Team tasks has them all.</p> : null}
    </>
  );
}

async function Performance({ id, email, here, today, mayWrite }: { id: string; email: string; here: string; today: string; mayWrite: boolean }) {
  const thisMonth = today.slice(0, 7);
  const months = monthsBack(thisMonth, 6);
  const [all, docs, roster] = await Promise.all([listTasks().catch(() => []), Promise.all(months.map((m) => getReviews(m))), getRoster()]);
  const criteria = roster.settings.criteria;
  const mine = email ? all.filter((t) => isTaskFor(t, email)) : [];
  const byMonth = months.map((month) => {
    const inMonth = mine.filter((t) => taskMonth(t) === month);
    return { month, stats: taskStats(inMonth, email, today), assigned: inMonth.filter((t) => t.status !== "cancelled").length, completed: inMonth.filter((t) => t.status === "done").length };
  });
  const reviews = months.flatMap((month, i) => docs[i].reviews.filter((r) => r.employee_id === id).map((r) => ({ month, r }))).sort((a, b) => b.r.at.localeCompare(a.r.at));
  const now = byMonth[byMonth.length - 1].stats;
  const latest = reviews[0] ? reviewScore(reviews[0].r.scores, criteria) : null;
  return (
    <>
      <StatGrid className="mt-4 xl:grid-cols-4">
        <Stat label={`Tasks, ${monthText(thisMonth)}`} value={count(now.assigned)} sub={`${now.completed} finished, ${now.overdue} overdue`} />
        <Stat label="Finished this month" value={pct(now.rate)} tone={rateTone(now.rate)} />
        <Stat label="Finished on time" value={pct(now.on_time)} tone={rateTone(now.on_time)} />
        <Stat label="Latest manager score" value={latest == null ? "–" : `${latest} of 5`} sub={reviews[0] ? monthText(reviews[0].month) : "No evaluation yet"} />
      </StatGrid>
      <p className="mt-2 text-xs text-muted-foreground">What is counted: the tasks given to this person, and what their manager scored on the criteria set on Settings. Where a person was during a shift is never part of a score.</p>

      <Heading>Work by month</Heading>
      <Card className="mt-2">
        <CardContent>{byMonth.some((m) => m.assigned) ? <WorkChart months={byMonth.map(({ month, assigned, completed }) => ({ month, assigned, completed }))} /> : <p className="py-6 text-center text-sm text-muted-foreground">No task fell due for this person in the last 6 months.</p>}</CardContent>
      </Card>

      <Heading>Manager feedback and evaluations</Heading>
      {reviews.length ? (
        <div className="mt-2 grid gap-3">
          {reviews.map(({ month, r }) => (
            <Card key={r.id} size="sm">
              <CardContent>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{monthText(month)}</p>
                  <Pill tone="info">{reviewScore(r.scores, criteria) ?? "–"} of 5</Pill>
                  {r.shared ? <Pill tone="muted">Shared with them</Pill> : <Pill tone="plain">Not shared</Pill>}
                  <span className="ml-auto text-xs text-muted-foreground">{person(r.by)?.name || r.by}, {whenText(r.at)}</span>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{criteria.filter((c) => r.scores[c.id]).map((c) => `${c.name} ${r.scores[c.id]}`).join(" · ")}</p>
                {r.comment ? <p className="mt-2 whitespace-pre-line">{r.comment}</p> : null}
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Empty title="No evaluation yet">{mayWrite ? "Write the first one below." : "A manager's evaluation shows here once one is written."}</Empty>
      )}

      {mayWrite ? (
        <Card className="mt-4">
          <CardContent>
            <p className="font-medium">Evaluate {monthText(thisMonth)}</p>
            <p className="text-sm text-muted-foreground">Score each thing from 1 (poor) to 5 (excellent). Leave one out if you cannot judge it. A second evaluation from you for the same month replaces your first.</p>
            <form action={saveReviewAction} className="mt-3 grid gap-3">
              <input type="hidden" name="employee_id" value={id} />
              <input type="hidden" name="month" value={thisMonth} />
              <input type="hidden" name="back" value={`${here}?tab=performance`} />
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {criteria.map((c) => (
                  <Field key={c.id} text={`${c.name} (weight ${c.weight})`}>
                    <NativeSelect name={`score_${c.id}`} defaultValue="" className="w-full">
                      <NativeSelectOption value="">No score</NativeSelectOption>
                      {[5, 4, 3, 2, 1].map((n) => <NativeSelectOption key={n} value={n}>{n}</NativeSelectOption>)}
                    </NativeSelect>
                  </Field>
                ))}
              </div>
              <Field text="Feedback (optional)"><Textarea name="comment" rows={3} maxLength={1500} className="field-sizing-fixed" /></Field>
              <Label className="flex items-center gap-2 font-normal">
                <Checkbox name="shared" defaultChecked />
                Share this with the employee: they see it on My workspace and get an alert
              </Label>
              <Button type="submit" className="w-fit">Save evaluation</Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}

async function Pay({ id }: { id: string }) {
  const pay = await myPay(id);
  if (!pay.ok) return <Empty title="Pay could not be read" className="mt-4">{pay.reason}</Empty>;
  if (!pay.rows.length) return <Empty title="Not on a stored payroll month" className="mt-4">This employee ID is not in the last six payroll files.</Empty>;
  const runs = await Promise.all(pay.rows.map((r) => getPayrun(r.period)));
  return (
    <>
      <TableCard className="mt-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead className="text-right">Gross</TableHead>
              <TableHead className="text-right">Overtime</TableHead>
              <TableHead className="text-right">Deductions</TableHead>
              <TableHead className="text-right">Net</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Paid on</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pay.rows.map(({ period, e }, i) => {
              const status = runs[i].rows[id];
              return (
                <TableRow key={period}>
                  <TableCell>{monthText(period)}</TableCell>
                  <TableCell className="text-right tabular-nums">{rs(e.gross)}</TableCell>
                  <TableCell className="text-right tabular-nums">{rs(e.ot_amount)}</TableCell>
                  <TableCell className="text-right tabular-nums">{rs(e.penalty + e.loan + e.advance)}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{rs(e.net)}</TableCell>
                  <TableCell>{status ? <PayPill status={status.status} /> : <Pill tone="muted">No status</Pill>}</TableCell>
                  <TableCell className="tabular-nums">{status?.paid_on ? dayText(status.paid_on) : "–"}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableCard>
      <p className="mt-2 text-xs text-muted-foreground">The figures are the payroll file&apos;s. Added pay and cuts made on HR, Pay items, are on the Payroll page and on the person&apos;s own pay slip.</p>
    </>
  );
}
