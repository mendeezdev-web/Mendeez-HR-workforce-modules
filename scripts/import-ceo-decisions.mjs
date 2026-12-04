// CEO decision history import (docs/BUILD_PLAN.md, Phase 3 Wave 3): the old data/app/ceo_decisions.json moves into
// app_config key 'ceo_decisions', as it is. Nothing is rewritten: superseded and withdrawn records keep their marks.
// Counts and statuses are printed, never amounts.
//
// Usage (from mendeez-live/), with <data> = the old finance-dashboard/data folder:
//   node scripts/import-ceo-decisions.mjs <data> --check    read only: what would be written, and what exists already
//   node scripts/import-ceo-decisions.mjs <data> --write    writes only if app_config 'ceo_decisions' does NOT exist yet.
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const mode = args.includes("--write") ? "write" : "check";
const [dataDir] = args.filter((a) => !a.startsWith("--"));
if (!dataDir) {
  console.error("Usage: node scripts/import-ceo-decisions.mjs <finance-dashboard/data> [--check | --write]");
  process.exit(1);
}

function loadEnv(file) {
  const env = {};
  for (const line of readFileSync(file, "utf8").replace(/^﻿/, "").split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/\r$/, "").replace(/^["']|["']$/g, "");
  }
  return env;
}

const file = resolve(join(dataDir, "app/ceo_decisions.json"));
if (!existsSync(file)) {
  console.error(`not found: ${file}`);
  process.exit(1);
}
const doc = JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, ""));
const list = Array.isArray(doc.decisions) ? doc.decisions : [];
const byKind = {};
for (const d of list) {
  const k = `${d.kind}:${d.status}${d.withdrawn_at ? "(withdrawn)" : ""}${d.superseded_at ? "(superseded)" : ""}`;
  byKind[k] = (byKind[k] || 0) + 1;
}

console.log(`Mode: ${mode}`);
console.log(`ceo_decisions: ${list.length} records`);
console.log(`by kind: ${JSON.stringify(byKind)}`);

const env = loadEnv(resolve(".env.local"));
const base = (env.SUPABASE_URL || "").replace(/\/$/, "");
const key = env.SUPABASE_SERVICE_KEY || "";
if (!base || !key) {
  console.error("SUPABASE_URL or SUPABASE_SERVICE_KEY is missing from .env.local");
  process.exit(1);
}
const auth = { apikey: key, Authorization: `Bearer ${key}` };

const res = await fetch(`${base}/rest/v1/app_config?select=key&key=eq.ceo_decisions`, { headers: auth });
if (!res.ok) throw new Error(`app_config read failed (${res.status})`);
const exists = (await res.json()).length > 0;
console.log(`app_config ceo_decisions: ${exists ? "already exists (not written)" : "missing"}`);

if (mode === "check") {
  console.log("Check only. Nothing written. Run with --write to insert.");
  process.exit(0);
}
if (exists) {
  console.log("Nothing written: the key already has a document. Merge by hand if it is meant to be replaced.");
  process.exit(0);
}

const w = await fetch(`${base}/rest/v1/app_config?on_conflict=key`, {
  method: "POST",
  headers: { ...auth, "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" },
  body: JSON.stringify([{ key: "ceo_decisions", value: doc, updated_by: "import:ceo-decisions", updated_at: new Date().toISOString() }]),
});
if (!w.ok) {
  console.error(`write failed (${w.status})`);
  process.exit(1);
}
const back = await fetch(`${base}/rest/v1/app_config?select=value&key=eq.ceo_decisions`, { headers: auth });
const [row] = await back.json();
console.log(`written. read back: ${(row?.value?.decisions || []).length} records (source had ${list.length})`);
