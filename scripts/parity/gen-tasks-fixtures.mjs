// Writes lib/parity/fixtures/tasks-cases.json: invented tasks, with what the LIVE dashboard's task rules answer for them.
// The rules are the copy in lib/parity/live-tasks-rules.mjs (live keeps them in browser code, so they cannot be imported).
// Run again only if live's rules change on purpose and the copy was updated:
//   node scripts/parity/gen-tasks-fixtures.mjs
// The data is made up (no real people, titles or dates from live), so the file is safe to keep in the repository.
process.env.TZ = "Asia/Karachi"; // live compares dates in the browser's zone; the tests run as a Pakistani browser
import fs from "node:fs";
import { runLiveTasks } from "../../lib/parity/live-tasks-rules.mjs";

let seed = 20261220;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const nowIso = "2026-12-18T10:00:00+05:00";
const today = "2026-12-18";
const day = (off) => new Date(Date.parse(today + "T00:00:00Z") + off * 864e5).toISOString().slice(0, 10);
const me = "user0@example.test";
const depts = ["general", "finance", "planning", "ecom", "retail", "marketing", "warehouse", "hr", "treasury", "consultant", "ceo"];

function makeTasks(n, firstId) {
  const tasks = [];
  for (let i = 0; i < n; i++) {
    const status = pick(["todo", "todo", "doing", "blocked", "done", "done"]);
    const created = day(-Math.floor(rnd() * 90));
    const t = {
      id: firstId + i, title: "Test task " + (firstId + i), description: "", assigned_to: "user" + (i % 4) + "@example.test", assigned_by: "boss@example.test",
      department: pick(depts), due_date: pick([null, "", day(-10), day(-3), day(-1), day(0), day(0), day(1), day(5), day(12)]),
      priority: pick(["high", "medium", "low"]), status, notes: "", created_at: created + "T09:00:00.000Z", updated_at: created + "T12:00:00.000Z", completed_at: null,
    };
    if (status === "done") t.completed_at = day(-Math.floor(rnd() * 60)) + "T15:00:00.000Z";
    tasks.push(t);
  }
  return tasks;
}

const validations = [
  { name: "plain", body: { title: "Do it", assigned_to: "a@example.test", department: "finance", priority: "high" } },
  { name: "blank title", body: { title: "   ", assigned_to: "a@example.test" } },
  { name: "owner missing", body: { title: "Do it", department: "finance" } },
  { name: "priority unknown", body: { title: "Do it", assigned_to: "a@example.test", priority: "urgent" } },
  { name: "department treasury", body: { title: "Do it", assigned_to: "a@example.test", department: "treasury" } },
  { name: "department consultant", body: { title: "Do it", assigned_to: "a@example.test", department: "consultant" } },
  { name: "department all", body: { title: "Do it", assigned_to: "a@example.test", department: "all" } },
  { name: "department ceo", body: { title: "Do it", assigned_to: "a@example.test", department: "ceo" } },
  { name: "department missing", body: { title: "Do it", assigned_to: "a@example.test" } },
  { name: "department capitals", body: { title: "Do it", assigned_to: "a@example.test", department: "Finance" } },
  { name: "title 300 characters", body: { title: "x".repeat(300), assigned_to: "a@example.test" } },
  { name: "bad due date text", body: { title: "Do it", assigned_to: "a@example.test", due_date: "tomorrow" } },
];

const cases = [
  { name: "mixed book of 60 invented tasks", tasks: makeTasks(60, 1) },
  { name: "small book of 8 invented tasks", tasks: makeTasks(8, 101) },
  { name: "empty book", tasks: [] },
].map((c) => ({ ...c, me, nowIso, validations, expected: runLiveTasks({ tasks: c.tasks, me, nowIso, validations }) }));

fs.writeFileSync(new URL("../../lib/parity/fixtures/tasks-cases.json", import.meta.url), JSON.stringify({ about: "Invented tasks and the live dashboard's task rules' answers (copy in lib/parity/live-tasks-rules.mjs). Regenerate with scripts/parity/gen-tasks-fixtures.mjs.", cases }, null, 1));
console.log("cases:", cases.length, "kpis (first):", JSON.stringify({ ...cases[0].expected.kpis, overdueIds: cases[0].expected.kpis.overdueIds.length }));
