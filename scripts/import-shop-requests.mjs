// One-time import of the shop request book from the old JSON files into Supabase.
//
// Usage (from mendeez-live/):
//   node scripts/import-shop-requests.mjs <path\to\shop_requests.json> <path\to\requests_config.json> [--dry-run | --check]
//
// --dry-run prints what would be written. --check also reads Supabase (read only) and lists the ids that are in the
// file but not in app_shop_requests, and the rows whose status differs. Neither writes anything.
//
// Needs 0002_shop_requests.sql to have been run first. Reads SUPABASE_URL and SUPABASE_SERVICE_KEY from .env.local.
// Idempotent: rows are upserted by id, and the config row is upserted by key, so running it twice changes nothing new.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const check = args.includes("--check");
const dryRun = check || args.includes("--dry-run");
const [requestsPath, configPath] = args.filter((a) => a !== "--dry-run" && a !== "--check");
if (!requestsPath || !configPath) {
  console.error("Usage: node scripts/import-shop-requests.mjs <shop_requests.json> <requests_config.json> [--dry-run | --check]");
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

function readJson(path) {
  return JSON.parse(readFileSync(resolve(path), "utf8").replace(/^﻿/, ""));
}

const env = loadEnv(resolve(".env.local"));
const base = (env.SUPABASE_URL || "").replace(/\/$/, "");
const key = env.SUPABASE_SERVICE_KEY || "";
if (!base || !key) {
  console.error("SUPABASE_URL or SUPABASE_SERVICE_KEY is missing from .env.local");
  process.exit(1);
}

const doc = readJson(requestsPath);
const config = readJson(configPath);
const requests = Array.isArray(doc.requests) ? doc.requests : [];

const rows = requests.map((r) => ({
  id: String(r.id),
  store_code: String(r.store_code || ""),
  status: String(r.status || "new"),
  doc: r,
  updated_at: new Date().toISOString(),
}));

const configRow = { key: "requests_config", value: config, updated_by: "import-shop-requests", updated_at: new Date().toISOString() };

console.log(`Requests to import: ${rows.length} (ids: ${rows.map((r) => r.id).join(", ") || "none"})`);
console.log("Config row: requests_config");
if (check) {
  const head = { apikey: key, Authorization: `Bearer ${key}` };
  const res = await fetch(`${base}/rest/v1/app_shop_requests?select=id,status&limit=5000`, { headers: head });
  if (!res.ok) throw new Error(`app_shop_requests read failed (${res.status})`);
  const stored = new Map((await res.json()).map((r) => [r.id, r.status]));
  const missing = rows.filter((r) => !stored.has(r.id)).map((r) => r.id);
  const differ = rows.filter((r) => stored.has(r.id) && stored.get(r.id) !== r.status).map((r) => `${r.id} (file ${r.status}, app ${stored.get(r.id)})`);
  const cfg = await fetch(`${base}/rest/v1/app_config?select=key&key=eq.requests_config`, { headers: head });
  const hasConfig = cfg.ok && (await cfg.json()).length > 0;
  console.log(`In Supabase: ${stored.size} requests. In the file: ${rows.length}. Missing from Supabase: ${missing.length ? missing.join(", ") : "none"}.`);
  console.log(`Status differs (the app may have moved them on since; not overwritten unless imported): ${differ.length ? differ.join("; ") : "none"}.`);
  console.log(`requests_config row in app_config: ${hasConfig ? "present" : "MISSING"}.`);
}
if (dryRun) {
  console.log(`${check ? "Check" : "Dry run"}: nothing written.`);
  process.exit(0);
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

if (rows.length) await upsert("app_shop_requests", "id", rows);
await upsert("app_config", "key", [configRow]);
console.log(`Imported ${rows.length} requests and the requests_config row.`);
