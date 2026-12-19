// Moves live's task list into the new app's app_tasks table (cutover step 3, Tasks). DRY by default: it reads and reports.
//   node scripts/parity/copy-tasks.mjs --live "<live repo folder>"                              files only
//   node --env-file=.env.local scripts/parity/copy-tasks.mjs --live <folder> --read-target       also READS app_tasks
//   ... --write --target-url <SUPABASE_URL> --confirm-count <N> --read-target                    inserts the missing tasks
//   ... --reverse <out folder> --read-target                                                     writes a live-shaped tasks.json locally
// Insert-only: nothing already in the table is changed. Prints counts and fingerprints, never task text. Run the SQL
// scripts/sql/tasks-upgrade-2026-12-20.sql first; the new columns must exist.
import fs from "node:fs";
import path from "node:path";
import { liveTaskToRow, normaliseRow, planTaskImport, rowsToLiveFile, summariseTasks, tasksFingerprint, checkTaskWriteGuards } from "../../lib/parity/tasks-copy.mjs";

const argv = process.argv.slice(2);
const flag = (n) => argv.includes("--" + n);
const val = (n) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : undefined; };
const line = (s = "") => console.log(s);

const live = val("live");
if (!live) { console.error("Give --live <folder of the live dashboard>."); process.exit(1); }
const liveFile = JSON.parse(fs.readFileSync(path.join(live, "data", "tasks.json"), "utf8").replace(/^\uFEFF/, ""));
const liveRows = (liveFile.tasks || []).map(liveTaskToRow);

const base = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
const key = process.env.SUPABASE_SERVICE_KEY;
const hdr = () => ({ apikey: key, authorization: `Bearer ${key}` });
async function readTarget() {
  if (!base || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_KEY are needed for --read-target.");
  const res = await fetch(`${base}/rest/v1/app_tasks?select=*&order=id&limit=5000`, { headers: hdr() });
  if (!res.ok) throw new Error(`read of app_tasks failed (${res.status})`);
  return (await res.json()).map(normaliseRow);
}

function report(title, rows) {
  const s = summariseTasks(rows);
  line(`${title}: rows=${s.rows} highest_id=${s.highestId}`);
  line(`  by status: ${JSON.stringify(s.byStatus)}`);
  line(`  by department: ${JSON.stringify(s.byTeam)}`);
  line(`  with description=${s.withDescription} notes=${s.withNotes} answer=${s.withAnswer} sheet=${s.withSheet} due=${s.withDue}`);
  line(`  sha256 ${tasksFingerprint(rows)}`);
}

report("LIVE (data/tasks.json)", liveRows);
line(`  live next_id=${liveFile.next_id} equals highest+1: ${Number(liveFile.next_id) === summariseTasks(liveRows).highestId + 1 ? "YES" : "NO"}`);

let target = null;
if (flag("read-target")) {
  target = await readTarget();
  line();
  line(`TARGET host: ${new URL(base).host} (read only)`);
  report("app_tasks", target);
}
const plan = planTaskImport(liveRows, target || []);
line();
line(`PLAN${target ? "" : " (target not read: assuming an empty table)"}`);
line(`  insert ${plan.insert.length}, same (skipped) ${plan.same.length}, conflict ${plan.conflict.length}, refused ${plan.refused.length}`);
if (plan.conflict.length) line(`  conflict ids: ${plan.conflict.join(", ")}`);
for (const r of plan.refused) line(`  refused: task ${r.id}: ${r.why}`);

if (val("reverse")) {
  const out = val("reverse");
  if (!target) { console.error("--reverse needs --read-target."); process.exit(1); }
  if (/finance-dashboard/i.test(path.resolve(out))) { console.error("Refusing to write inside the live dashboard's folder."); process.exit(1); }
  fs.mkdirSync(out, { recursive: true });
  const file = rowsToLiveFile(target);
  fs.writeFileSync(path.join(out, "tasks.json"), JSON.stringify(file, null, 2));
  line();
  line(`REVERSE: wrote ${file.tasks.length} tasks to ${path.join(out, "tasks.json")} (next_id ${file.next_id})`);
  line(`  rebuilt sha256 ${tasksFingerprint(file.tasks.map(liveTaskToRow))}  (live's: ${tasksFingerprint(liveRows)})`);
}

if (flag("write")) {
  const g = checkTaskWriteGuards({ targetUrl: val("target-url"), envUrl: base, confirmCount: val("confirm-count"), toInsert: plan.insert.length, conflicts: target ? plan.conflict.length : null, refused: plan.refused.length });
  line();
  if (!g.ok) { line("NOT WRITTEN:"); for (const p of g.problems) line("  - " + p); process.exit(1); }
  const res = await fetch(`${base}/rest/v1/app_tasks`, { method: "POST", headers: { ...hdr(), "content-type": "application/json", prefer: "return=minimal" }, body: JSON.stringify(plan.insert) });
  if (!res.ok) { console.error(`write failed (${res.status}): nothing else was changed`); process.exit(1); }
  const after = await readTarget();
  const wanted = liveRows.filter((r) => !plan.refused.some((x) => x.id === r.id));
  const ok = tasksFingerprint(after.filter((r) => wanted.some((w) => w.id === r.id))) === tasksFingerprint(wanted);
  line(`WRITTEN: ${plan.insert.length} tasks. Read back and compared: ${ok ? "IDENTICAL" : "DIFFERENT (check before going on)"}`);
  process.exit(ok ? 0 : 1);
}
line();
line(flag("write") ? "" : "(dry run: nothing was written)");
