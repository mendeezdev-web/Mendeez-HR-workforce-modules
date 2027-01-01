"use server";

// Meetings. The people who run Workforce schedule them; after that the host of a meeting changes it too: the details,
// the notes, the action items and the recordings. A recording here is a link to where the meeting platform saved it:
// the app does not record a call itself, and a link is only kept with the word of the person adding it that everyone
// in the meeting was told it was being recorded.
import { redirect } from "next/navigation";
import { MEETING_TRANSCRIPT_MAX } from "@/lib/constants";
import type { WfActionItem, WfMeeting, WfMeetingDoc, WfRecording } from "@/lib/types";
import { directory, person, requireWrite } from "@/lib/access";
import { newId, pktToday } from "@/lib/hr/leave";
import { agentPeople, getRoster } from "@/lib/live/workforce";
import { addMeeting, changeMeeting, docOf, getMeeting, newMeetingId, saveTranscript, transcriptOf } from "@/lib/records/meetings";
import { addTask, addTaskEvent } from "@/lib/records/tasks";
import { requireUser } from "@/lib/session";
import { sendAlert } from "@/lib/services/alerts";
import { runMeetingAgents } from "@/lib/services/meeting-agents";
import { writesWorkforce } from "@/lib/workforce/access";
import { isClear } from "@/lib/workforce/meeting-agents";
import { cleanLink, cleanPeople, cleanTranscript, editsMeeting, invitedEmails, meetingTimes } from "@/lib/workforce/meetings";

const field = (formData: FormData, name: string) => String(formData.get(name) || "").trim();
const KNOWN = new Set(["not-ready", "busy", "missing"]);
const code = (e: unknown) => (e instanceof Error && KNOWN.has(e.message) ? e.message : "save");
const page = (id: string) => `/meetings/${encodeURIComponent(id)}`;
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Karachi", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Every active login, as the set a host or a participant is picked from. */
const logins = () => new Set(directory().filter((p) => p.active).map((p) => p.email));

/** What the schedule form holds, checked. A string is the ?e= word of the refusal. */
function fromForm(formData: FormData): { doc: Pick<WfMeetingDoc, "title" | "description" | "agenda" | "host" | "people" | "teams" | "link" | "place" | "recorded">; times: { starts_at: string; ends_at: string } } | string {
  const title = field(formData, "title").slice(0, 160);
  if (!title) return "meeting-title";
  const times = meetingTimes(field(formData, "day"), field(formData, "time"), Number(field(formData, "minutes")));
  if (!times) return "meeting-time";
  const known = logins();
  const host = field(formData, "host").toLowerCase();
  if (!known.has(host)) return "meeting-host";
  const rawLink = field(formData, "link");
  const link = cleanLink(rawLink);
  if (rawLink && !link) return "meeting-link";
  return {
    times,
    doc: {
      title,
      description: field(formData, "description").slice(0, 2000),
      agenda: field(formData, "agenda").slice(0, 4000),
      host,
      people: cleanPeople(formData.getAll("people").map(String), known).filter((e) => e !== host),
      teams: [...new Set(formData.getAll("teams").map((t) => String(t).trim()).filter(Boolean))].slice(0, 40),
      link,
      place: field(formData, "place").slice(0, 160),
      recorded: formData.get("recorded") === "on",
    },
  };
}

/** The logins a meeting's alert goes to, without the person doing the change. */
async function invited(m: Pick<WfMeetingDoc, "host" | "people" | "teams">, but = ""): Promise<string[]> {
  const roster = m.teams.length ? (await getRoster()).people : [];
  return invitedEmails(m, roster).filter((e) => e !== but.toLowerCase());
}

const recordedLine = (on: boolean) => (on ? "\nThis meeting will be recorded. Tell the host before it starts if you do not agree." : "");

export async function createMeetingAction(formData: FormData) {
  const by = await requireWrite("workforce");
  if (!writesWorkforce(by)) redirect("/meetings?e=manager");
  const input = fromForm(formData);
  if (typeof input === "string") redirect(`/meetings?e=${input}&new=1`);
  const id = newMeetingId();
  try {
    await addMeeting(id, input.times, { ...input.doc, notes: "", summary: "", actions: [], recordings: [], created_by: by.toLowerCase(), created_at: new Date().toISOString() });
  } catch (e) {
    redirect(`/meetings?e=${code(e)}`);
  }
  const to = await invited(input.doc, by);
  if (to.length) {
    await sendAlert(`Meeting: ${input.doc.title}`, `${when(input.times.starts_at)}, hosted by ${person(input.doc.host)?.name || input.doc.host}.${recordedLine(input.doc.recorded)}`, { url: page(id), kind: "meeting" }, to);
  }
  redirect(`${page(id)}?ok=meeting-made`);
}

