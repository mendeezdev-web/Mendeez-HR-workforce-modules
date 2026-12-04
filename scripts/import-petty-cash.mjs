// One-time import of the petty cash book from the old JSON file into Supabase.
//
// Usage (from mendeez-live/):
//   node scripts/import-petty-cash.mjs <path\to\petty_cash.json> [--dry-run]
//
// Where the data goes:
//   - each cash entry      -> app_petty_cash (id PC-<shop>-<entry id>), one row per entry
//   - the float settings   -> app_config key "petty_cash" (trigger, reminder hours, and each shop's float and last top-up)
// Reads SUPABASE_URL and SUPABASE_SERVICE_KEY from .env.local. Idempotent: rows are upserted by id, so running it again
// changes nothing new. It counts what it sends and what it reads back, and stops if they differ.
// Amounts are never printed; only counts.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const [path] = args.filter((a) => a !== "--dry-run");
if (!path) {
  console.error("Usage: node scripts/import-petty-cash.mjs <petty_cash.json> [--dry-run]");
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

const source = JSON.parse(readFileSync(resolve(path), "utf8").replace(/^﻿/, ""));
const stores = source.stores || {};

// 1. Cash entries
const entryRows = [];
for (const [code, block] of Object.entries(stores)) {
  for (const e of block.entries || []) {
    entryRows.push({
      id: `PC-${code}-${e.id}`,
      entry_date: String(e.date || "").slice(0, 10) || null,
      doc: { ...e, shop_code: code },
      updated_by: "import:petty-cash",
    });
  }
}

// 2. Float settings and the book's rules, without the entries
const floats = {};
for (const [code, block] of Object.entries(stores)) {
  const { entries, ...rest } = block;
  floats[code] = rest;
}
const configValue = {
  schema_version: source.schema_version ?? null,
  trigger_pct: source.trigger_pct ?? null,
  topup_reminder_hours: source.topup_reminder_hours ?? null,
  stores: floats,
};

console.log(`Shops: ${Object.keys(stores).length}`);
console.log(`Cash entries to import: ${entryRows.length}`);
console.log(`Float settings to import: ${Object.keys(floats).length} shops into app_config key "petty_cash"`);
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
const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };

async function upsert(table, onConflict, rows) {
  if (!rows.length) return;
  const res = await fetch(`${base}/rest/v1/${table}?on_conflict=${onConflict}`, {
    method: "POST",
    headers: { ...headers, Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(rows),
  });
  if (!res.ok) throw new Error(`${table} write failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
}

async function count(table, filter = "") {
  const res = await fetch(`${base}/rest/v1/${table}?select=id${filter}&limit=1`, {
    headers: { ...headers, Prefer: "count=exact" },
  });
  if (!res.ok) throw new Error(`${table} count failed (${res.status})`);
  const range = res.headers.get("content-range") || "";
  return Number(range.split("/")[1] || 0);
}

// Write
for (let i = 0; i < entryRows.length; i += 200) await upsert("app_petty_cash", "id", entryRows.slice(i, i + 200));
await upsert("app_config", "key", [{ key: "petty_cash", value: configValue, updated_by: "import:petty-cash", updated_at: new Date().toISOString() }]);

// Read back and compare
const entriesInDb = await count("app_petty_cash", "&id=like.PC-*");
const configRes = await fetch(`${base}/rest/v1/app_config?select=value&key=eq.petty_cash`, { headers });
const configRow = (await configRes.json())[0];
const shopsInDb = Object.keys(configRow?.value?.stores || {}).length;

console.log(`Read back: ${entriesInDb} cash entries, ${shopsInDb} shops in app_config`);
if (entriesInDb !== entryRows.length || shopsInDb !== Object.keys(floats).length) {
  console.error("MISMATCH: the counts read back do not match what was sent. Check the tables before going on.");
  process.exit(2);
}
console.log("Counts match.");
