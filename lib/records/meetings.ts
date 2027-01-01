// Meetings (app_wf_meetings, supabase/migrations/0034_workforce.sql). Server-only.
// The table holds when a meeting is and whether it was cancelled; everything else is in `doc`.
import { WF_MEETINGS_TABLE } from "@/lib/constants";
import type { WfMeeting, WfMeetingDoc, WfMeetingRow } from "@/lib/types";
import { DbError, dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { wfMissing } from "@/lib/live/workforce";

// every column but the transcript, which only the meeting's own page reads
const COLS = "id,starts_at,ends_at,cancelled,doc,updated_at";

const EMPTY: WfMeetingDoc = { title: "", description: "", agenda: "", host: "", people: [], teams: [], link: "", place: "", notes: "", summary: "", actions: [], recordings: [], recorded: false, created_by: "", created_at: "" };

function fromRow(r: WfMeetingRow): WfMeeting {
  const doc = { ...EMPTY, ...(r.doc || {}) };
  return {
    ...doc,
    people: Array.isArray(doc.people) ? doc.people : [],
    teams: Array.isArray(doc.teams) ? doc.teams : [],
    actions: Array.isArray(doc.actions) ? doc.actions : [],
    recordings: Array.isArray(doc.recordings) ? doc.recordings : [],
    id: r.id,
    starts_at: new Date(r.starts_at).toISOString(),
    ends_at: new Date(r.ends_at).toISOString(),
    cancelled: !!r.cancelled,
    updated_at: r.updated_at,
  };
}

export type MeetingsRead = { ready: boolean; rows: WfMeeting[] };

/** Meetings that start from `from` to `to` (ISO instants), oldest first. `ready` is false until the table exists. */
export async function listMeetings(from: string, to: string): Promise<MeetingsRead> {
  try {
    const rows = await dbSelect<WfMeetingRow>(WF_MEETINGS_TABLE, `select=${COLS}&starts_at=gte.${encodeURIComponent(from)}&starts_at=lt.${encodeURIComponent(to)}&order=starts_at.asc&limit=2000`);
    return { ready: true, rows: rows.map(fromRow) };
  } catch (e) {
    if (wfMissing(e)) return { ready: false, rows: [] };
    throw e;
  }
}

export async function getMeeting(id: string): Promise<WfMeeting | null> {
  try {
    const rows = await dbSelect<WfMeetingRow>(WF_MEETINGS_TABLE, `select=${COLS}&id=${eq(id)}&limit=1`);
    return rows[0] ? fromRow(rows[0]) : null;
  } catch (e) {
    if (wfMissing(e)) return null;
    throw e;
  }
}

export const newMeetingId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Adds a meeting. Throws "not-ready" until the table exists. */
export async function addMeeting(id: string, when: { starts_at: string; ends_at: string }, doc: WfMeetingDoc): Promise<void> {
  try {
    await dbInsert(WF_MEETINGS_TABLE, [{ id, ...when, cancelled: false, doc }]);
  } catch (e) {
    if (wfMissing(e)) throw new Error("not-ready");
    throw e;
  }
}

/**
 * Changes one meeting from a fresh read and saves only if nobody saved in between (the updated_at it read must still be
 * there), trying three times. `edit` returns the new document, and may return new times or the cancelled flag with it.
 * Throws "missing" or "busy".
 */
export async function changeMeeting(
  id: string,
  edit: (m: WfMeeting) => { doc: WfMeetingDoc; starts_at?: string; ends_at?: string; cancelled?: boolean } | string,
  by: string,
): Promise<WfMeeting> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const rows = await dbSelect<WfMeetingRow>(WF_MEETINGS_TABLE, `select=${COLS}&id=${eq(id)}&limit=1`);
    if (!rows[0]) throw new Error("missing");
    const was = fromRow(rows[0]);
    const next = edit(JSON.parse(JSON.stringify(was)) as WfMeeting);
    if (typeof next === "string") throw new Error(next);
    const saved = await dbUpdate<WfMeetingRow>(WF_MEETINGS_TABLE, `id=${eq(id)}&updated_at=${eq(rows[0].updated_at)}`, {
      doc: { ...next.doc, updated_by: by.toLowerCase() },
      starts_at: next.starts_at ?? was.starts_at,
      ends_at: next.ends_at ?? was.ends_at,
      cancelled: next.cancelled ?? was.cancelled,
      updated_at: new Date().toISOString(),
    });
    if (saved[0]) return fromRow(saved[0]);
  }
  throw new Error("busy");
}

// ---- the transcript (its own column, added to 0034_workforce.sql after the table) ----

const noColumn = (e: unknown) => e instanceof DbError && /42703|PGRST204|transcript/.test(e.message);

/** The transcript of one meeting; "" when there is none or the column is not there yet. */
export async function transcriptOf(id: string): Promise<string> {
  try {
    const rows = await dbSelect<{ transcript: string | null }>(WF_MEETINGS_TABLE, `select=transcript&id=${eq(id)}&limit=1`);
    return rows[0]?.transcript || "";
  } catch (e) {
    if (wfMissing(e) || noColumn(e)) return "";
    throw e;
  }
}

/** Keeps the transcript. Throws "not-ready" when the column is not there: 0034_workforce.sql has to be run (again). */
export async function saveTranscript(id: string, text: string): Promise<void> {
  try {
    const saved = await dbUpdate<{ id: string }>(WF_MEETINGS_TABLE, `id=${eq(id)}`, { transcript: text });
    if (!saved.length) throw new Error("missing");
  } catch (e) {
    if (wfMissing(e) || noColumn(e)) throw new Error("not-ready");
    throw e;
  }
}

/** The document part of a meeting, for an edit that keeps everything it does not name. */
export function docOf(m: WfMeeting): WfMeetingDoc {
  return {
    title: m.title,
    description: m.description,
    agenda: m.agenda,
    host: m.host,
    people: m.people,
    teams: m.teams,
    link: m.link,
    place: m.place,
    notes: m.notes,
    summary: m.summary,
    actions: m.actions,
    recordings: m.recordings,
    recorded: m.recorded,
    created_by: m.created_by,
    created_at: m.created_at,
    ...(m.ai ? { ai: m.ai } : {}),
  };
}
