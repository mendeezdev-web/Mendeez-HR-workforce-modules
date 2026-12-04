// One-time import of the self-audit config and records into Supabase.
//
// Usage (from mendeez-live/):
//   node scripts/import-self-audit.mjs <path\to\finance-dashboard\data> [--dry-run]
//
// Reads <data>/app/self_audit_config.json (into app_config) and every <data>/app/self_audit/*.json (into
// app_self_audit_docs). Needs 0005_self_audit.sql to have been run first. Reads SUPABASE_URL and SUPABASE_SERVICE_KEY
// from .env.local. Idempotent: rows are upserted by key.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const [dataArg] = args.filter((a) => a !== "--dry-run");
if (!dataArg) {
  console.error("Usage: node scripts/import-self-audit.mjs <path\\to\\finance-dashboard\\data> [--dry-run]");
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

const dataDir = resolve(dataArg);
const configPath = join(dataDir, "app", "self_audit_config.json");
const folder = join(dataDir, "app", "self_audit");
if (!existsSync(configPath) || !existsSync(folder)) {
  console.error(`Not found under ${dataDir}: app/self_audit_config.json and app/self_audit/`);
  process.exit(1);
}

const config = JSON.parse(readFileSync(configPath, "utf8").replace(/^﻿/, ""));
const rows = [];
for (const name of readdirSync(folder).filter((f) => f.endsWith(".json")).sort()) {
  const key = name.replace(/\.json$/, "");
  const m = key.match(/^(\d{11})(?:_(\d{4}-\d{2}))?$/);
  if (!m) {
    console.warn(`Skipped (name not recognised): ${name}`);
    continue;
  }
  const doc = JSON.parse(readFileSync(join(folder, name), "utf8").replace(/^﻿/, ""));
  rows.push({ key, shop: m[1], month: m[2] || null, doc, updated_at: new Date().toISOString() });
}

const roundBooks = rows.filter((r) => !r.month).length;
console.log(`Config: self_audit_config (${Object.keys(config).length} settings)`);
console.log(`Documents: ${rows.length} (${roundBooks} round books, ${rows.length - roundBooks} month files)`);
if (dryRun) {
  console.log("Dry run: nothing written.");
  process.exit(0);
}

const env = loadEnv(resolve(".env.local"));
const base = (env.SUPABASE_URL || "").replace(/\/$/, "");
const key = env.SUPABASE_SERVICE_KEY || "";
if (!base || !key) {
  console.error("SUPABASE_URL or SUPABASE_SERVICE_KEY is missing from .env.local");
  process.exit(1);
}

async function upsert(table, onConflict, body) {
  const res = await fetch(`${base}/rest/v1/${table}?on_conflict=${onConflict}`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${table} upsert failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
}

await upsert("app_config", "key", [{ key: "self_audit_config", value: config, updated_by: "import-self-audit", updated_at: new Date().toISOString() }]);
for (let i = 0; i < rows.length; i += 20) await upsert("app_self_audit_docs", "key", rows.slice(i, i + 20));
console.log(`Imported the config and ${rows.length} documents.`);
