// Projection import (docs/BUILD_PLAN.md, Phase 2): the frozen recommendations and the what-if scenarios move from the old
// data files into app_config, so the live projection keeps its history. Counts and months are printed, never amounts.
//
// Usage (from mendeez-live/), with <data> = the old finance-dashboard/data folder:
//   node scripts/import-projection-log.mjs <data> --check    read only: what would be written, and what exists already
//   node scripts/import-projection-log.mjs <data> --write    writes the keys that DO NOT exist yet. Refuses to overwrite.
//
// projection_log.json       -> app_config 'projection_log'   (the frozen snapshots: never recomputed, so they must come across)
// projection_scenarios.json -> app_config 'projection_scenarios'
// The computed 'projection' document is not imported: the nightly run rebuilds it from the live feeds.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const mode = args.includes("--write") ? "write" : "check";
const [dataDir] = args.filter((a) => !a.startsWith("--"));
if (!dataDir) {
  console.error("Usage: node scripts/import-projection-log.mjs <finance-dashboard/data> [--check | --write]");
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

const read = (rel) => JSON.parse(readFileSync(resolve(join(dataDir, rel)), "utf8").replace(/^﻿/, ""));
const log = read("projection_log.json");
const scenarios = read("projection_scenarios.json");
const snapshots = log.snapshots || {};

console.log(`Mode: ${mode}`);
console.log(`projection_log: ${Object.keys(snapshots).length} frozen months: ${Object.keys(snapshots).sort().join(", ") || "none"}`);
console.log(`projection_scenarios: ${(scenarios.active || []).length} active`);

const env = loadEnv(resolve(".env.local"));
const base = (env.SUPABASE_URL || "").replace(/\/$/, "");
const key = env.SUPABASE_SERVICE_KEY || "";
if (!base || !key) {
  console.error("SUPABASE_URL or SUPABASE_SERVICE_KEY is missing from .env.local");
  process.exit(1);
}
const auth = { apikey: key, Authorization: `Bearer ${key}` };

async function existing(configKey) {
  const res = await fetch(`${base}/rest/v1/app_config?select=key&key=eq.${encodeURIComponent(configKey)}`, { headers: auth });
  if (!res.ok) throw new Error(`app_config read failed (${res.status})`);
  return (await res.json()).length > 0;
}

const plan = [
  ["projection_log", log],
  ["projection_scenarios", scenarios],
];
const present = {};
for (const [configKey] of plan) present[configKey] = await existing(configKey);
for (const [configKey] of plan) console.log(`app_config ${configKey}: ${present[configKey] ? "already exists (not written)" : "missing"}`);

if (mode === "check") {
  console.log("Check only. Nothing written. Run with --write to insert the missing keys.");
  process.exit(0);
}

for (const [configKey, value] of plan) {
  if (present[configKey]) continue;
  const res = await fetch(`${base}/rest/v1/app_config?on_conflict=key`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify([{ key: configKey, value, updated_by: "import:projection", updated_at: new Date().toISOString() }]),
  });
  if (!res.ok) {
    console.error(`write ${configKey} failed (${res.status})`);
    process.exit(1);
  }
  console.log(`written: ${configKey}`);
}
for (const [configKey, value] of plan) {
  const back = await fetch(`${base}/rest/v1/app_config?select=value&key=eq.${encodeURIComponent(configKey)}`, { headers: auth });
  const [row] = await back.json();
  const n = configKey === "projection_log" ? Object.keys(row?.value?.snapshots || {}).length : (row?.value?.active || []).length;
  console.log(`read back ${configKey}: ${n} ${configKey === "projection_log" ? "frozen months" : "active scenarios"} (source had ${configKey === "projection_log" ? Object.keys(value.snapshots || {}).length : (value.active || []).length})`);
}
