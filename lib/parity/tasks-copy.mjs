// Moving the task list: live's data/tasks.json -> the new app's app_tasks table (cutover step 3 for the Tasks module).
// Pure functions only (no files, no network), used by scripts/parity/copy-tasks.mjs and tested in lib/parity/tasks-copy.test.ts.
// The copy is INSERT-ONLY: a task that is already there and identical is skipped, one that is there but different is a
// conflict and stops the run, and nothing already in the table is ever overwritten.
import { createHash } from "node:crypto";
import { canonicalJson } from "./book-copy.mjs";

/** The departments app_tasks accepts (scripts/sql/tasks-upgrade-2026-12-20.sql). */
export const ALLOWED_TEAMS = ["general", "retail", "warehouse", "planning", "ecom", "finance", "marketing", "hr", "ceo", "treasury", "consultant"];
const STATUSES = ["todo", "doing", "blocked", "done"];
const PRIORITIES = ["low", "medium", "high"];
const RESPONSE_TYPES = ["none", "short", "sheet"];

const iso = (v) => (v ? new Date(v).toISOString() : null);
const text = (v) => (v == null ? "" : String(v));

/** One live task as an app_tasks row. The id is kept (as text): 1 stays "1". */
export function liveTaskToRow(t) {
  return {
    id: String(t.id),
    title: text(t.title),
    team: text(t.department || "general").toLowerCase(),
    owner: text(t.assigned_to).toLowerCase(),
    due: text(t.due_date),
    priority: text(t.priority || "medium").toLowerCase(),
    status: text(t.status || "todo").toLowerCase(),
    at: iso(t.created_at),
    description: text(t.description),
    assigned_by: text(t.assigned_by).toLowerCase(),
    notes: text(t.notes),
    response_type: text(t.response_type || "none"),
    sheet_url: text(t.sheet_url),
    answer: text(t.answer),
    answered_at: iso(t.answered_at),
    answered_by: text(t.answered_by).toLowerCase(),
    created_by: text(t.created_by).toLowerCase(),
    updated_at: iso(t.updated_at),
    updated_by: text(t.updated_by).toLowerCase(),
    completed_at: iso(t.completed_at),
  };
}

/** A row read back from the table, in the same shape (timestamps as ISO text, missing text as ""). */
export function normaliseRow(r) {
  return {
    id: String(r.id),
    title: text(r.title), team: text(r.team), owner: text(r.owner), due: text(r.due), priority: text(r.priority), status: text(r.status),
    at: iso(r.at),
    description: text(r.description), assigned_by: text(r.assigned_by), notes: text(r.notes), response_type: text(r.response_type || "none"),
    sheet_url: text(r.sheet_url), answer: text(r.answer), answered_at: iso(r.answered_at), answered_by: text(r.answered_by),
    created_by: text(r.created_by), updated_at: iso(r.updated_at), updated_by: text(r.updated_by), completed_at: iso(r.completed_at),
  };
}

/** Why the table would refuse a row (its checks), or "" when it would accept it. */
export function refusal(row) {
  if (!row.id) return "no id";
  if (!row.title) return "no title";
  if (!ALLOWED_TEAMS.includes(row.team)) return `department "${row.team}" is not allowed`;
  if (!STATUSES.includes(row.status)) return `status "${row.status}" is not allowed`;
  if (!PRIORITIES.includes(row.priority)) return `priority "${row.priority}" is not allowed`;
  if (!RESPONSE_TYPES.includes(row.response_type)) return `response type "${row.response_type}" is not allowed`;
  if (!row.at) return "no creation time";
  return "";
}

/** SHA-256 over the rows sorted by id, each as canonical JSON (sorted keys). The same rows give the same value on both sides. */
export function tasksFingerprint(rows) {
  const lines = rows
    .map((r) => ({ id: String(r.id), json: canonicalJson(r) }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((r) => r.id + "\t" + r.json);
  return createHash("sha256").update(lines.join("\n"), "utf8").digest("hex");
}

/** Counts only: by status, by department, and how many carry each optional field. No task text. */
export function summariseTasks(rows) {
  const by = (key) => rows.reduce((m, r) => ((m[r[key]] = (m[r[key]] || 0) + 1), m), {});
  const have = (key) => rows.filter((r) => r[key]).length;
  return {
    rows: rows.length,
    byStatus: by("status"),
    byTeam: by("team"),
    withDescription: have("description"), withNotes: have("notes"), withAnswer: have("answer"), withSheet: have("sheet_url"), withDue: have("due"),
    highestId: rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0),
  };
}

/** What importing would do: insert what is missing, skip what is identical, stop on anything different. Idempotent. */
export function planTaskImport(liveRows, targetRows) {
  const target = new Map(targetRows.map((r) => [String(r.id), r]));
  const plan = { insert: [], same: [], conflict: [], refused: [] };
  for (const row of liveRows) {
    const why = refusal(row);
    if (why) { plan.refused.push({ id: row.id, why }); continue; }
    const there = target.get(row.id);
    if (!there) plan.insert.push(row);
    else if (canonicalJson(there) === canonicalJson(row)) plan.same.push(row.id);
    else plan.conflict.push(row.id);
  }
  return plan;
}

/** Live-shaped tasks.json from table rows (for the way back). `nextId` is the highest id plus one. */
export function rowsToLiveFile(rows) {
  const tasks = rows
    .map((r) => ({
      id: Number(r.id) || r.id, title: r.title, description: r.description, assigned_to: r.owner, assigned_by: r.assigned_by, department: r.team,
      due_date: r.due || null, priority: r.priority, status: r.status, notes: r.notes, response_type: r.response_type, sheet_url: r.sheet_url,
      answer: r.answer, answered_at: r.answered_at, answered_by: r.answered_by, created_at: r.at, created_by: r.created_by,
      updated_at: r.updated_at, updated_by: r.updated_by, completed_at: r.completed_at,
    }))
    .sort((a, b) => Number(a.id) - Number(b.id));
  return { tasks, next_id: tasks.reduce((m, t) => Math.max(m, Number(t.id) || 0), 0) + 1 };
}

/** Every one of these must hold before the CLI writes. The count must be typed in: it has to equal the rows to insert. */
export function checkTaskWriteGuards({ targetUrl, envUrl, confirmCount, toInsert, conflicts, refused }) {
  const problems = [];
  if (!targetUrl) problems.push("--target-url is missing");
  if (!envUrl) problems.push("SUPABASE_URL is not set");
  if (targetUrl && envUrl && targetUrl !== envUrl) problems.push("--target-url does not equal SUPABASE_URL exactly");
  if (conflicts === undefined || conflicts === null) problems.push("the target was not read (use --read-target)");
  else if (conflicts > 0) problems.push(conflicts + " task(s) are already there and different");
  if (refused > 0) problems.push(refused + " task(s) would be refused by the table");
  if (String(confirmCount) !== String(toInsert)) problems.push(`--confirm-count must equal the number of tasks to insert (${toInsert})`);
  if (toInsert === 0) problems.push("nothing to insert");
  return { ok: problems.length === 0, problems };
}
