// Phase 5 data: the photo walks, the pins and the defect book, from the old finance-dashboard/data/app folder.
//   data/app/photo_walks/<YYYY-MM>.json  -> app_photo_walks   (one row per walk)
//   data/app/photo_walk_pins.json        -> app_photo_walk_pins
//   data/app/photo_walk_defects.json     -> app_photo_walk_defects
//
// Needs migrations 0008 and 0011 run first.
//
// Usage (from mendeez-live/), with <data> = the old finance-dashboard/data folder:
//   node scripts/import-photo-walks.mjs <data> [--dry-run] [--only=<table>[,<table>]]
//
// Safety: a table that already holds rows is skipped, so a re-run never overwrites work done in the app.
// Ids must be unique in the source. After a write, each table's row count is read back and must equal the file.
// Reads SUPABASE_URL and SUPABASE_SERVICE_KEY from .env.local. Values are never printed, only counts.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const only = (args.find((a) => a.startsWith("--only=")) || "").replace("--only=", "").split(",").filter(Boolean);
const [dataDir] = args.filter((a) => !a.startsWith("--"));
if (!dataDir) {
  console.error("Usage: node scripts/import-photo-walks.mjs <finance-dashboard/data> [--dry-run] [--only=<table>]");
  process.exit(1);
}

const load = (rel) => {
  const path = resolve(join(dataDir, rel));
  if (!existsSync(path)) throw new Error(`not found: ${rel}`);
  return JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Walk rows come from every month file. The file key is "store|date"; the walk itself carries the same values.
function walkRows() {
  const dir = resolve(join(dataDir, "app/photo_walks"));
  if (!existsSync(dir)) throw new Error("not found: app/photo_walks");
  const months = readdirSync(dir).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).sort();
  const rows = [];
  for (const file of months) {
    const doc = JSON.parse(readFileSync(join(dir, file), "utf8").replace(/^﻿/, ""));
    for (const [key, walk] of Object.entries(doc.walks || {})) {
      const [keyStore, keyDate] = key.split("|");
      const shop = String(walk.store || keyStore || "");
      const date = String(walk.date || keyDate || "");
      if (!shop) throw new Error(`${file}: walk "${key}" has no store`);
      if (!DATE.test(date)) throw new Error(`${file}: walk "${key}" has no valid date`);
      rows.push({ id: String(walk.id || `PW-${shop}-${date}`), shop_code: shop, walk_date: date, doc: walk });
    }
  }
  return rows;
}

const TARGETS = [
  { table: "app_photo_walks", rows: walkRows },
  {
    table: "app_photo_walk_pins",
    rows: () => Object.entries(load("app/photo_walk_pins.json").pins || {}).map(([code, pin]) => ({
      id: code, shop_code: code, doc: pin,
    })),
  },
  {
    table: "app_photo_walk_defects",
    rows: () => load("app/photo_walk_defects.json").defects.map((d) => ({
      id: String(d.id), shop_code: String(d.store || ""), status: String(d.status || "open"), doc: d,
    })),
  },
];

const env = {};
for (const line of readFileSync(resolve(".env.local"), "utf8").replace(/^﻿/, "").split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].replace(/\r$/, "").replace(/^["']|["']$/g, "");
}
const base = (env.SUPABASE_URL || "").replace(/\/$/, "");
const key = env.SUPABASE_SERVICE_KEY || "";
if (!base || !key) {
  console.error("SUPABASE_URL or SUPABASE_SERVICE_KEY is missing from .env.local");
  process.exit(1);
}
const auth = { apikey: key, Authorization: `Bearer ${key}` };

async function countRows(table) {
  const res = await fetch(`${base}/rest/v1/${table}?select=*&limit=0`, { headers: { ...auth, Prefer: "count=exact" } });
  if (!res.ok) throw new Error(`${table} count failed (${res.status})`);
  return Number((res.headers.get("content-range") || "").split("/")[1]) || 0;
}

// Splits rows into requests of at most ~1 MB, since a walk can carry a lot of attempt detail.
function batches(rows) {
  const out = [];
  let cur = [];
  let size = 0;
  for (const r of rows) {
    const bytes = JSON.stringify(r).length;
    if (cur.length && (size + bytes > 1_000_000 || cur.length >= 200)) {
      out.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(r);
    size += bytes;
  }
  if (cur.length) out.push(cur);
  return out;
}

const targets = TARGETS.filter((t) => !only.length || only.includes(t.table));
let failed = 0;
for (const t of targets) {
  let rows;
  try {
    rows = t.rows();
  } catch (e) {
    console.error(`${t.table}: ${e.message}`);
    failed++;
    continue;
  }
  const seen = new Set();
  const dupes = rows.filter((r) => (seen.has(r.id) ? true : (seen.add(r.id), false))).length;
  if (dupes) {
    console.error(`${t.table}: ${dupes} duplicate ids in the source; nothing written for this table`);
    failed++;
    continue;
  }
  const existing = await countRows(t.table);
  const status = existing ? `SKIPPED, table already has ${existing} rows` : dryRun ? "would write" : "write";
  console.log(`${t.table.padEnd(24)} file ${String(rows.length).padStart(6)}  ${status}`);
  if (existing || dryRun) continue;

  for (const batch of batches(rows)) {
    const res = await fetch(`${base}/rest/v1/${t.table}`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify(batch),
    });
    if (!res.ok) {
      console.error(`${t.table} insert failed (${res.status}): ${(await res.text()).slice(0, 240)}`);
      failed++;
      break;
    }
  }
  const after = await countRows(t.table);
  const ok = after === rows.length;
  if (!ok) failed++;
  console.log(`${"".padEnd(24)} read back ${after} rows: ${ok ? "matches the file" : "DOES NOT MATCH"}`);
}
if (dryRun) console.log("Dry run: nothing written.");
if (failed) process.exit(1);
