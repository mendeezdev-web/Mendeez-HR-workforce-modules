// Wave 1 of the data import (docs/BUILD_PLAN.md, Phase 3): the configs and targets documents, one app_config row each.
//
// Usage (from mendeez-live/), with <data> = the old finance-dashboard/data folder:
//   node scripts/import-config.mjs <data> --check     read only: compare each file with the row in app_config
//   node scripts/import-config.mjs <data> --write     insert the rows that are missing; never overwrites an existing row
//   node scripts/import-config.mjs <data> --replace   also overwrite rows that exist and differ (after reviewing --check)
//
// Reads SUPABASE_URL and SUPABASE_SERVICE_KEY from .env.local. Values are never printed, only keys and counts.
// After a write, each row is read back and compared with its file. A mismatch exits with status 1.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const mode = args.includes("--replace") ? "replace" : args.includes("--write") ? "write" : "check";
const [dataDir] = args.filter((a) => !a.startsWith("--"));
if (!dataDir) {
  console.error("Usage: node scripts/import-config.mjs <finance-dashboard/data> [--check | --write | --replace]");
  process.exit(1);
}

// key -> file, relative to <data>. Every key must also be listed in lib/live/app-config-keys.ts.
const WAVE1 = [
  { key: "ecom_targets", file: "app/ecom_targets.json" },
  { key: "segment_targets", file: "app/segment_targets.json" },
  { key: "bestsellers_target", file: "app/bestsellers_target.json" },
  { key: "target_allocations", file: "app/target_allocations.json" },
  { key: "targets_committed", file: "targets_committed.json" },
  { key: "ads_policy", file: "app/ads_policy.json" },
  { key: "buy_policy", file: "app/buy_policy.json" },
  { key: "audit_desk_config", file: "app/audit_desk_config.json" },
  { key: "finance_pl_audited", file: "finance_pl_bs.json" },
  { key: "finance_controls", file: "app/finance_controls.json" },
];

function loadEnv(file) {
  const env = {};
  for (const line of readFileSync(file, "utf8").replace(/^﻿/, "").split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/\r$/, "").replace(/^["']|["']$/g, "");
  }
  return env;
}

// Key order does not matter for JSON in jsonb, so compare with sorted keys.
function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

// Records in the document: the items in its top-level arrays when it has any, otherwise its top-level keys.
function rowCount(v) {
  if (Array.isArray(v)) return v.length;
  if (v && typeof v === "object") {
    const items = Object.values(v).filter(Array.isArray).reduce((n, a) => n + a.length, 0);
    return items > 0 ? items : Object.keys(v).length;
  }
  return 1;
}

const docs = WAVE1.map((item) => {
  const path = resolve(join(dataDir, item.file));
  if (!existsSync(path)) return { ...item, error: "file not found" };
  try {
    const value = JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
    return { ...item, value, count: rowCount(value) };
  } catch (e) {
    return { ...item, error: `not valid JSON (${e.message})` };
  }
});

const bad = docs.filter((d) => d.error);
for (const d of bad) console.error(`${d.key}: ${d.error}`);
if (bad.length) process.exit(1);

const env = loadEnv(resolve(".env.local"));
const base = (env.SUPABASE_URL || "").replace(/\/$/, "");
const key = env.SUPABASE_SERVICE_KEY || "";
if (!base || !key) {
  console.error("SUPABASE_URL or SUPABASE_SERVICE_KEY is missing from .env.local");
  process.exit(1);
}
const auth = { apikey: key, Authorization: `Bearer ${key}` };

const keyList = docs.map((d) => encodeURIComponent(d.key)).join(",");
const res = await fetch(`${base}/rest/v1/app_config?select=key,value,updated_by,updated_at&key=in.(${keyList})`, { headers: auth });
if (!res.ok) throw new Error(`app_config read failed (${res.status})`);
const stored = new Map((await res.json()).map((r) => [r.key, r]));

const plan = docs.map((d) => {
  const row = stored.get(d.key);
  if (!row) return { ...d, action: "insert" };
  if (canon(row.value) === canon(d.value)) return { ...d, action: "same" };
  return { ...d, action: mode === "replace" ? "replace" : "differs", storedCount: rowCount(row.value), storedBy: row.updated_by || "", storedAt: row.updated_at || "" };
});

console.log(`Mode: ${mode}. Wave 1, ${docs.length} documents.`);
for (const p of plan) {
  const extra = p.action === "differs" ? `  app_config has ${p.storedCount} rows (last by ${p.storedBy || "?"} at ${String(p.storedAt).slice(0, 16)})` : "";
  console.log(`  ${p.key.padEnd(20)} file ${String(p.count).padStart(4)}  ${p.action}${extra}`);
}

if (mode === "check") {
  console.log("Check only: nothing written.");
  process.exit(0);
}

const toWrite = plan.filter((p) => p.action === "insert" || p.action === "replace");
const kept = plan.filter((p) => p.action === "differs");
if (kept.length) console.log(`Kept as they are, because app_config differs and --replace was not given: ${kept.map((p) => p.key).join(", ")}`);
if (toWrite.length) {
  const body = toWrite.map((p) => ({ key: p.key, value: p.value, updated_by: "import-wave1", updated_at: new Date().toISOString() }));
  const up = await fetch(`${base}/rest/v1/app_config?on_conflict=key`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(body),
  });
  if (!up.ok) throw new Error(`app_config write failed (${up.status}): ${(await up.text()).slice(0, 300)}`);
}

// Read back what was written and compare with the file.
const check = await fetch(`${base}/rest/v1/app_config?select=key,value&key=in.(${toWrite.map((p) => encodeURIComponent(p.key)).join(",") || "none"})`, { headers: auth });
const after = new Map((await check.json()).map((r) => [r.key, r.value]));
let failed = 0;
for (const p of toWrite) {
  const ok = after.has(p.key) && canon(after.get(p.key)) === canon(p.value);
  if (!ok) failed++;
  console.log(`  ${p.key.padEnd(20)} read back: ${ok ? "matches the file" : "DOES NOT MATCH"} (${rowCount(after.get(p.key) ?? null)} rows)`);
}
console.log(`Written ${toWrite.length}, kept ${kept.length}, unchanged ${plan.filter((p) => p.action === "same").length}, read-back failures ${failed}.`);
if (failed) process.exit(1);
