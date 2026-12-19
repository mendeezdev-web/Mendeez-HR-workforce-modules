// Parity of the task list: the new dashboard's rules (lib/tasks-rules.ts) against the live dashboard's
// (finance-dashboard/tasks/index.html and api/tasks/*.js). Cutover plan step 2: the same tasks must give the same numbers.
//
// Live's task rules are browser code and cannot be imported, so lib/parity/live-tasks-rules.mjs holds a labelled COPY
// (file and line range for every function). The two halves:
//  1. Invented tasks, with live's answers saved in fixtures/tasks-cases.json (always runs, safe in CI). A second test
//     checks the saved answers still equal what the copy gives today, so the file cannot drift.
//  2. The live dashboard's real file (opt in): PARITY_LIVE_DIR=<path to finance-dashboard> npx vitest run lib/parity/tasks
//     reads data/tasks.json from there (read only; counts are printed, never task text).
//
// The two stores differ in shape, so each live task is mapped the way an import would (see toNew): department -> team,
// assigned_to -> owner, due_date -> due, created_at -> at, id -> text, and the text and time fields across.
//
// DIFFERENCES lists what the two are KNOWN to do differently, each with its reason. A difference not listed here fails,
// and a listed one that no longer shows up in the invented cases fails too.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { baseOrder, cleanNewTask, consultantKind, filterTasks, isOverdue, orderTasks, pktDay, taskKpis } from "@/lib/tasks-rules";
import type { Task } from "@/lib/types";
import cases from "@/lib/parity/fixtures/tasks-cases.json";
import { runLiveTasks } from "@/lib/parity/live-tasks-rules.mjs";

process.env.TZ = "Asia/Karachi"; // live compares dates in the browser's zone; compare as a Pakistani browser

type LiveTask = Record<string, any>;
type Answer = ReturnType<typeof runLiveTasks> & { nowIso: string };
type Validation = { name: string; body: Record<string, any> };

/** Known differences, by the start of the difference text. Each is live file:line vs new file:line, and why. */
export const DIFFERENCES: Record<string, string> = {
  "consultant.overdue": "live counts a blocked task that is also past due as overdue AND blocked (tasks/index.html:278,281); the new consultant list shows it once, as 'Blocked task' (lib/tasks-rules.ts consultantKind, from lib/live/consultant.ts:27-28)",
  "validate.department": "live also accepts the department 'all' (api/tasks/save.js:16); the new app's department list has ceo, treasury and consultant but not 'all' (lib/constants.ts TEAMS)",
  "validate.title-length": "live keeps the full title (api/tasks/save.js:95); the new app cuts it at 200 characters (lib/tasks-rules.ts cleanNewTask)",
  "validate.due": "live stores whatever due_date text it is given (api/tasks/save.js:100); the new app keeps only YYYY-MM-DD and blanks the rest",
};

function toNew(t: LiveTask): Task {
  const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : "");
  return {
    id: String(t.id), title: t.title, team: t.department, owner: t.assigned_to || "", due: t.due_date || "", priority: t.priority, status: t.status,
    at: iso(t.created_at), description: t.description || "", assignedBy: t.assigned_by || "", notes: t.notes || "", responseType: t.response_type || "none",
    sheetUrl: t.sheet_url || "", answer: t.answer || "", answeredAt: iso(t.answered_at), answeredBy: t.answered_by || "", createdBy: t.created_by || "",
    updatedAt: iso(t.updated_at), updatedBy: t.updated_by || "", completedAt: iso(t.completed_at),
  } as Task;
}


