// Wave 2 of the data import (docs/BUILD_PLAN.md, Phase 3): the money documents. Counts are printed, never amounts.
//
// Usage (from mendeez-live/), with <data> = the old finance-dashboard/data folder:
//   node scripts/import-money.mjs <data> --check     read only: what would be written, and what is already in the tables
//   node scripts/import-money.mjs <data> --write     writes into tables that are EMPTY. Refuses if a target already has rows.
//
// What goes where:
//   cost_overrides.json  -> app_cost_overrides: one row per barcode (id = sku = barcode), doc = { barcode, cost, retail }.
//                           retail is null where the old file has no retail price for that barcode.
//   treasury.json        -> app_treasury: one row (id 'treasury'), doc = the whole old document.
//   app/rm_pay.json      -> app_config key 'rm_pay': it holds the pay tiers and the gate, not a list of people's pay,
//                           so it is a settings document, not rows. (See the note in the summary.)
//   Empty in the old data (0 records, nothing written): transport_bills.json, transport_rates.json, giftkarte_settlements.json.
//
// Reads SUPABASE_URL and SUPABASE_SERVICE_KEY from .env.local. After a write, each table is counted again and compared.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const mode = args.includes("--write") ? "write" : "check";
const [dataDir] = args.filter((a) => !a.startsWith("--"));
if (!dataDir) {
  console.error("Usage: node scripts/import-money.mjs <finance-dashboard/data> [--check | --write]");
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

// --- Build the rows from the old files (pure) ---
function costRows(doc) {
  const costs = doc.costs || {};
  const retail = doc.retail || {};
  const barcodes = [...new Set([...Object.keys(costs), ...Object.keys(retail)])].sort();
  return barcodes.map((b) => ({
    id: b,
    sku: b,
    doc: { barcode: b, cost: costs[b] ?? null, retail: retail[b] ?? null },
    updated_by: "import:money",
  }));
}

const costDoc = read("cost_overrides.json");
const costs = costRows(costDoc);
const treasury = read("treasury.json");
const rmPay = read("app/rm_pay.json");
const emptyCheck = [
  ["transport_bills", read("app/transport_bills.json").bills?.length ?? 0],
  ["transport_rates", read("app/transport_rates.json").rates?.length ?? 0],
  ["giftkarte_settlements", Object.keys(read("app/giftkarte_settlements.json").months || {}).length],
];

console.log(`Mode: ${mode}`);
console.log(`cost overrides to import: ${costs.length} barcodes -> app_cost_overrides (${costs.filter((r) => r.doc.retail === null).length} with no retail price)`);
console.log(`treasury: 1 document -> app_treasury`);
console.log(`rm pay: 1 settings document (${rmPay.tiers?.length ?? 0} tiers) -> app_config key rm_pay`);
for (const [name, n] of emptyCheck) console.log(`${name}: ${n} records in the old file (nothing to write)`);

const env = loadEnv(resolve(".env.local"));
const base = (env.SUPABASE_URL || "").replace(/\/$/, "");
const key = env.SUPABASE_SERVICE_KEY || "";
if (!base || !key) {
  console.error("SUPABASE_URL or SUPABASE_SERVICE_KEY is missing from .env.local");
  process.exit(1);
}
const auth = { apikey: key, Authorization: `Bearer ${key}` };

async function count(table, filter = "") {
  const res = await fetch(`${base}/rest/v1/${table}?select=id${filter}&limit=1`, { headers: { ...auth, Prefer: "count=exact" } });
  if (!res.ok) throw new Error(`${table} count failed (${res.status})`);
  return Number((res.headers.get("content-range") || "").split("/")[1] || 0);
}

async function insert(table, rows, onConflict = "") {
  for (let i = 0; i < rows.length; i += 500) {
    const res = await fetch(`${base}/rest/v1/${table}${onConflict ? `?on_conflict=${onConflict}` : ""}`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify(rows.slice(i, i + 500)),
    });
    if (!res.ok) throw new Error(`${table} insert failed (${res.status}): ${(await res.text()).slice(0, 160)}`);
  }
}

const existing = {
  app_cost_overrides: await count("app_cost_overrides"),
  app_treasury: await count("app_treasury"),
};
const rmRes = await fetch(`${base}/rest/v1/app_config?select=key&key=eq.rm_pay`, { headers: auth });
const rmExists = (await rmRes.json()).length > 0;
console.log(`already in the database: app_cost_overrides ${existing.app_cost_overrides}, app_treasury ${existing.app_treasury}, app_config rm_pay ${rmExists ? "present" : "absent"}`);

if (mode === "check") {
  console.log("Check only: nothing written.");
  process.exit(0);
}

if (existing.app_cost_overrides > 0 || existing.app_treasury > 0 || rmExists) {
  console.error("Refusing to write: a target already has data. Review it first; this importer never overwrites.");
  process.exit(3);
}

await insert("app_cost_overrides", costs);
await insert("app_treasury", [{ id: "treasury", period: "", doc: treasury, updated_by: "import:money" }]);
await insert("app_config", [{ key: "rm_pay", value: rmPay, updated_by: "import:money", updated_at: new Date().toISOString() }], "key");

const after = {
  app_cost_overrides: await count("app_cost_overrides"),
  app_treasury: await count("app_treasury"),
};
const errors = [];
if (after.app_cost_overrides !== costs.length) errors.push(`app_cost_overrides has ${after.app_cost_overrides}, expected ${costs.length}`);
if (after.app_treasury !== 1) errors.push(`app_treasury has ${after.app_treasury}, expected 1`);
const rmBack = await (await fetch(`${base}/rest/v1/app_config?select=key&key=eq.rm_pay`, { headers: auth })).json();
if (rmBack.length !== 1) errors.push("app_config rm_pay not found after write");

console.log(`Read back: app_cost_overrides ${after.app_cost_overrides}, app_treasury ${after.app_treasury}, app_config rm_pay ${rmBack.length ? "present" : "missing"}`);
if (errors.length) {
  console.error("MISMATCH: " + errors.join("; "));
  process.exit(2);
}
console.log("Counts match.");
