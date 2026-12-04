// One-time import of the saved retail roster placements (roster_overrides.json) into Supabase.
//
// Usage (from mendeez-live/):
//   node scripts/import-roster.mjs <path\to\roster_overrides.json> [--dry-run]
//
// Needs 0004_roster.sql to have been run first. Reads SUPABASE_URL and SUPABASE_SERVICE_KEY from .env.local.
// Idempotent: each month is upserted by its key.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const [path] = args.filter((a) => a !== "--dry-run");
if (!path) {
  console.error("Usage: node scripts/import-roster.mjs <roster_overrides.json> [--dry-run]");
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

const doc = JSON.parse(readFileSync(resolve(path), "utf8").replace(/^﻿/, ""));
const months = doc.months && typeof doc.months === "object" ? doc.months : {};
const rows = Object.entries(months)
  .filter(([month]) => /^\d{4}-\d{2}$/.test(month))
  .map(([month, value]) => ({ month, doc: { at: String(value.at || ""), shops: value.shops || {} }, updated_at: new Date().toISOString() }));

console.log(`Months to import: ${rows.length} (${rows.map((r) => r.month).join(", ") || "none"})`);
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

if (rows.length) {
  const res = await fetch(`${base}/rest/v1/app_roster_months?on_conflict=month`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify(rows),
  });
  if (!res.ok) throw new Error(`app_roster_months upsert failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
}
console.log(`Imported ${rows.length} months.`);
