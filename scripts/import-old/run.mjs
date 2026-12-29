// Brings old records of the old dashboard into the new one, one type at a time. A DRY RUN unless --write is given.
//
// Run from the mendeez-live folder:
//   node scripts/import-old/run.mjs all --out "../checks"         compares every type, writes nothing to the database
//   node scripts/import-old/run.mjs defects --out "../checks"     one type
//   node scripts/import-old/run.mjs defects --out "../checks" --write     adds what is missing
// Types, in the order to run them: defects, walks, counts, questions, costs, tasks, approvals, commission, targets.
// --out <folder>   saves the "numbers match" page there; after --write it is made from what is then in the database
// --old <folder>   reads the old files from a folder instead of from git (../finance-dashboard, origin/main)
// --po A,B         approvals only: the purchase orders to carry over
//
// Only what is missing is added. A record that is already in the new app is never changed: a difference is listed for a
// person to judge. The insert also skips a number that appeared in the meantime, so a second run adds nothing.
// Photos are not copied: each walk keeps the old link, and a later step copies the files.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { flag, settings } from "../cash/read.mjs";
import { plan } from "./compare.mjs";
import { TYPES } from "./records.mjs";
import { asPage, asText, report } from "./report.mjs";

const name = process.argv[2] || "";
const write = process.argv.includes("--write");
const out = flag("out");
const oldFolder = flag("old");
const pos = flag("po").split(",").map((s) => s.trim()).filter(Boolean);
const stop = (why) => {
  console.error(why);
  process.exit(1);
};
if (name !== "all" && !Object.hasOwn(TYPES, name)) stop(`Give a type: all, ${Object.keys(TYPES).join(", ")}.`);
if (write && name === "all") stop("--write takes one type at a time, so each result can be looked at before the next.");
if (write && !TYPES[name].store) stop(`"${name}" is only checked, never written.`);
if (write && TYPES[name].mustName && !pos.length) stop("Name the purchase orders to carry over: --po POD-000001,POD-000002");

const git = (...args) => execFileSync("git", ["-C", "../finance-dashboard", ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

/** The old files a type needs, by path. A path ending in "/" means every JSON file in that folder. */
function readOld(paths) {
  const files = paths.flatMap((p) => (!p.endsWith("/") ? [p] : oldFolder ? readdirSync(join(oldFolder, p)).filter((f) => f.endsWith(".json")).map((f) => p + f) : git("ls-tree", "--name-only", "origin/main", p).split("\n").filter((f) => f.endsWith(".json"))));
  return Object.fromEntries(files.map((p) => [p, JSON.parse((oldFolder ? readFileSync(join(oldFolder, p), "utf8") : git("show", `origin/main:${p}`)).replace(/^\uFEFF/, ""))]));
}

async function call(s, path, init = {}) {
  const res = await fetch(`${s.base}/rest/v1/${path}`, { ...init, headers: { ...s.headers, ...init.headers } });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path.split("?")[0]} answered ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : [];
}

/** Every row of the tables a type compares with, page by page. */
async function readNew(s, reads) {
  const got = {};
  for (const [as, r] of Object.entries(reads)) {
    got[as] = [];
    for (;;) {
      const query = `${r.table}?select=${r.select}${r.where ? `&${r.where}` : ""}&order=${r.key}.asc&limit=${r.page || 1000}&offset=${got[as].length}`;
      const page = await call(s, query).catch((e) => {
        throw new Error(`${e.message}${r.missing ? ` ${r.missing}` : ""}`);
      });
      if (!page.length) break;
      got[as].push(...page);
    }
  }
  return got;
}

const json = { "Content-Type": "application/json" };

/** Stores the steps of one type and says how many records went in. */
async function save(s, steps) {
  let failed = false;
  for (const step of steps) {
    if (step.kind === "patch") {
      const match = Object.entries(step.match).map(([k, v]) => `${k}=eq.${encodeURIComponent(v)}`).join("&");
      const rows = await call(s, `${step.table}?${match}&select=${Object.keys(step.match)[0]}`, { method: "PATCH", headers: { ...json, Prefer: "return=representation" }, body: JSON.stringify({ ...step.body, updated_at: new Date().toISOString() }) }).catch((e) => console.log(`REFUSED  ${e.message}`));
      if (rows?.length) console.log(`added to ${step.what}`);
      else {
        failed = true;
        console.log(`NOT saved: ${step.what} was changed while this ran. Run it again.`);
      }
      continue;
    }
    let stored = 0;
    for (let i = 0; i < step.rows.length; i += step.batch) {
      const rows = await call(s, `${step.table}?on_conflict=${step.key}&select=${step.key}`, { method: "POST", headers: { ...json, Prefer: "resolution=ignore-duplicates,return=representation" }, body: JSON.stringify(step.rows.slice(i, i + step.batch)) }).catch((e) => console.log(`REFUSED  ${e.message}`));
      stored += rows?.length || 0;
    }
    console.log(`${step.table}: ${stored} of ${step.rows.length} added.`);
    if (stored < step.rows.length) failed = true;
  }
  return !failed;
}

const pkt = new Date(Date.now() + 5 * 3_600_000).toISOString();
const today = pkt.slice(0, 10);
const s = settings();
const oldDate = oldFolder ? `the files in ${oldFolder}` : `${git("log", "-1", "--format=%cI", "origin/main").trim()} (run "git -C ../finance-dashboard fetch" for newer data)`;

/** Reads both sides of a type and compares them. */
async function compare(type) {
  const files = readOld(type.files);
  const now = await readNew(s, type.reads);
  const result = plan(type.old(files, now, today), type.now(now), type.renamed);
  return { files, now, result, page: report(type, result, { today, oldDate, notes: type.notes?.(result, now, files, today) }) };
}

let good = true;
for (const key of name === "all" ? Object.keys(TYPES) : [name]) {
  const type = TYPES[key];
  let c = await compare(type);
  if (write) {
    const add = type.mustName ? c.result.add.filter((r) => pos.includes(r.id)) : c.result.add;
    for (const po of type.mustName ? pos : []) if (!add.some((r) => r.id === po)) console.log(`skipped ${po}: not waiting in the old app, or already in the new one`);
    if (add.length) good = await save(s, type.store(add, c.now, pkt.slice(0, 19).replace("T", " "), c.files));
    else console.log("Nothing to add.");
    c = await compare(type);
  }
  console.log(asText(c.page));
  if (!write) console.log(type.store ? `Dry run: ${c.result.add.length} would be added. Nothing was written.\n` : "Check only. Nothing was written.\n");
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, `numbers-match-${key}.html`), asPage(c.page));
    console.log(`Page saved: ${join(out, `numbers-match-${key}.html`)}\n`);
  }
}
if (!good) process.exitCode = 1;
