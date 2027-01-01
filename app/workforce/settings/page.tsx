import Link from "next/link";
import { Disclosure } from "@/components/disclosure";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Heading, Notice, Pill, TableCard } from "@/components/workforce/ui";
import { assignShiftBulkAction, removeShiftAction, saveCriteriaAction, saveShiftAction, saveWfSettingsAction } from "@/lib/actions/workforce";
import { requireModule } from "@/lib/access";
import { geminiConfigured } from "@/lib/api/gemini";
import { pktToday } from "@/lib/hr/leave";
import { agreed, daysOn, getRoster, getWfConsents } from "@/lib/live/workforce";
import { listMeetings } from "@/lib/records/meetings";
import { taskEvents } from "@/lib/records/tasks";
import type { WfShift } from "@/lib/types";
import { alertsPage, pushKeys } from "@/lib/services/alerts";
import { readStaffLogins } from "@/lib/services/staff-logins";
import { runsWorkforce } from "@/lib/workforce/access";
import { shiftText } from "@/lib/workforce/shifts";

export const dynamic = "force-dynamic";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function requestTime() {
  return Date.now();
}

const Field = ({ text, children }: { text: string; children: React.ReactNode }) => (
  <Label className="grid content-start gap-1 leading-normal font-normal">
    <span className="text-muted-foreground">{text}</span>
    {children}
  </Label>
);