/**
 * The meeting, after the check that this person may change it: its host, or one of the people who run Workforce. Every
 * action below signs the person in with { own: true } and then comes here, so a login that only looks can still keep
 * the notes of a meeting it hosts, and nothing of anyone else's.
 */
async function editor(email: string, id: string): Promise<WfMeeting> {
  const meeting = await getMeeting(id);
  if (!meeting) redirect("/meetings?e=missing");
  if (!editsMeeting(meeting, email, writesWorkforce(email))) redirect(`${page(id)}?e=meeting-own`);
  return meeting;
}

/** One change to the document of a meeting, then back to its page with the answer. */
async function change(id: string, by: string, edit: (m: WfMeeting) => ReturnType<Parameters<typeof changeMeeting>[1]>, ok: string): Promise<never> {
  try {
    await changeMeeting(id, edit, by);
  } catch (e) {
    const word = e instanceof Error ? e.message : "";
    redirect(`${page(id)}?e=${/^(meeting|recording|action)-/.test(word) ? word : code(e)}`);
  }
  redirect(`${page(id)}?ok=${ok}`);
}

export async function saveMeetingAction(formData: FormData) {
  const id = field(formData, "id");
  const email = await requireUser({ own: true });
  const meeting = await editor(email, id);
  const input = fromForm(formData);
  if (typeof input === "string") redirect(`${page(id)}?e=${input}&edit=1`);
  const moved = input.times.starts_at !== meeting.starts_at;
  try {
    await changeMeeting(id, (m) => ({ doc: { ...docOf(m), ...input.doc }, ...input.times }), email);
  } catch (e) {
    redirect(`${page(id)}?e=${code(e)}`);
  }
  // a new time goes to everyone; a new name on the list only to the people who were not on it before
  const before = new Set(await invited(meeting));
  const now = await invited(input.doc, email);
  const to = moved ? now : now.filter((e) => !before.has(e));
  if (to.length && !meeting.cancelled) {
    await sendAlert(`${moved ? "Meeting moved" : "Meeting"}: ${input.doc.title}`, `${when(input.times.starts_at)}, hosted by ${person(input.doc.host)?.name || input.doc.host}.${recordedLine(input.doc.recorded)}`, { url: page(id), kind: "meeting" }, to);
  }
  redirect(`${page(id)}?ok=meeting-saved`);
}

/** Cancels a meeting, or with back=1 puts a cancelled one back. */
export async function cancelMeetingAction(formData: FormData) {
  const id = field(formData, "id");
  const email = await requireUser({ own: true });
  const meeting = await editor(email, id);
  const back = formData.get("back") === "1";
  try {
    await changeMeeting(id, (m) => ({ doc: docOf(m), cancelled: !back }), email);
  } catch (e) {
    redirect(`${page(id)}?e=${code(e)}`);
  }
  const to = await invited(meeting, email);
  if (to.length && Date.parse(meeting.ends_at) > Date.now()) {
    await sendAlert(`${back ? "Meeting is on again" : "Meeting cancelled"}: ${meeting.title}`, `${when(meeting.starts_at)}.`, { url: page(id), kind: "meeting" }, to);
  }
  redirect(`${page(id)}?ok=${back ? "meeting-back" : "meeting-cancelled"}`);
}

export async function saveMeetingNotesAction(formData: FormData) {
  const id = field(formData, "id");
  const email = await requireUser({ own: true });
  await editor(email, id);
  await change(id, email, (m) => ({ doc: { ...docOf(m), notes: field(formData, "notes").slice(0, 20000), summary: field(formData, "summary").slice(0, 4000) } }), "notes");
}

// ---- action items ----

export async function addActionItemAction(formData: FormData) {
  const id = field(formData, "id");
  const email = await requireUser({ own: true });
  await editor(email, id);
  const text = field(formData, "text").slice(0, 300);
  if (!text) redirect(`${page(id)}?e=action-text`);
  const owner = field(formData, "owner").toLowerCase();
  const due = field(formData, "due");
  await change(
    id,
    email,
    (m) => ({ doc: { ...docOf(m), actions: [...m.actions, { id: newId("ai"), text, owner: logins().has(owner) ? owner : "", due: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : "", done: false }].slice(0, 100) } }),
    "action",
  );
}

