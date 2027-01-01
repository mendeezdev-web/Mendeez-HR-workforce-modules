// Meetings, pure: when one is upcoming or over, who is in it, who may open a recording, and the month calendar.
import { MEETING_PEOPLE_MAX, PLAYABLE_RECORDING } from "@/lib/constants";
import type { WfMeeting, WfMeetingStatus, WfRecording } from "@/lib/types";
import { dayStartMs, pktDayOf } from "@/lib/workforce/shifts";

const addr = (e: string) => e.trim().toLowerCase();

export function meetingStatus(m: Pick<WfMeeting, "starts_at" | "ends_at" | "cancelled">, nowMs: number): WfMeetingStatus {
  if (m.cancelled) return "cancelled";
  if (nowMs < Date.parse(m.starts_at)) return "upcoming";
  return nowMs < Date.parse(m.ends_at) ? "ongoing" : "completed";
}

/** The host, the person who made it, everyone invited by name, and everyone in an invited department. */
export function inMeeting(m: Pick<WfMeeting, "host" | "people" | "teams" | "created_by">, email: string, department = ""): boolean {
  const me = addr(email);
  if (!me) return false;
  if (addr(m.host) === me || addr(m.created_by) === me || m.people.some((p) => addr(p) === me)) return true;
  return !!department && m.teams.some((t) => t.trim().toLowerCase() === department.trim().toLowerCase());
}

/** May change the meeting: the people who run Workforce, and its host. */
export function editsMeeting(m: Pick<WfMeeting, "host" | "created_by">, email: string, manager: boolean): boolean {
  return manager || addr(m.host) === addr(email) || addr(m.created_by) === addr(email);
}

/**
 * May play or download a recording. The people who run Workforce see every one. Anyone else must be in the meeting, and
 * the recording must be shared with the people of the meeting or with them by name.
 */
export function seesRecording(r: Pick<WfRecording, "share" | "shared_with">, inIt: boolean, email: string, manager: boolean): boolean {
  if (manager) return true;
  if (r.shared_with.some((e) => addr(e) === addr(email))) return true;
  return inIt && r.share === "people";
}

/** True for a link that plays on the page; any other recording opens where the meeting platform keeps it. */
export function playsHere(url: string): boolean {
  return PLAYABLE_RECORDING.test(url);
}

/** An https link, or "". Nothing else is kept as a joining link or a recording. */
export function cleanLink(url: string): string {
  const raw = String(url || "").trim().slice(0, 600);
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.username && !u.password ? u.toString() : "";
  } catch {
    return "";
  }
}

/** Emails from a list typed with commas, spaces or new lines: lower case, once each, at most MEETING_PEOPLE_MAX. */
export function cleanPeople(values: string[], known?: ReadonlySet<string>): string[] {
  const out = new Set<string>();
  for (const v of values.flatMap((x) => String(x || "").split(/[\s,;]+/))) {
    const e = addr(v);
    if (e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && (!known || known.has(e))) out.add(e);
  }
  return [...out].slice(0, MEETING_PEOPLE_MAX);
}

/** The start and end of a meeting from the form's day, time and length, or null when they do not make a time. */
export function meetingTimes(day: string, time: string, minutes: number): { starts_at: string; ends_at: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  if (!Number.isFinite(minutes) || minutes < 5 || minutes > 24 * 60) return null;
  const start = dayStartMs(day) + (Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))) * 60_000;
  if (Number.isNaN(start)) return null;
  return { starts_at: new Date(start).toISOString(), ends_at: new Date(start + minutes * 60_000).toISOString() };
}

export const meetingMinutes = (m: Pick<WfMeeting, "starts_at" | "ends_at">) => Math.round((Date.parse(m.ends_at) - Date.parse(m.starts_at)) / 60_000);

/** The weeks of a month (YYYY-MM), Monday first; days of the months before and after fill the first and last week. */
export function monthWeeks(month: string): { day: string; inMonth: boolean }[][] {
  const first = new Date(`${month}-01T12:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const start = first.getTime() - lead * 86_400_000;
  const weeks: { day: string; inMonth: boolean }[][] = [];
  for (let w = 0; w < 6; w++) {
    const week = Array.from({ length: 7 }, (_, i) => {
      const day = new Date(start + (w * 7 + i) * 86_400_000).toISOString().slice(0, 10);
      return { day, inMonth: day.slice(0, 7) === month };
    });
    if (w > 3 && !week.some((d) => d.inMonth)) break;
    weeks.push(week);
  }
  return weeks;
}

/** The month before or after, as YYYY-MM. */
export function shiftMonth(month: string, by: number): string {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 15));
  return d.toISOString().slice(0, 7);
}

/** The Pakistan day a meeting starts on. */
export const meetingDay = (m: Pick<WfMeeting, "starts_at">) => pktDayOf(Date.parse(m.starts_at));

// ---- the transcript (what the agents make of it is in lib/workforce/meeting-agents.ts) ----

/** A transcript as it is kept: the text of a .vtt or .srt file without its cue numbers and time lines, trimmed and cut at `max`. */
export function cleanTranscript(raw: string, max: number): string {
  return String(raw || "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => !/^\s*(WEBVTT.*|\d+|(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->.*)\s*$/.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

/** The logins a meeting's alerts go to: the host, everyone invited by name, and the linked logins of the invited departments. */
export function invitedEmails(m: Pick<WfMeeting, "host" | "people" | "teams">, roster: { email: string; department: string }[]): string[] {
  const to = new Set([m.host, ...m.people].map(addr).filter(Boolean));
  if (m.teams.length) {
    const teams = new Set(m.teams.map((t) => t.trim().toLowerCase()));
    for (const p of roster) if (p.email && teams.has(p.department.trim().toLowerCase())) to.add(addr(p.email));
  }
  return [...to];
}