function ShiftFields({ shift }: { shift?: WfShift }) {
  return (
    <>
      {shift ? <input type="hidden" name="id" value={shift.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Field text="Name"><Input name="name" required maxLength={40} defaultValue={shift?.name} placeholder="Head office" /></Field>
        <Field text="Starts"><Input name="start" type="time" required defaultValue={shift?.start || "10:00"} /></Field>
        <Field text="Ends"><Input name="end" type="time" required defaultValue={shift?.end || "19:00"} /></Field>
        <Field text="Late after, minutes"><Input name="grace_mins" type="number" min={0} max={120} defaultValue={shift?.grace_mins ?? 15} /></Field>
        <Field text="In use">
          <NativeSelect name="active" defaultValue={shift && !shift.active ? "off" : "on"} className="w-full">
            <NativeSelectOption value="on">Yes</NativeSelectOption>
            <NativeSelectOption value="off">No, keep it but use it for nobody</NativeSelectOption>
          </NativeSelect>
        </Field>
      </div>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
        <legend className="mb-1 text-sm text-muted-foreground">Days worked</legend>
        {DAYS.map((d, i) => (
          <Label key={d} className="flex items-center gap-1.5 font-normal">
            <Checkbox name="days" value={String(i)} defaultChecked={shift ? shift.days.includes(i) : i !== 0} />
            {d}
          </Label>
        ))}
      </fieldset>
    </>
  );
}

export default async function WorkforceSettingsPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const email = await requireModule("workforce");
  const q = await searchParams;
  const mayRun = runsWorkforce(email);
  const now = requestTime();
  const today = pktToday(now);
  const [roster, consents, logins, days, meetings, events, alerts] = await Promise.all([
    getRoster(),
    getWfConsents(),
    readStaffLogins().catch(() => ({})),
    daysOn(today),
    listMeetings(new Date(now).toISOString(), new Date(now + 1000).toISOString()),
    taskEvents("-").catch(() => ({ ready: false, rows: [] })),
    alertsPage(email, { offset: 0, size: 1 }).catch(() => ({ ready: false, kinds: false, rows: [], unread: 0 })),
  ]);
  const s = roster.settings;
  const people = roster.people;
  const onShift = (id: string) => people.filter((p) => p.shift?.id === id).length;
  const withLogin = people.filter((p) => p.email);
  const withPlace = withLogin.filter((p) => (logins as Record<string, { place?: string }>)[p.email]?.place);
  const agreedCount = withLogin.filter((p) => agreed(consents[p.email])).length;
  const depts = [...new Set(people.map((p) => p.department).filter(Boolean))].sort();
  const branches = [...new Set(people.map((p) => p.branch).filter(Boolean))].sort();
  const dbReady = days.ready && meetings.ready && events.ready && alerts.kinds;

  const checks: { ok: boolean; text: string; fix: string }[] = [
    { ok: dbReady, text: "Database set up for Workforce", fix: "Run supabase/migrations/0034_workforce.sql once in the Supabase SQL editor. Until then meetings, comments on tasks, shift attendance and the kinds of alert are off." },
    { ok: s.shifts.some((x) => x.active) && people.some((p) => p.shift), text: `Shifts set: ${people.filter((p) => p.shift).length} of ${people.length} people have one`, fix: "Add the shifts below, then put people on them. A person without a shift has no attendance." },
    { ok: withLogin.length > 0, text: `Logins linked: ${withLogin.length} of ${people.length} people`, fix: "Link each employee to their login on Users, Staff logins, by their employee ID. Without it a person gets no tasks, alerts or meetings." },
    { ok: withPlace.length > 0, text: `Own place set: ${withPlace.length} of ${withLogin.length} linked people`, fix: "Set each person's shop or office on HR, Check-ins. Their location is compared with that place; a shop login uses its shop." },
    { ok: s.tracking_on, text: s.tracking_on ? `Location switch is on: ${agreedCount} of ${withLogin.length} people have agreed` : "Location switch is off", fix: "Turn it on below when the shifts and places are set and staff have been told. Each person still has to agree on My workspace before anything is read." },
    { ok: !!pushKeys(), text: "Notifications on the phone", fix: "Add the ALERTS_PUSH_KEY setting on the server. Until then alerts show in the bell and on Notifications, not as a pop-up on the phone." },
    { ok: geminiConfigured(), text: "Meeting transcripts read by the AI agents (Gemini)", fix: "Add the GEMINI_API_KEY setting on the server. Until then a transcript is kept, but no summary or tasks are written from it." },
  ];

  return (
    <Shell title="Workforce settings" email={email} info={<>The shifts and who is on which, the location switch, and what a manager scores. Only HR, the owner and the tech master change these; everyone with this screen can read them.</>}>
      <Notice e={q.e} ok={q.ok} />
      {!mayRun ? (
        <Alert className="mb-4">
          <AlertDescription>You can read these settings. Only HR, the owner and the tech master change them.</AlertDescription>
        </Alert>
      ) : null}

      <Heading className="mt-0">What is working</Heading>
      <Card className="mt-2">
        <CardContent>
          <ul className="grid gap-2.5">
            {checks.map((c) => (
              <li key={c.text} className="flex flex-wrap items-start gap-x-3 gap-y-1">
                <Pill tone={c.ok ? "good" : "warn"}>{c.ok ? "Ready" : "To do"}</Pill>
                <span className="min-w-0 flex-1 basis-64">
                  <span className="font-medium">{c.text}</span>
                  {c.ok ? null : <span className="block text-sm text-muted-foreground">{c.fix}</span>}
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Heading>Not built yet</Heading>
      <Card className="mt-2">
        <CardContent>
          <ul className="grid list-disc gap-1.5 pl-5 text-sm">
            <li><span className="font-medium">Location while the app is closed, on an iPhone.</span> A website can read a phone&apos;s location only while it is open on the screen. The Android app reads it with the app closed, about every 15 minutes during the shift, once a person turns that on for their own phone on My workspace. There is no iPhone app: an iPhone reads it only while the app is open.</li>
            <li><span className="font-medium">Recording a meeting, or a transcript made by the app.</span> The app does not join or record a call. That needs a link to the meeting platform&apos;s own service (Google Meet, Zoom or Teams), with the company&apos;s account and each platform&apos;s consent notice. Today a recording is added as a link, and a transcript is pasted in or chosen as a text file.</li>
            <li><span className="font-medium">Recording files kept by the app.</span> Recordings stay on the meeting platform. Keeping the files here needs a private storage area and an upload that can carry large files.</li>
            <li><span className="font-medium">Profile pictures and files on a task.</span> Both need the same private storage. Today a person shows as their initials, and a task takes links to documents.</li>
            <li><span className="font-medium">Attendance into pay.</span> What this section works out is not used for pay cuts. HR&apos;s month sheet stays the record pay is cut from, until HR decides otherwise.</li>
          </ul>
        </CardContent>
      </Card>

      <section id="location" className="scroll-mt-16">
        <Heading>Location during shifts</Heading>
        <Card className="mt-2">
          <CardContent>
            <form action={saveWfSettingsAction} className="grid gap-3">
              <Label className="flex items-start gap-2 leading-normal font-normal">
                <Checkbox name="tracking_on" defaultChecked={s.tracking_on} disabled={!mayRun} className="mt-0.5" />
                <span>
                  <span className="font-medium">Read location during shifts.</span> Off, nobody&apos;s phone is asked. On, a phone is asked only when its person has agreed on My workspace, only during their own shift, and only while the app is open. A small mark on their screen says when it is being read.
                </span>
              </Label>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field text="Read every, minutes (1 to 30)"><Input name="ping_every_mins" type="number" min={1} max={30} required defaultValue={s.ping_every_mins} disabled={!mayRun} /></Field>
                <Field text="Sign-in counts from, minutes before the shift (0 to 180)"><Input name="early_mins" type="number" min={0} max={180} required defaultValue={s.early_mins} disabled={!mayRun} /></Field>
                <Field text="Delete readings after, days (7 to 365)"><Input name="keep_days" type="number" min={7} max={365} required defaultValue={s.keep_days} disabled={!mayRun} /></Field>
                <Field text="Shift of people without their own">
                  <NativeSelect name="default_shift" defaultValue={s.default_shift} disabled={!mayRun} className="w-full">
                    <NativeSelectOption value="">None</NativeSelectOption>
                    {s.shifts.filter((x) => x.active).map((x) => <NativeSelectOption key={x.id} value={x.id}>{x.name}, {shiftText(x)}</NativeSelectOption>)}
                  </NativeSelect>
                </Field>
              </div>
              {mayRun ? <Button type="submit" className="w-fit">Save</Button> : null}
              <p className="text-xs text-muted-foreground">
                What is kept for a reading: the time, the point, how far it was from the person&apos;s own shop or office, and whether it was inside. Who sees it: the person themselves; HR, the owner and the tech master see the points; other managers see only &quot;seen&quot; or &quot;not seen&quot; and the time.
                A person can take their agreement back at any time on My workspace and have their readings deleted.
              </p>
            </form>
          </CardContent>
        </Card>
      </section>

      <section id="shifts" className="scroll-mt-16">
        <Heading>Shifts</Heading>
        <TableCard>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Shift</TableHead>
                <TableHead>Hours</TableHead>
                <TableHead>Days</TableHead>
                <TableHead>Late after</TableHead>
                <TableHead className="text-right">People</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {s.shifts.map((x) => (
                <TableRow key={x.id}>
                  <TableCell className="font-medium">{x.name}{x.id === s.default_shift ? <Pill tone="info" className="ml-2">Default</Pill> : null}{x.active ? null : <Pill tone="muted" className="ml-2">Not in use</Pill>}</TableCell>
                  <TableCell className="tabular-nums">{shiftText(x)}</TableCell>
                  <TableCell className="text-muted-foreground">{x.days.length === 7 ? "Every day" : x.days.map((d) => DAYS[d]).join(", ")}</TableCell>
                  <TableCell className="tabular-nums">{x.grace_mins} min</TableCell>
                  <TableCell className="text-right tabular-nums">{onShift(x.id)}</TableCell>
                  <TableCell>
                    {mayRun && !onShift(x.id) && x.id !== s.default_shift ? (
                      <form action={removeShiftAction}>
                        <input type="hidden" name="id" value={x.id} />
                        <Button type="submit" variant="ghost" size="sm">Remove</Button>
                      </form>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableCard>
        <p className="mt-2 text-xs text-muted-foreground">The two shifts here at first are examples. Change them to the company&apos;s real hours before putting people on them. A shift that ends before it starts runs into the next day.</p>
        {mayRun ? (
          <Card className="mt-3 py-0">
            <CardContent className="divide-y px-0">
              {s.shifts.map((x) => (
                <Disclosure key={x.id} summary={`Change ${x.name}`} triggerClassName="p-4" contentClassName="pb-0">
                  <form action={saveShiftAction} className="grid gap-3 p-4 pt-0">
                    <ShiftFields shift={x} />
                    <Button type="submit" className="w-fit">Save shift</Button>
                  </form>
                </Disclosure>
              ))}
              <Disclosure summary="Add a shift" triggerClassName="p-4" contentClassName="pb-0">
                <form action={saveShiftAction} className="grid gap-3 p-4 pt-0">
                  <ShiftFields />
                  <Button type="submit" className="w-fit">Add shift</Button>
                </form>
              </Disclosure>
            </CardContent>
          </Card>
        ) : null}
      </section>

      {mayRun ? (
        <section id="assign" className="scroll-mt-16">
          <Heading>Put people on a shift</Heading>
          <Card className="mt-2">
            <CardContent>
              <form action={assignShiftBulkAction} className="flex flex-wrap items-end gap-3">
                <Field text="Who">
                  <NativeSelect name="scope" defaultValue="" required className="w-64">
                    <NativeSelectOption value="" disabled>Pick a department or a branch</NativeSelectOption>
                    <NativeSelectOption value="all">Everyone ({people.length})</NativeSelectOption>
                    {depts.map((d) => <NativeSelectOption key={`d${d}`} value={`dept:${d}`}>Department: {d} ({people.filter((p) => p.department === d).length})</NativeSelectOption>)}
                    {branches.map((b) => <NativeSelectOption key={`b${b}`} value={`branch:${b}`}>Branch: {b} ({people.filter((p) => p.branch === b).length})</NativeSelectOption>)}
                  </NativeSelect>
                </Field>
                <Field text="Shift">
                  <NativeSelect name="shift" defaultValue="" className="w-64">
                    <NativeSelectOption value="">No own shift (the default then counts)</NativeSelectOption>
                    {s.shifts.filter((x) => x.active).map((x) => <NativeSelectOption key={x.id} value={x.id}>{x.name}, {shiftText(x)}</NativeSelectOption>)}
                  </NativeSelect>
                </Field>
                <Button type="submit">Assign</Button>
              </form>
              <p className="mt-3 text-xs text-muted-foreground">For one person, open them on <Link href="/workforce/employees" className="underline underline-offset-4">Employees</Link> and change their shift there.</p>
            </CardContent>
          </Card>
        </section>
      ) : null}

      <section id="criteria" className="scroll-mt-16">
        <Heading>What a manager scores</Heading>
        <Card className="mt-2">
          <CardContent>
            <form action={saveCriteriaAction} className="grid gap-2">
              {[...s.criteria, ...(mayRun ? [{ id: "", name: "", weight: 1 }, { id: "", name: "", weight: 1 }] : [])].map((c, i) => (
                <div key={c.id || `new${i}`} className="grid grid-cols-[1fr_7rem] gap-2">
                  <input type="hidden" name="criterion_id" value={c.id} />
                  <Input name="criterion_name" maxLength={60} defaultValue={c.name} placeholder="Another thing to score (optional)" aria-label={`Criterion ${i + 1}`} disabled={!mayRun} />
                  <Input name="criterion_weight" type="number" min={1} max={10} defaultValue={c.weight} aria-label={`Weight of criterion ${i + 1}`} disabled={!mayRun} />
                </div>
              ))}
              {mayRun ? <Button type="submit" className="mt-1 w-fit">Save criteria</Button> : null}
              <p className="text-xs text-muted-foreground">Each is scored 1 to 5 in an evaluation; the weight (1 to 10) says how much it counts in the overall score. Empty a name to remove it. Location is never one of these.</p>
            </form>
          </CardContent>
        </Card>
      </section>
    </Shell>
  );
}