/** Ticks an action item done or not done, or with remove=1 takes it off the list. */
export async function setActionItemAction(formData: FormData) {
  const id = field(formData, "id");
  const email = await requireUser({ own: true });
  await editor(email, id);
  const item = field(formData, "item");
  const remove = formData.get("remove") === "1";
  await change(id, email, (m) => ({ doc: { ...docOf(m), actions: remove ? m.actions.filter((a) => a.id !== item) : m.actions.map((a) => (a.id === item ? { ...a, done: !a.done } : a)) } }), "saved");
}

/** Makes the task of one action item, for its owner (the host when it has none), and tells the owner. Gives the task's number. */
async function makeTask(meeting: WfMeeting, item: WfActionItem, by: string): Promise<string> {
  const owner = item.owner || meeting.host;
  const taskId = await addTask({ title: item.text, team: "general", owner, due: item.due, priority: item.priority || "medium", description: `Follow-up from the meeting "${meeting.title}" of ${when(meeting.starts_at)}.` }, by);
  await addTaskEvent(taskId, by, "link", meeting.title, { url: page(meeting.id) });
  if (owner !== by.toLowerCase()) {
    await sendAlert(`New task: ${item.text.slice(0, 80)}`, `From the meeting "${meeting.title}", given by ${person(by)?.name || by}.${item.due ? ` Due ${item.due}.` : ""}`, { url: `/tasks/${taskId}`, kind: "task" }, [owner]);
  }
  return taskId;
}

/** Makes a task of an action item, for its owner, and keeps the task's number on the item so it is made once. */
export async function actionToTaskAction(formData: FormData) {
  const id = field(formData, "id");
  const email = await requireUser({ own: true });
  const meeting = await editor(email, id);
  const item = meeting.actions.find((a) => a.id === field(formData, "item"));
  if (!item) redirect(`${page(id)}?e=missing`);
  if (item.task_id) redirect(`/tasks/${encodeURIComponent(item.task_id)}`);
  try {
    const taskId = await makeTask(meeting, item, email);
    await changeMeeting(id, (m) => ({ doc: { ...docOf(m), actions: m.actions.map((a) => (a.id === item.id ? { ...a, task_id: taskId } : a)) } }), email);
  } catch (e) {
    redirect(`${page(id)}?e=${code(e)}`);
  }
  redirect(`${page(id)}?ok=action-task`);
}

/** Makes a task of every action item that has none yet and is not ticked done: the way to give out everything a meeting left to do at once. */
export async function allActionsToTasksAction(formData: FormData) {
  const id = field(formData, "id");
  const email = await requireUser({ own: true });
  const meeting = await editor(email, id);
  const open = meeting.actions.filter((a) => !a.task_id && !a.done);
  if (!open.length) redirect(`${page(id)}?e=action-none`);
  const made = new Map<string, string>();
  try {
    for (const item of open) made.set(item.id, await makeTask(meeting, item, email));
  } catch {
    // what was made so far is kept on its items below, so a second press does not make those again
  }
  try {
    if (made.size) await changeMeeting(id, (m) => ({ doc: { ...docOf(m), actions: m.actions.map((a) => (made.has(a.id) ? { ...a, task_id: made.get(a.id) } : a)) } }), email);
  } catch (e) {
    redirect(`${page(id)}?e=${code(e)}`);
  }
  redirect(`${page(id)}?${made.size === open.length ? "ok=action-tasks" : "e=save"}`);
}

// ---- the transcript: the agents write the summary and give out the work ----

/**
 * Keeps the transcript the host pasted (or the text file they chose) and runs the meeting agents over it
 * (lib/services/meeting-agents.ts): the summary and the decisions go on the meeting, and the things to do become action
 * items, each with the person the assigning agent picked, how sure it was and why.
 *
 * With "assign" ticked the orchestrator also makes the tasks straight away, but only of the items that are clear: a
 * person the assigning agent was sure of, and found in the transcript by the checking agent. The rest wait on the page
 * for the host to correct and assign. Reading again replaces the suggestions of the reading before, except the ones
 * already made into tasks.
 */
