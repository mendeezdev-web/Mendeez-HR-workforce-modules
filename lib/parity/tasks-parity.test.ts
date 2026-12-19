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
// The two stores differ in shape, so each live task is mapped the way an import would: department -> team,
// assigned_to -> owner, due_date -> due, created_at -> at, id -> text.
//
// DIFFERENCES lists what the two are KNOWN to do differently, each with its reason. A difference not listed here fails,
// and a listed one that no longer shows up in the invented cases fails too.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cleanNewTask, consultantKind, pktDay, sortTasks, splitTasks } from "@/lib/tasks-rules";
import type { Task } from "@/lib/types";
import cases from "@/lib/parity/fixtures/tasks-cases.json";
import { runLiveTasks } from "@/lib/parity/live-tasks-rules.mjs";

process.env.TZ = "Asia/Karachi"; // live compares dates in the browser's zone; compare as a Pakistani browser

type LiveTask = Record<string, any>;
type Answer = ReturnType<typeof runLiveTasks> & { nowIso: string };
type Validation = { name: string; body: Record<string, any> };

/** Known differences, by the start of the difference text. Each is live file:line vs new file:line, and why. */
export const DIFFERENCES: Record<string, string> = {
  "kpi.done": "live's 'Done (last 30d)' counts done tasks completed in 30 days (tasks/index.html:283); the new Tasks page lists every done task, with no date test (app/tasks/page.tsx:19) and stores no completion date",
  "kpi.mine": "live shows 'My open tasks' for the signed-in person (tasks/index.html:284); the new page has no per-person count or filter (app/tasks/page.tsx:18), and the owner is free text",
  "consultant.overdue": "live counts a blocked task that is also past due as overdue AND blocked (tasks/index.html:278,281); the new consultant list shows it once, as 'Blocked task' (lib/tasks-rules.ts consultantKind, from lib/live/consultant.ts:27-28)",
  "view.default": "live opens on the signed-in person's open tasks (tasks/index.html:259-261, :129); the new page opens on every person's open tasks (app/tasks/page.tsx:18)",
  "order.due": "live default sort is due date only, no due date last, ties in file order (tasks/index.html:313-318); the new list sorts priority first, then due (lib/tasks-rules.ts sortTasks, from lib/records/tasks.ts:23)",
  "order.priority": "live 'sort by priority' keeps file order inside a priority (tasks/index.html:319-320); the new list breaks ties by due date",
  "order.done": "live's done view is sorted by due date (tasks/index.html:313-318); the new done list is priority first, then due",
  "import.department": "live accepts treasury, consultant and all (api/tasks/save.js:16) and holds ceo in its file; the new app's team list has none of them (lib/constants.ts:5502) and refuses them (lib/tasks-rules.ts cleanNewTask)",
  "validate.owner": "live requires an assignee (api/tasks/save.js:35-37); the new form lets the owner be empty (lib/records/tasks.ts:36)",
  "validate.priority": "live rejects an unknown priority (api/tasks/save.js:41); the new app quietly turns it into medium (lib/tasks-rules.ts cleanNewTask)",
  "validate.department": "live accepts treasury, consultant, all, and capitals (lower-cased, api/tasks/save.js:42-43); the new app accepts only its own eight teams, exactly as typed",
  "validate.title-length": "live keeps the full title (api/tasks/save.js:95); the new app cuts it at 180 characters (lib/tasks-rules.ts cleanNewTask)",
  "validate.due": "live stores whatever due_date text it is given (api/tasks/save.js:100); the new app keeps only YYYY-MM-DD and blanks the rest",
};

function toNew(t: LiveTask): Task {
  return { id: String(t.id), title: t.title, team: t.department, owner: t.assigned_to || "", due: t.due_date || "", priority: t.priority, status: t.status, at: new Date(t.created_at).toISOString() } as Task;
}

