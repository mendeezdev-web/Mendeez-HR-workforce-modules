import Link from "next/link";
import { notFound } from "next/navigation";
import { MEETING_TRANSCRIPT_MAX, WF_AGENT_LABEL } from "@/lib/constants";
import type { WfActionItem } from "@/lib/types";
import { Disclosure } from "@/components/disclosure";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { AgentsBusy } from "@/components/workforce/agents-busy";
import { MeetingFields } from "@/components/workforce/meeting-form";
import { PeoplePicker } from "@/components/workforce/people-picker";
import { Avatar, Heading, MeetingPill, Notice, Pill, PriorityPill, dayText, lengthText, longDayText, timeText, whenText } from "@/components/workforce/ui";
import {
  actionToTaskAction,
  addActionItemAction,
  addRecordingAction,
  allActionsToTasksAction,
  cancelMeetingAction,
  readTranscriptAction,
  removeRecordingAction,
  saveActionItemAction,
  saveMeetingAction,
  saveMeetingNotesAction,
  setActionItemAction,
} from "@/lib/actions/meetings";
import { directory, person } from "@/lib/access";
import { geminiConfigured } from "@/lib/api/gemini";
import { pktToday } from "@/lib/hr/leave";
import { getRoster } from "@/lib/live/workforce";
import { getMeeting, transcriptOf } from "@/lib/records/meetings";
import { requireUser } from "@/lib/session";
import { managesWorkforce, writesWorkforce } from "@/lib/workforce/access";
import { isClear } from "@/lib/workforce/meeting-agents";
import { editsMeeting, inMeeting, invitedEmails, meetingDay, meetingMinutes, meetingStatus, playsHere, seesRecording } from "@/lib/workforce/meetings";
import { cn } from "cn";

export const dynamic = "force-dynamic";
// the meeting agents read a long transcript in two rounds; the save that runs them is part of this page
export const maxDuration = 300;

type Search = { e?: string; ok?: string; edit?: string };

function requestTime() {
  return Date.now();
}

const nameOf = (email: string) => (email ? person(email)?.name || email.split("@")[0] : "");
const SURE_TEXT = { high: "Sure of the person", medium: "Fairly sure of the person", low: "Not sure of the person" } as const;

const Field = ({ text, children, className }: { text: string; children: React.ReactNode; className?: string }) => (
  <Label className={cn("grid content-start gap-1 leading-normal font-normal", className)}>
    <span className="text-muted-foreground">{text}</span>
    {children}
  </Label>
);