export async function readTranscriptAction(formData: FormData) {
  const id = field(formData, "id");
  const email = await requireUser({ own: true });
  const meeting = await editor(email, id);
  const file = formData.get("file");
  const typed = field(formData, "transcript");
  const fromFile = file instanceof File && file.size > 0 && file.size <= 2_000_000 ? await file.text() : "";
  const text = cleanTranscript(typed || fromFile, MEETING_TRANSCRIPT_MAX) || (await transcriptOf(id));
  if (text.length < 200) redirect(`${page(id)}?e=transcript-short`);
  try {
    await saveTranscript(id, text);
  } catch (e) {
    redirect(`${page(id)}?e=${code(e)}`);
  }
  // the people the agents may give work to: every active head-office login and the people of the meeting, with their job and their open tasks
  const people = await agentPeople(new Set(await invited(meeting)));
  let run: Awaited<ReturnType<typeof runMeetingAgents>>;
  try {
    run = await runMeetingAgents({ title: meeting.title, when: when(meeting.starts_at), day: meeting.starts_at.slice(0, 10), agenda: meeting.agenda, transcript: text, people });
  } catch (e) {
    const word = e instanceof Error ? e.message : "";
    redirect(`${page(id)}?e=${word === "missing-key" ? "ai-key" : "ai-failed"}`);
  }
  const suggested: WfActionItem[] = run.actions.map((a) => ({ id: newId("ai"), done: false, ai: true, ...a }));
  // the orchestrator assigns: the clear ones become tasks now, when the host asked for that
  let assigned = 0;
  if (formData.get("assign") === "on") {
    for (const item of suggested.filter(isClear)) {
      try {
        item.task_id = await makeTask(meeting, item, email);
        assigned++;
      } catch {
        // left as a suggestion: the host can make the task from the page
      }
    }
  }
  const ai = { summary: run.summary, decisions: run.decisions, at: new Date().toISOString(), by: email.toLowerCase(), chars: text.length, steps: run.steps };
  try {
    await changeMeeting(id, (m) => ({ doc: { ...docOf(m), ai, actions: [...m.actions.filter((a) => !a.ai || a.task_id || a.done), ...suggested].slice(0, 100) } }), email);
  } catch (e) {
    redirect(`${page(id)}?e=${code(e)}`);
  }
  const left = suggested.length - assigned;
  redirect(`${page(id)}?ok=${!suggested.length ? "ai-read-none" : assigned && !left ? "ai-assigned" : assigned ? "ai-assigned-some" : "ai-read"}#summary`);
}

/** Changes who an action item is for and when it is due: the host corrects a suggestion before it becomes a task. */
export async function saveActionItemAction(formData: FormData) {
  const id = field(formData, "id");
  const email = await requireUser({ own: true });
  await editor(email, id);
  const item = field(formData, "item");
  const text = field(formData, "text").slice(0, 300);
  if (!text) redirect(`${page(id)}?e=action-text`);
  const owner = field(formData, "owner").toLowerCase();
  const due = field(formData, "due");
  await change(id, email, (m) => ({ doc: { ...docOf(m), actions: m.actions.map((a) => (a.id === item && !a.task_id ? { ...a, text, owner: logins().has(owner) ? owner : "", due: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : "" } : a)) } }), "saved");
}

// ---- recordings ----

export async function addRecordingAction(formData: FormData) {
  const id = field(formData, "id");
  const email = await requireUser({ own: true });
  await editor(email, id);
  const url = cleanLink(field(formData, "url"));
  if (!url) redirect(`${page(id)}?e=recording-link`);
  if (formData.get("consent") !== "on") redirect(`${page(id)}?e=recording-consent`);
  const on = field(formData, "recorded_on");
  const mins = Number(field(formData, "duration_mins"));
  const recording: WfRecording = {
    id: newId("rec"),
    title: field(formData, "title").slice(0, 160) || "Recording",
    url,
    recorded_on: /^\d{4}-\d{2}-\d{2}$/.test(on) && on <= pktToday() ? on : "",
    duration_mins: Number.isInteger(mins) && mins > 0 && mins <= 24 * 60 ? mins : 0,
    share: field(formData, "share") === "people" ? "people" : "managers",
    shared_with: cleanPeople(formData.getAll("shared_with").map(String), logins()),
    consent_by: email.toLowerCase(),
    added_by: email.toLowerCase(),
    at: new Date().toISOString(),
  };
  await change(id, email, (m) => ({ doc: { ...docOf(m), recordings: [...m.recordings, recording].slice(0, 50) } }), "recording");
}

/** Takes a recording's link off the meeting. The file itself stays where the platform keeps it. */
export async function removeRecordingAction(formData: FormData) {
  const id = field(formData, "id");
  const email = await requireUser({ own: true });
  await editor(email, id);
  const rec = field(formData, "recording");
  await change(id, email, (m) => ({ doc: { ...docOf(m), recordings: m.recordings.filter((r) => r.id !== rec) } }), "recording-removed");
}
