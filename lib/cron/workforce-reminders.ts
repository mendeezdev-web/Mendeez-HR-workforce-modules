// The Workforce reminders, sent to the bell (and the phone, once push is set up): a shift about to start, a task due
// today, a task that went overdue, a meeting about to start. It also deletes the location rows that are older than the
// number of days on Workforce > Settings. Called every 15 minutes (app/api/cron/workforce-reminders).
//
// Nothing is sent twice: each reminder has a key in app_wf_sent, and only the run that writes the key sends it.
import { WF_SENT_TABLE } from "@/lib/constants";
import { dbDelete, dbInsertIgnore } from "@/lib/api/db";
import { addDays, pktToday } from "@/lib/hr/leave";
import { getLeaveDoc, getPolicy } from "@/lib/live/hr-docs";
import { dropOldPings, getRoster, wfMissing } from "@/lib/live/workforce";
import { listMeetings } from "@/lib/records/meetings";
import { listTasks } from "@/lib/records/tasks";
import { sendAlert } from "@/lib/services/alerts";
import { isOpenTask } from "@/lib/tasks-rules";
import { isHoliday, onLeaveOn } from "@/lib/workforce/board";
import { invitedEmails } from "@/lib/workforce/meetings";
import { taskPeople } from "@/lib/workforce/performance";
import { shiftText, shiftWindow, worksOn } from "@/lib/workforce/shifts";

type Due = { key: string; title: string; body: string; url: string; kind: "shift" | "task" | "meeting"; to: string[]; high?: boolean };

const SHIFT_AHEAD_MS = 40 * 60_000;
const MEETING_AHEAD_MS = 35 * 60_000;
const clock = (ms: number) => new Date(ms + 5 * 3_600_000).toISOString().slice(11, 16);

/** What is due a reminder at `nowMs`. Pure apart from its reads, so a run can be looked at without sending anything. */
export async function dueReminders(nowMs: number): Promise<Due[]> {
  const today = pktToday(nowMs);
  const out: Due[] = [];
  const [roster, policy, leave, tasks, meetings] = await Promise.all([
    getRoster(),
    getPolicy(),
    getLeaveDoc(today.slice(0, 4)),
    listTasks(),
    listMeetings(new Date(nowMs).toISOString(), new Date(nowMs + MEETING_AHEAD_MS).toISOString()),
  ]);

  // a shift that starts within the next 40 minutes, for the people due in today
  if (!isHoliday(policy, today)) {
    const away = onLeaveOn(leave.requests, today);
    for (const p of roster.people) {
      if (!p.email || !p.shift || away.has(p.id) || !worksOn(p.shift, today)) continue;
      const { startMs } = shiftWindow(p.shift, today);
      if (startMs > nowMs && startMs - nowMs <= SHIFT_AHEAD_MS) {
        out.push({ key: `shift:${p.email}:${today}`, title: `Your shift starts at ${p.shift.start}`, body: `${p.shift.name}, ${shiftText(p.shift)}.`, url: "/my", kind: "shift", to: [p.email] });
      }
    }
  }

  // tasks: due today (from 09:00), and the ones that went overdue last night
  if (clock(nowMs) >= "09:00") {
    const yesterday = addDays(today, -1);
    for (const t of tasks.filter(isOpenTask)) {
      const people = taskPeople(t);
      if (t.due === today && people.length) {
        out.push({ key: `due:${t.id}:${t.due}`, title: `Due today: ${t.title.slice(0, 80)}`, body: "This task is due today.", url: `/tasks/${t.id}`, kind: "task", to: people });
      } else if (t.due === yesterday) {
        const giver = (t.createdBy || t.assignedBy).toLowerCase();
        const to = [...new Set([...people, giver].filter(Boolean))];
        if (to.length) out.push({ key: `overdue:${t.id}:${t.due}`, title: `Overdue: ${t.title.slice(0, 80)}`, body: `This task was due on ${t.due} and is still open.`, url: `/tasks/${t.id}`, kind: "task", to, high: true });
      }
    }
  }

  // a meeting that starts within the next 35 minutes
  for (const m of meetings.rows) {
    if (m.cancelled) continue;
    const to = invitedEmails(m, roster.people);
    if (to.length) out.push({ key: `meet:${m.id}:${m.starts_at}`, title: `Meeting at ${clock(Date.parse(m.starts_at))}: ${m.title.slice(0, 80)}`, body: `${m.place || (m.link ? "Online" : "No place given")}.${m.recorded ? " This meeting will be recorded." : ""}`, url: `/meetings/${m.id}`, kind: "meeting", to });
  }
  return out;
}

export async function runWorkforceReminders(nowMs = Date.now()): Promise<{ ok: boolean; due: number; sent: number; note?: string }> {
  const due = await dueReminders(nowMs);
  const today = pktToday(nowMs);
  let fresh: Set<string>;
  try {
    // the day's clean-up has a key too, so it runs once a day
    const made = await dbInsertIgnore<{ key: string }>(WF_SENT_TABLE, [...due.map((d) => ({ key: d.key })), { key: `purge:${today}` }], "key");
    fresh = new Set(made.map((r) => r.key));
  } catch (e) {
    if (wfMissing(e)) return { ok: true, due: due.length, sent: 0, note: "0034_workforce.sql is not run yet, so nothing was sent" };
    throw e;
  }
  let sent = 0;
  for (const d of due.filter((x) => fresh.has(x.key))) {
    await sendAlert(d.title, d.body, { url: d.url, kind: d.kind, priority: d.high ? "high" : "default" }, d.to);
    sent++;
  }
  if (fresh.has(`purge:${today}`)) {
    const keep = (await getRoster()).settings.keep_days;
    await dropOldPings(keep).catch((e) => console.warn("[workforce] old location rows not deleted:", e instanceof Error ? e.message : e));
    await dbDelete(WF_SENT_TABLE, `at=lt.${encodeURIComponent(new Date(nowMs - 40 * 86_400_000).toISOString())}`).catch(() => {});
  }
  return { ok: true, due: due.length, sent };
}