export default async function MeetingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const email = await requireUser();
  const id = decodeURIComponent((await params).id);
  const q = await searchParams;
  const [m, roster] = await Promise.all([getMeeting(id), getRoster()]);
  if (!m) notFound();
  const manager = managesWorkforce(email);
  const myDept = roster.people.find((p) => p.email === email.toLowerCase())?.department || "";
  const inIt = inMeeting(m, email, myDept);
  if (!manager && !inIt) notFound();
  const mayEdit = editsMeeting(m, email, writesWorkforce(email));
  const now = requestTime();
  const today = pktToday(now);
  const status = meetingStatus(m, now);
  const people = directory().filter((p) => p.active).map((p) => ({ email: p.email, name: p.name }));
  const departments = [...new Set(roster.people.map((p) => p.department).filter(Boolean))].sort();
  const everyone = invitedEmails(m, roster.people);
  const recordings = m.recordings.filter((r) => seesRecording(r, inIt, email, manager));
  const transcript = mayEdit || inIt ? await transcriptOf(m.id) : "";
  const toAssign = m.actions.filter((a) => !a.task_id && !a.done);

  return (
    <Shell title={`Meeting: ${m.title.slice(0, 60)}`} email={email}>
      <Link href="/meetings" className="text-sm underline underline-offset-4">Back to meetings</Link>
      <Notice e={q.e} ok={q.ok} className="mt-4 mb-0" />

      <Card className="mt-4">
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1 basis-72">
              <p className="font-heading text-xl font-semibold tracking-tight">{m.title}</p>
              <p className="mt-1 text-muted-foreground">
                {longDayText(meetingDay(m))}, {timeText(m.starts_at)} to {timeText(m.ends_at)} ({lengthText(meetingMinutes(m))})
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <MeetingPill status={status} />
                {m.recorded ? <Pill tone="warn">Will be recorded</Pill> : null}
                {m.place ? <Pill tone="plain">{m.place}</Pill> : null}
              </div>
            </div>
            {m.link && status !== "cancelled" ? (
              <a href={m.link} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: status === "completed" ? "outline" : "default" })}>
                {status === "ongoing" ? "Join now" : "Open meeting link"}
              </a>
            ) : null}
          </div>
          {m.recorded ? (
            <Alert variant="warning">
              <AlertDescription className="text-inherit">This meeting is recorded by its host on the meeting platform. If you do not agree to be recorded, tell {nameOf(m.host)} before it starts.</AlertDescription>
            </Alert>
          ) : null}
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Agenda</p>
              {m.agenda ? <p className="mt-1 whitespace-pre-line">{m.agenda}</p> : <p className="mt-1 text-muted-foreground">No agenda given.</p>}
              {m.description ? <p className="mt-3 text-sm whitespace-pre-line text-muted-foreground">{m.description}</p> : null}
            </div>
            <div>
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Host and people ({everyone.length})</p>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                {[m.host, ...everyone.filter((e) => e !== m.host)].slice(0, 40).map((e) => (
                  <li key={e} className="flex items-center gap-1.5 text-sm">
                    <Avatar name={nameOf(e)} size="sm" />
                    {nameOf(e)}
                    {e === m.host ? <span className="text-xs text-muted-foreground">host</span> : null}
                  </li>
                ))}
              </ul>
              {everyone.length > 40 ? <p className="mt-2 text-xs text-muted-foreground">{everyone.length - 40} more.</p> : null}
              {m.teams.length ? <p className="mt-2 text-xs text-muted-foreground">Whole departments invited: {m.teams.join(", ")}.</p> : null}
            </div>
          </div>
        </CardContent>
      </Card>

      {mayEdit ? (
        <Card className="mt-4 py-0">
          <CardContent className="px-0">
            <Disclosure key={q.edit || ""} defaultOpen={q.edit === "1"} summary="Change or cancel this meeting" triggerClassName="p-4" contentClassName="pb-0">
              <form action={saveMeetingAction} className="grid gap-3 p-4 pt-0">
                <input type="hidden" name="id" value={m.id} />
                <MeetingFields people={people} departments={departments} meeting={m} me={email.toLowerCase()} today={today} />
                <Button type="submit" className="w-fit">Save meeting</Button>
              </form>
              <form action={cancelMeetingAction} className="flex flex-wrap items-center gap-3 border-t p-4">
                <input type="hidden" name="id" value={m.id} />
                {m.cancelled ? <input type="hidden" name="back" value="1" /> : null}
                <Button type="submit" variant="outline">{m.cancelled ? "Put this meeting back" : "Cancel this meeting"}</Button>
                <span className="text-sm text-muted-foreground">{m.cancelled ? "It is cancelled now." : "Everyone invited gets an alert. Its page and notes are kept."}</span>
              </form>
            </Disclosure>
          </CardContent>
        </Card>
      ) : null}

      {/* ---- the summary, from the transcript ---- */}
      <section id="summary" className="scroll-mt-16">
        <Heading>Summary</Heading>
        {m.ai?.summary || m.ai?.decisions.length ? (
          <Card className="mt-2">
            <CardContent className="grid gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Pill tone="info">Written by the agents from the transcript</Pill>
                <span className="text-xs text-muted-foreground">{whenText(m.ai.at)}, run by {nameOf(m.ai.by)}</span>
              </div>
              {m.ai.summary ? <p className="whitespace-pre-line">{m.ai.summary}</p> : <p className="text-muted-foreground">The summary agent did not answer this time. Read the transcript again to get the summary.</p>}
              {m.ai.decisions.length ? (
                <div>
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Decided</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5">
                    {m.ai.decisions.map((d) => <li key={d}>{d}</li>)}
                  </ul>
                </div>
              ) : null}
              {m.ai.steps?.length ? (
                <Disclosure summary="How this was worked out" triggerClassName="py-1 text-sm text-muted-foreground" contentClassName="pb-0">
                  <ul className="grid gap-1.5 text-sm">
                    {m.ai.steps.map((s) => (
                      <li key={s.agent} className="flex flex-wrap items-center gap-2">
                        <Pill tone={s.ok ? "good" : "warn"}>{WF_AGENT_LABEL[s.agent]}</Pill>
                        <span>{s.note}</span>
                        <span className="text-xs text-muted-foreground tabular-nums">{Math.max(1, Math.round(s.ms / 1000))} s</span>
                      </li>
                    ))}
                    <li className="text-xs text-muted-foreground">The orchestrator ran the summary and action agents together, then the assigning and checking agents together, and put their answers into one list. A thing the checking agent did not find in the transcript was dropped.</li>
                  </ul>
                </Disclosure>
              ) : null}
              <p className="text-xs text-muted-foreground">Written by an AI model (Google Gemini) from the transcript alone. Read it against what you remember of the meeting before relying on it.</p>
            </CardContent>
          </Card>
        ) : null}
        {mayEdit ? (
          <Card className="mt-3">
            <CardContent>
              <form action={saveMeetingNotesAction} className="grid gap-3">
                <input type="hidden" name="id" value={m.id} />
                <Field text="Host's summary (optional, in your own words)">
                  <Textarea name="summary" rows={3} maxLength={4000} defaultValue={m.summary} className="field-sizing-fixed" />
                </Field>
                <Field text="Notes">
                  <Textarea name="notes" rows={6} maxLength={20000} defaultValue={m.notes} placeholder="What was said and agreed" className="field-sizing-fixed" />
                </Field>
                <Button type="submit" variant="outline" className="w-fit">Save notes</Button>
              </form>
            </CardContent>
          </Card>
        ) : m.summary || m.notes ? (
          <Card className="mt-3">
            <CardContent className="grid gap-3">
              {m.summary ? <div><p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Host&apos;s summary</p><p className="mt-1 whitespace-pre-line">{m.summary}</p></div> : null}
              {m.notes ? <div><p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Notes</p><p className="mt-1 whitespace-pre-line">{m.notes}</p></div> : null}
            </CardContent>
          </Card>
        ) : !m.ai?.summary ? (
          <p className="mt-2 text-sm text-muted-foreground">No summary or notes yet.</p>
        ) : null}
      </section>

      {/* ---- the transcript and the agents ---- */}
      {mayEdit || transcript ? (
        <section>
          <Heading>Transcript</Heading>
          {mayEdit ? (
            <Card className="mt-2">
              <CardContent>
                {!geminiConfigured() ? (
                  <Alert variant="warning" className="mb-3">
                    <AlertDescription className="text-inherit">Gemini is not set up on this server (GEMINI_API_KEY), so a transcript is kept but nothing is written from it.</AlertDescription>
                  </Alert>
                ) : null}
                <form action={readTranscriptAction} className="grid gap-3">
                  <input type="hidden" name="id" value={m.id} />
                  <Field text={transcript ? "Paste a new transcript to replace the one kept, or leave this empty to read the kept one again" : "Paste the transcript of the meeting (from Google Meet, Zoom, Teams, or typed notes of who said what)"}>
                    <Textarea name="transcript" rows={6} maxLength={MEETING_TRANSCRIPT_MAX} placeholder={"Ali: we need the winter stock count by Friday.\nSara: I will do it with the warehouse team."} className="field-sizing-fixed font-mono text-xs md:text-xs" />
                  </Field>
                  <Field text="Or choose the transcript file (.txt, .vtt or .srt)">
                    <Input name="file" type="file" accept=".txt,.vtt,.srt,.md,text/plain,text/vtt" />
                  </Field>
                  <Label className="flex items-start gap-2 leading-normal font-normal">
                    <Checkbox name="assign" className="mt-0.5" />
                    <span>Assign the clear tasks straight away: the ones where a person was named and the checking agent found it in the transcript. Each owner gets an alert. Everything else waits below for you to check.</span>
                  </Label>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button type="submit">{m.ai ? "Read the transcript again" : "Read the transcript"}</Button>
                    <AgentsBusy />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Four AI agents read it under one orchestrator: one writes the summary, one finds what has to be done, one picks the person for each thing, and one checks each thing against what was said. The transcript is sent to Google Gemini to be read, and kept here with the meeting.
                    The app does not make a transcript from a call or a recording itself: turn transcripts on in the meeting platform and bring the text here.
                  </p>
                </form>
              </CardContent>
            </Card>
          ) : null}
          {transcript ? (
            <Card className="mt-3 py-0">
              <CardContent className="px-0">
                <Disclosure summary={`The transcript kept for this meeting (${Math.ceil(transcript.length / 1000)}k characters)`} triggerClassName="p-4" contentClassName="pb-0">
                  <pre className="max-h-96 overflow-auto px-4 pb-4 font-mono text-xs wrap-anywhere whitespace-pre-wrap">{transcript}</pre>
                </Disclosure>
              </CardContent>
            </Card>
          ) : null}
        </section>
      ) : null}

      {/* ---- action items ---- */}
      <section id="actions" className="scroll-mt-16">
        <Heading
          action={
            mayEdit && toAssign.length ? (
              <form action={allActionsToTasksAction}>
                <input type="hidden" name="id" value={m.id} />
                <Button type="submit" size="sm">Assign all {toAssign.length} as tasks</Button>
              </form>
            ) : null
          }
        >
          Action items and follow-up tasks
        </Heading>
        {m.actions.length ? (
          <div className="mt-2 grid gap-3">
            {m.actions.map((a) => (
              <ActionItem key={a.id} a={a} meetingId={m.id} host={m.host} mayEdit={mayEdit} people={people} />
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">Nothing to do has been written down yet.{mayEdit ? " Add one below, or read the transcript and the agents will list them." : ""}</p>
        )}
        {mayEdit ? (
          <Card className="mt-3">
            <CardContent>
              <form action={addActionItemAction} className="grid gap-2 sm:grid-cols-[2fr_1fr_auto_auto]">
                <input type="hidden" name="id" value={m.id} />
                <Input name="text" required maxLength={300} placeholder="What has to be done" aria-label="Action item" />
                <NativeSelect name="owner" defaultValue="" className="w-full" aria-label="Who it is for">
                  <NativeSelectOption value="">The host</NativeSelectOption>
                  {people.map((p) => <NativeSelectOption key={p.email} value={p.email}>{p.name || p.email}</NativeSelectOption>)}
                </NativeSelect>
                <Input name="due" type="date" aria-label="Due date" />
                <Button type="submit" variant="outline">Add</Button>
              </form>
            </CardContent>
          </Card>
        ) : null}
      </section>

      {/* ---- recordings ---- */}
      <section id="recordings" className="scroll-mt-16">
        <Heading>Recordings</Heading>
        {recordings.length ? (
          <div className="mt-2 grid gap-3">
            {recordings.map((r) => (
              <Card key={r.id} size="sm">
                <CardContent className="grid gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{r.title}</p>
                    {r.recorded_on ? <span className="text-sm text-muted-foreground">{dayText(r.recorded_on)}</span> : null}
                    {r.duration_mins ? <span className="text-sm text-muted-foreground">{lengthText(r.duration_mins)}</span> : null}
                    <Pill tone={r.share === "people" ? "info" : "muted"}>{r.share === "people" ? "Everyone in the meeting" : `Managers${r.shared_with.length ? ` and ${r.shared_with.length} named` : " only"}`}</Pill>
                  </div>
                  {playsHere(r.url) ? (
                    /\.(mp3|m4a|wav|ogg)(\?|#|$)/i.test(r.url) ? (
                      <audio controls preload="none" src={r.url} className="w-full max-w-xl" />
                    ) : (
                      <video controls preload="none" src={r.url} className="aspect-video w-full max-w-2xl rounded-lg bg-black" />
                    )
                  ) : null}
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <a href={r.url} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-4">{playsHere(r.url) ? "Open in a new tab" : "Open the recording where it is kept"}</a>
                    {playsHere(r.url) ? <a href={r.url} download className="underline underline-offset-4">Download</a> : null}
                    <span className="text-xs text-muted-foreground">Added by {nameOf(r.added_by)}, who confirmed everyone was told it was being recorded.</span>
                    {mayEdit ? (
                      <form action={removeRecordingAction} className="ml-auto">
                        <input type="hidden" name="id" value={m.id} />
                        <input type="hidden" name="recording" value={r.id} />
                        <Button type="submit" variant="ghost" size="sm">Remove</Button>
                      </form>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">{m.recordings.length ? "This meeting has a recording, but it is not shared with you." : "No recording has been added."}</p>
        )}
        {mayEdit ? (
          <Card className="mt-3 py-0">
            <CardContent className="px-0">
              <Disclosure summary="Add a recording" triggerClassName="p-4" contentClassName="pb-0">
                <form action={addRecordingAction} className="grid gap-3 p-4 pt-0 sm:grid-cols-2">
                  <input type="hidden" name="id" value={m.id} />
                  <Field text="Link to the recording" className="sm:col-span-2">
                    <Input name="url" type="url" required maxLength={600} placeholder="https:// the link Google Meet, Zoom or Teams gave for the recording" />
                  </Field>
                  <Field text="Name"><Input name="title" maxLength={160} placeholder="Recording" /></Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field text="Recorded on"><Input name="recorded_on" type="date" defaultValue={meetingDay(m) <= today ? meetingDay(m) : ""} max={today} /></Field>
                    <Field text="Length, minutes"><Input name="duration_mins" type="number" min={1} max={1440} /></Field>
                  </div>
                  <Field text="Who can open it">
                    <NativeSelect name="share" defaultValue="people" className="w-full">
                      <NativeSelectOption value="people">Everyone in the meeting</NativeSelectOption>
                      <NativeSelectOption value="managers">Only the people who run Workforce, and those named here</NativeSelectOption>
                    </NativeSelect>
                  </Field>
                  <div className="grid content-start gap-1">
                    <span className="text-sm text-muted-foreground">Also share with (optional)</span>
                    <PeoplePicker name="shared_with" ariaLabel="Also share the recording with" options={people.map((p) => ({ value: p.email, label: p.name || p.email }))} />
                  </div>
                  <Label className="flex items-start gap-2 leading-normal font-normal sm:col-span-2">
                    <Checkbox name="consent" required className="mt-0.5" />
                    <span>I confirm that everyone in this meeting was told it was being recorded and did not object.</span>
                  </Label>
                  <Button type="submit" className="w-fit">Add recording</Button>
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    The app does not record a call and does not store the file: the recording stays on the meeting platform, and that platform decides who can open the link. A direct link to a video or sound file plays on this page; any other link opens where it is kept.
                  </p>
                </form>
              </Disclosure>
            </CardContent>
          </Card>
        ) : null}
      </section>
    </Shell>
  );
}

function ActionItem({ a, meetingId, host, mayEdit, people }: { a: WfActionItem; meetingId: string; host: string; mayEdit: boolean; people: { email: string; name: string }[] }) {
  const owner = a.owner || host;
  const open = !a.task_id && !a.done;
  return (
    <Card size="sm" className={a.done ? "opacity-60" : ""}>
      <CardContent className="grid gap-2">
        <div className="flex flex-wrap items-start gap-2">
          <p className={cn("min-w-0 flex-1 basis-64 font-medium", a.done && "line-through")}>{a.text}</p>
          {a.task_id ? (
            <Link href={`/tasks/${encodeURIComponent(a.task_id)}`} className="text-sm font-medium underline underline-offset-4">Open the task</Link>
          ) : mayEdit && !a.done ? (
            <form action={actionToTaskAction}>
              <input type="hidden" name="id" value={meetingId} />
              <input type="hidden" name="item" value={a.id} />
              <Button type="submit" size="sm">Assign as a task</Button>
            </form>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <span>For <span className="font-medium">{nameOf(owner)}</span>{a.owner ? "" : " (the host: nobody was picked)"}</span>
          <span className="text-muted-foreground">{a.due ? `, due ${dayText(a.due)}` : ", no due date"}</span>
          {a.priority && a.priority !== "medium" ? <PriorityPill priority={a.priority} /> : null}
          {a.task_id ? <Pill tone="good">Task assigned</Pill> : a.done ? <Pill tone="muted">Done</Pill> : null}
          {a.ai ? <Pill tone="info">Suggested by the agents</Pill> : null}
          {a.ai && a.sure && open ? <Pill tone={a.sure === "high" ? "good" : a.sure === "medium" ? "warn" : "bad"}>{SURE_TEXT[a.sure]}</Pill> : null}
          {a.ai && open ? <Pill tone={a.checked ? "good" : "warn"}>{a.checked ? "Found in the transcript" : "Not checked against the transcript"}</Pill> : null}
        </div>
        {a.ai && (a.why || a.quote) ? (
          <p className="text-xs text-muted-foreground">
            {a.why ? <>Why this person: {a.why}. </> : null}
            {a.quote ? <>From the transcript: &ldquo;{a.quote}&rdquo;</> : null}
          </p>
        ) : null}
        {a.ai && open && !isClear(a) && mayEdit ? <p className="text-xs text-amber-700 dark:text-amber-400">Check who this is for before you assign it.</p> : null}
        {mayEdit && open ? (
          <Disclosure summary="Change what, who or when" triggerClassName="py-1 text-sm text-muted-foreground" contentClassName="pb-0">
            <form action={saveActionItemAction} className="grid gap-2 sm:grid-cols-[2fr_1fr_auto_auto]">
              <input type="hidden" name="id" value={meetingId} />
              <input type="hidden" name="item" value={a.id} />
              <Input name="text" required maxLength={300} defaultValue={a.text} aria-label="What has to be done" />
              <NativeSelect name="owner" defaultValue={a.owner} className="w-full" aria-label="Who it is for">
                <NativeSelectOption value="">The host</NativeSelectOption>
                {people.map((p) => <NativeSelectOption key={p.email} value={p.email}>{p.name || p.email}</NativeSelectOption>)}
              </NativeSelect>
              <Input name="due" type="date" defaultValue={a.due} aria-label="Due date" />
              <Button type="submit" variant="outline">Save</Button>
            </form>
          </Disclosure>
        ) : null}
        {mayEdit && !a.task_id ? (
          <div className="flex gap-2">
            <form action={setActionItemAction}>
              <input type="hidden" name="id" value={meetingId} />
              <input type="hidden" name="item" value={a.id} />
              <Button type="submit" variant="ghost" size="sm">{a.done ? "Mark as not done" : "Mark as done, no task needed"}</Button>
            </form>
            <form action={setActionItemAction}>
              <input type="hidden" name="id" value={meetingId} />
              <input type="hidden" name="item" value={a.id} />
              <input type="hidden" name="remove" value="1" />
              <Button type="submit" variant="ghost" size="sm">Remove</Button>
            </form>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
