// Demands import (docs/BUILD_PLAN.md, Phase 3): the live outlet demand list moves from app_config (key outlet_demands)
// into the app_demands table, one row per request. Counts and statuses are printed, never amounts.
//
// Usage (from mendeez-live/):
//   node scripts/import-demands.mjs --check    read only: what would be written, and what is already in the table
//   node scripts/import-demands.mjs --write    writes into app_demands while it is EMPTY. Refuses if it has rows.
//
// Each request keeps its old id (so "#3" still means the same request). The doc is the old request without its id.
// The columns are copied from the doc the same way lib/demand-rules.ts demandColumns does; keep the two in step.
// After a write, the identity sequence must be moved past the highest id (see the note printed at the end).
//
// Reads SUPABASE_URL and SUPABASE_SERVICE_KEY from .env.local.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const mode = process.argv.includes("--write") ? "write" : "check";

function loadEnv(file) {
  const env = {};
  for (const line of readFileSync(file, "utf8").replace(/^﻿/, "").split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/\r$/, "").replace(/^["']|["']$/g, "");
  }
  return env;
}

const env = loadEnv(resolve(".env.local"));
const base = (env.SUPABASE_URL || "").replace(/\/$/, "");
const key = env.SUPABASE_SERVICE_KEY || "";
if (!base || !key) {
  console.error("SUPABASE_URL or SUPABASE_SERVICE_KEY is missing from .env.local");
  process.exit(1);
}
const auth = { apikey: key, Authorization: `Bearer ${key}` };

// --- Mapping (pure). Mirrors lib/demand-rules.ts askedQty and demandColumns. ---
function askedQty(doc) {
  if (doc.kind !== "stock" && Number(doc.qty) > 0) return Number(doc.qty);
  const items = Array.isArray(doc.items) ? doc.items : [];
  const total = items.reduce(
    (sum, item) => sum + (item.lines ?? []).reduce((n, line) => n + (Number(line.qty) || 0), 0) + (item.lines ? 0 : Number(item.qty) || 0),
    0,
  );
  return total || Number(doc.qty) || 1;
}

function columnsOf(doc) {
  const items = Array.isArray(doc.items) ? doc.items : [];
  const fromItems = items.map((i) => String(i.name || i.design || "").trim()).filter(Boolean).join(", ");
  return {
    shop: doc.store_code,
    shop_name: doc.store_name ?? "",
    what: String(doc.item || fromItems || doc.category || `Request ${doc.id}`).slice(0, 180),
    qty: Math.max(1, Math.round(askedQty(doc))),
    status: doc.status,
    reason: doc.decision?.note ?? "",
    created_at: doc.created_at,
    updated_at: doc.updated_at ?? doc.created_at,
    updated_by: doc.raised_by ?? "",
    kind: doc.kind || "supply",
    priority: doc.priority || "normal",
  };
}

// --- Read the old list and the table ---
const cfgRes = await fetch(`${base}/rest/v1/app_config?select=value&key=eq.outlet_demands`, { headers: auth });
if (!cfgRes.ok) throw new Error(`app_config read failed (${cfgRes.status})`);
const [cfg] = await cfgRes.json();
const old = Array.isArray((cfg?.value ?? cfg)?.demands) ? (cfg.value ?? cfg).demands : [];

const countRes = await fetch(`${base}/rest/v1/app_demands?select=id&limit=1`, { headers: { ...auth, Prefer: "count=exact" } });
if (!countRes.ok) throw new Error(`app_demands count failed (${countRes.status})`);
const existing = Number((countRes.headers.get("content-range") || "").split("/")[1] || 0);

const rows = old.map((r) => {
  const { id, ...doc } = r;
  return { id: Number(id), doc, cols: columnsOf({ ...r, id }) };
});
const byStatus = {};
for (const r of rows) byStatus[r.cols.status] = (byStatus[r.cols.status] || 0) + 1;

console.log(`Mode: ${mode}`);
console.log(`outlet_demands in app_config: ${old.length} requests`);
console.log(`by status: ${JSON.stringify(byStatus)}`);
console.log(`by kind: ${JSON.stringify(rows.reduce((m, r) => ((m[r.cols.kind] = (m[r.cols.kind] || 0) + 1), m), {}))}`);
console.log(`app_demands currently holds: ${existing} rows`);

if (mode === "check") {
  console.log("Check only. Nothing written. Run with --write to insert.");
  process.exit(0);
}
if (existing > 0) {
  console.error("app_demands already has rows. Nothing written. Clear it deliberately before importing again.");
  process.exit(1);
}

const body = rows.map((r) => ({ id: r.id, ...r.cols, doc: r.doc, version: 1 }));
const insRes = await fetch(`${base}/rest/v1/app_demands`, {
  method: "POST",
  headers: { ...auth, "Content-Type": "application/json", Prefer: "return=minimal" },
  body: JSON.stringify(body),
});
if (!insRes.ok) {
  console.error(`insert failed (${insRes.status}): ${(await insRes.text()).slice(0, 300)}`);
  process.exit(1);
}

const afterRes = await fetch(`${base}/rest/v1/app_demands?select=id&limit=1`, { headers: { ...auth, Prefer: "count=exact" } });
const after = Number((afterRes.headers.get("content-range") || "").split("/")[1] || 0);
console.log(`written: ${rows.length}. app_demands now holds ${after} rows.`);
console.log(`Next: move the id sequence past the highest id, so new requests do not collide:`);
console.log(`  select setval(pg_get_serial_sequence('app_demands','id'), (select max(id) from app_demands));`);