/** What differs between live's answer and the new rules, by name. `me` is the signed-in person's email. */
export function compare(live: Answer, liveTasks: LiveTask[], validations: Validation[] = [], me = ""): string[] {
  const out: string[] = [];
  const nowMs = Date.parse(live.nowIso);
  const today = pktDay(nowMs);
  const all = baseOrder(liveTasks.map(toNew));
  const k = live.kpis;
  const mine = taskKpis(all, me, nowMs);
  const num = (name: string, a: number, b: number) => { if (a !== b) out.push(`${name}: live ${a}, new ${b}`); };
  // the numbers on the six tiles
  num("kpi.todo", k.todo, mine.todo);
  num("kpi.doing", k.doing, mine.doing);
  num("kpi.blocked", k.blocked, mine.blocked);
  num("kpi.done", k.done, mine.done);
  num("kpi.mine", k.mine, mine.mine);
  num("kpi.overdue", k.overdue, mine.overdue);
  const byId = new Map(all.map((t) => [t.id, t]));
  const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
  // "same order" means the same tasks in the same run of sort keys: tasks that tie (same due date, same priority) may swap,
  // because live's own order among them is just the order of its file, which is not a rule anyone chose
  const sameRun = (a: string[], b: string[], key: (t: Task) => number) => same(a, b) && a.map((id) => key(byId.get(id)!)).join() === b.map((id) => key(byId.get(id)!)).join();
  const dueKey = (t: Task) => (t.due ? Date.parse(t.due) : Infinity);
  const prioKey = (t: Task) => ({ high: 0, medium: 1, low: 2 })[t.priority] ?? 1;
  const overdueIds = all.filter((t) => t.status !== "done" && isOverdue(t.due, today)).map((t) => t.id);
  if (!same(live.kpis.overdueIds, overdueIds)) out.push("kpi.overdue: the overdue tasks themselves differ");
  num("consultant.overdue", k.overdue, all.filter((t) => consultantKind(t, today) === "Overdue task").length);
  num("consultant.blocked", k.blocked, all.filter((t) => consultantKind(t, today) === "Blocked task").length);
  // the lists and their order, through the screen's own filter and sort
  const view = (f: Parameters<typeof filterTasks>[1], sort: string) => orderTasks(filterTasks(all, f), sort).map((t) => t.id);
  if (!sameRun(live.views.default, view({ assignee: me, status: "open" }, "due"), dueKey)) out.push("view.default: differs");
  if (!sameRun(live.views.openAll, view({ status: "open" }, "due"), dueKey)) out.push("view.open: differs");
  if (!sameRun(live.views.openByPriority, view({ status: "open" }, "priority"), prioKey)) out.push("order.priority: differs");
  if (!sameRun(live.views.doneAll, view({ status: "done" }, "due"), dueKey)) out.push("order.done: differs");
  // an import of live's file: tasks the new app would refuse
  for (const t of liveTasks) if (!cleanNewTask({ title: t.title || "x", team: t.department, owner: t.assigned_to || "x", due: "", priority: t.priority, status: t.status })) out.push(`import.department: task ${t.id} (${t.department}) refused`);
  // creating a task
  for (const v of validations) {
    const lv = live.validations.find((x: { name: string }) => x.name === v.name) as { error?: string; stored?: Record<string, string | null> };
    const b = v.body;
    const nv = cleanNewTask({ title: b.title ?? "", team: b.department ?? "general", owner: b.assigned_to ?? "", due: b.due_date ?? "", priority: b.priority ?? "", status: b.status });
    const liveOk = !lv.error;
    let key = "";
    if (liveOk !== Boolean(nv)) key = liveOk ? (!b.assigned_to ? "validate.owner" : "validate.department") : (lv.error!.startsWith("assigned_to") ? "validate.owner" : lv.error!.startsWith("priority") ? "validate.priority" : lv.error!.startsWith("department") ? "validate.department" : "validate.other");
    if (key) { out.push(`${key}: ${v.name}: live ${liveOk ? "accepts" : "refuses"}, new ${nv ? "accepts" : "refuses"}`); continue; }
    if (liveOk && nv) {
      if (String(lv.stored!.title).length !== nv.title.length) out.push(`validate.title-length: ${v.name}: live ${String(lv.stored!.title).length}, new ${nv.title.length}`);
      if ((lv.stored!.due_date || "") !== nv.due) out.push(`validate.due: ${v.name}: live "${lv.stored!.due_date}", new "${nv.due}"`);
    }
  }
  return out;
}

const listed = (d: string) => Object.keys(DIFFERENCES).some((k) => d.startsWith(k));
const unexpected = (diffs: string[]) => diffs.filter((d) => !listed(d));

type Case = { name: string; tasks: LiveTask[]; me: string; nowIso: string; validations: Validation[]; expected: Answer };
const answerOf = (c: Case): Answer => ({ ...c.expected, nowIso: c.nowIso }) as Answer;

describe("task list parity: invented cases against live's answers", () => {
  const seen = new Set<string>();
  for (const c of cases.cases as unknown as Case[]) {
    it(c.name, () => {
      const diffs = compare(answerOf(c), c.tasks, c.validations, c.me);
      for (const d of diffs) for (const k of Object.keys(DIFFERENCES)) if (d.startsWith(k)) seen.add(k);
      expect(unexpected(diffs)).toEqual([]);
    });
  }
  it("every listed difference still exists (a fixed one must be removed from DIFFERENCES)", () => {
    const every = new Set<string>();
    for (const c of cases.cases as unknown as Case[]) for (const d of compare(answerOf(c), c.tasks, c.validations, c.me)) for (const k of Object.keys(DIFFERENCES)) if (d.startsWith(k)) every.add(k);
    expect(Object.keys(DIFFERENCES).filter((k) => !every.has(k))).toEqual([]);
  });
  it("the saved live answers still equal what the copied live rules give", () => {
    for (const c of cases.cases as unknown as Case[]) expect(runLiveTasks({ tasks: c.tasks, me: c.me, nowIso: c.nowIso, validations: c.validations })).toEqual(c.expected);
  });
  it("the two rule sets agree where they should (no listed key hides a number that should match)", () => {
    for (const c of cases.cases as unknown as Case[]) {
      const diffs = compare(answerOf(c), c.tasks, c.validations, c.me);
      for (const d of diffs) expect(d).not.toMatch(/^(kpi\.|consultant\.blocked|view\.|order\.|import\.)/);
    }
  });
});

const liveDir = process.env.PARITY_LIVE_DIR;
describe.skipIf(!liveDir)("task list parity: the live dashboard's real file", () => {
  const book = () => JSON.parse(fs.readFileSync(path.join(liveDir as string, "data/tasks.json"), "utf8")).tasks as LiveTask[];
  for (const nowIso of ["2026-12-20T10:00:00+05:00", new Date().toISOString()]) {
    it(`as of ${nowIso.slice(0, 10)}`, () => {
      const tasks = book();
      const tally: Record<string, number> = {};
      for (const t of tasks) tally[t.assigned_to] = (tally[t.assigned_to] || 0) + 1;
      const me = Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0]; // the busiest assignee stands in for "the signed-in person"
      const live = { ...runLiveTasks({ tasks, me, nowIso, validations: [] }), nowIso } as Answer;
      const diffs = compare(live, tasks, [], me);
      const byKey: Record<string, number> = {};
      for (const d of diffs) byKey[d.split(":")[0]] = (byKey[d.split(":")[0]] || 0) + 1;
      console.log(`[tasks parity ${nowIso.slice(0, 10)}] tasks=${tasks.length} differences by kind:`, JSON.stringify(byKey), "unlisted:", unexpected(diffs).length);
      expect(unexpected(diffs)).toEqual([]);
    });
  }
});