const ids = (l: Task[]) => l.map((t) => t.id);
const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** What differs between live's answer and the new rules, by name. */
export function compare(live: Answer, liveTasks: LiveTask[], validations: Validation[] = []): string[] {
  const out: string[] = [];
  const today = pktDay(Date.parse(live.nowIso));
  const all = sortTasks(liveTasks.map(toNew));
  const { open, done } = splitTasks(all);
  const k = live.kpis;
  const count = (s: string) => all.filter((t) => t.status === s).length;
  const num = (name: string, a: number, b: number | string) => { if (a !== b) out.push(`${name}: live ${a}, new ${b}`); };
  // the numbers: the new page shows open/done lists, not KPI tiles; counts are taken from those lists
  num("kpi.todo", k.todo, count("todo"));
  num("kpi.doing", k.doing, count("doing"));
  num("kpi.blocked", k.blocked, count("blocked"));
  num("kpi.open", live.views.openAll.length, open.length);
  num("kpi.done", k.done, done.length);
  if (k.mine !== undefined) out.push(`kpi.mine: live ${k.mine}, new not shown`);
  const overdueNew = open.filter((t) => t.due && t.due < today).map((t) => t.id);
  if (!sameSet(k.overdueIds, overdueNew)) out.push(`kpi.overdue: live ${k.overdueIds.length}, new ${overdueNew.length}`);
  num("consultant.overdue", k.overdue, all.filter((t) => consultantKind(t, today) === "Overdue task").length);
  num("consultant.blocked", k.blocked, all.filter((t) => consultantKind(t, today) === "Blocked task").length);
  // lists and order
  if (!sameSet(live.views.default, ids(open))) out.push(`view.default: live shows ${live.views.default.length} tasks, new ${open.length}`);
  if (!sameSet(live.views.openAll, ids(open))) out.push("view.open: different tasks");
  else if (live.views.openAll.join() !== ids(open).join()) out.push("order.due: open list order differs");
  const byPrio = sortTasks(liveTasks.filter((t) => t.status !== "done").map(toNew));
  if (live.views.openByPriority.join() !== ids(byPrio).join()) out.push("order.priority: open list order differs");
  if (live.views.doneAll.join() !== ids(done).join()) out.push("order.done: done list order differs");
  // an import of live's file: tasks the new app would refuse
  for (const t of liveTasks) if (!cleanNewTask({ title: t.title || "x", team: t.department, owner: "", due: "", priority: t.priority })) out.push(`import.department: task ${t.id} (${t.department}) refused`);
  // creating a task
  for (const v of validations) {
    const lv = live.validations.find((x: { name: string }) => x.name === v.name) as { error?: string; stored?: Record<string, string | null> };
    const b = v.body;
    const nv = cleanNewTask({ title: b.title ?? "", team: b.department ?? "general", owner: b.assigned_to ?? "", due: b.due_date ?? "", priority: b.priority ?? "" });
    const liveOk = !lv.error;
    let key = "";
    if (liveOk !== Boolean(nv)) key = liveOk ? (!b.assigned_to ? "validate.owner" : "validate.department") : (lv.error!.startsWith("assigned_to") ? "validate.owner" : lv.error!.startsWith("priority") ? "validate.priority" : lv.error!.startsWith("department") ? "validate.department" : "validate.other");
    if (key) { out.push(`${key}: ${v.name}: live ${liveOk ? "accepts" : "refuses"}, new ${nv ? "accepts" : "refuses"}`); continue; }
    if (liveOk && nv) {
      if (String(lv.stored!.title).length !== nv.title.length) out.push(`validate.title-length: ${v.name}: live ${String(lv.stored!.title).length}, new ${nv.title.length}`);
      if ((lv.stored!.due_date || "") !== nv.due) out.push(`validate.due: ${v.name}: live "${lv.stored!.due_date}", new "${nv.due}"`);
    } else if (!liveOk && nv && lv.error!.startsWith("priority")) out.push(`validate.priority: ${v.name}: live refuses, new accepts`);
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
      const diffs = compare(answerOf(c), c.tasks, c.validations);
      for (const d of diffs) for (const k of Object.keys(DIFFERENCES)) if (d.startsWith(k)) seen.add(k);
      expect(unexpected(diffs)).toEqual([]);
    });
  }
  it("every listed difference still exists (a fixed one must be removed from DIFFERENCES)", () => {
    const every = new Set<string>();
    for (const c of cases.cases as unknown as Case[]) for (const d of compare(answerOf(c), c.tasks, c.validations)) for (const k of Object.keys(DIFFERENCES)) if (d.startsWith(k)) every.add(k);
    expect(Object.keys(DIFFERENCES).filter((k) => !every.has(k))).toEqual([]);
  });
  it("the saved live answers still equal what the copied live rules give", () => {
    for (const c of cases.cases as unknown as Case[]) expect(runLiveTasks({ tasks: c.tasks, me: c.me, nowIso: c.nowIso, validations: c.validations })).toEqual(c.expected);
  });
  it("the two rule sets agree where they should (no listed key hides a number that should match)", () => {
    for (const c of cases.cases as unknown as Case[]) {
      const diffs = compare(answerOf(c), c.tasks, c.validations);
      for (const d of diffs) expect(d).not.toMatch(/^(kpi\.(todo|doing|blocked|open|overdue)|consultant\.blocked|view\.open)/);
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
      const diffs = compare(live, tasks);
      const byKey: Record<string, number> = {};
      for (const d of diffs) byKey[d.split(":")[0]] = (byKey[d.split(":")[0]] || 0) + 1;
      console.log(`[tasks parity ${nowIso.slice(0, 10)}] tasks=${tasks.length} differences by kind:`, JSON.stringify(byKey), "unlisted:", unexpected(diffs).length);
      expect(unexpected(diffs)).toEqual([]);
    });
  }
});
