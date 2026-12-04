// One-time import of the shop cash book and the warehouse trip log from the old JSON files into Supabase.
//
// Usage (from mendeez-live/):
//   node scripts/import-cash-and-transport.mjs <path\to\shop_cash_records.json> <path\to\transport_entries.json> [--dry-run]
//
// Needs 0003_cash_and_transport.sql to have been run first. Reads SUPABASE_URL and SUPABASE_SERVICE_KEY from .env.local.
// Idempotent: rows are upserted by id, so running it twice changes nothing new.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const [cashPath, transportPath] = args.filter((a) => a !== "--dry-run");
if (!cashPath || !transportPath) {
  console.error("Usage: node scripts/import-cash-and-transport.mjs <shop_cash_records.json> <transport_entries.json> [--dry-run]");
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

const cash = readJson(cashPath);
const transport = readJson(transportPath);

const cashRows = [];
for (const [store, block] of Object.entries(cash.stores || {})) {
  for (const e of block.entries || []) {
    cashRows.push({
      id: String(e.id),
      store: String(e.store || store),
      type: String(e.type || ""),
      entry_date: String(e.date || ""),
      doc: e,
    });
  }
}

const tripRows = (Array.isArray(transport.entries) ? transport.entries : []).map((t) => ({ id: Number(t.id), doc: t }));

console.log(`Cash entries to import: ${cashRows.length} across ${Object.keys(cash.stores || {}).length} shops`);
console.log(`Trips to import: ${tripRows.length} (${tripRows.filter((t) => t.doc.deleted).length} already removed)`);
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

async function upsert(table, onConflict, rows) {
  // Send in batches so a large file does not exceed the request size limit.
  for (let i = 0; i < rows.length; i += 500) {
    const res = await fetch(`${base}/rest/v1/${table}?on_conflict=${onConflict}`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(rows.slice(i, i + 500)),
    });
    if (!res.ok) throw new Error(`${table} upsert failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  }
}

await upsert("app_shop_cash_entries", "id", cashRows);
await upsert("app_transport_trips", "id", tripRows);
console.log(`Imported ${cashRows.length} cash entries and ${tripRows.length} trips.`);
