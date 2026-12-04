// Waves 3 and 4 of the data import (docs/BUILD_PLAN.md, Phase 3): the ops and CEO-room documents that have a table in
// migration 0008. One importer for all of them, one table per source.
//
// Usage (from mendeez-live/), with <data> = the old finance-dashboard/data folder:
//   node scripts/import-ops.mjs <data> [--dry-run] [--only=<table>[,<table>]]
//
// Safety: a table that already holds rows is skipped, so a re-run never overwrites work done in the app.
// After a write, the row count of each table is read back and must equal the number of rows the file gave.
// Reads SUPABASE_URL and SUPABASE_SERVICE_KEY from .env.local. Values are never printed, only counts.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const only = (args.find((a) => a.startsWith("--only=")) || "").replace("--only=", "").split(",").filter(Boolean);
const [dataDir] = args.filter((a) => !a.startsWith("--"));
if (!dataDir) {
  console.error("Usage: node scripts/import-ops.mjs <finance-dashboard/data> [--dry-run] [--only=<table>]");
  process.exit(1);
}

const load = (rel) => {
  const path = resolve(join(dataDir, rel));
  if (!existsSync(path)) throw new Error(`not found: ${rel}`);
  return JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
};
const iso = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const short = (s) => createHash("sha1").update(String(s)).digest("hex").slice(0, 12);

// Each target builds the rows for its table from its source file. `ids` must be unique within the table.
const TARGETS = [
  {
    table: "app_dev_requests",
    rows: () => load("app/dev_requests.json").requests.map((r) => ({
      id: String(r.id), title: String(r.title || ""), status: String(r.status || "new"), doc: r,
      created_by: r.created_by ? String(r.created_by) : null, created_at: iso(r.created_at) || undefined,
    })),
  },
  {
    table: "app_followups",
    rows: () => load("app/followups.json").people.flatMap((p) => (p.items || []).map((item) => ({
      id: String(item.id), status: "open",
      doc: { ...item, person_key: p.key, person_name: p.name, person_email: p.email, person_dept: p.dept },
    }))),
  },
  {
    table: "app_questions",
    rows: () => load("app/questions.json").questions.map((q) => ({ id: String(q.id), status: String(q.status || "open"), doc: q })),
  },
  {
    table: "app_reminders",
    rows: () => load("app/ata_reminders.json").reminders.map((r) => ({
      id: `rem-${short(`${r.text}|${r.set}`)}`, due_at: iso(r.until) || undefined, doc: r,
    })),
  },
  {
    table: "app_control_reviews",
    rows: () => {
      const cr = load("app/control_reviews.json");
      return [{ id: "control-review-latest", period: "", doc: cr }];
    },
  },
  {
    table: "app_morning_briefs",
    rows: () => {
      const mb = load("app/morning_brief.json");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(mb.date || ""))) throw new Error("morning_brief.json has no date");
      return [{ brief_date: mb.date, doc: mb }];
    },
  },
  {
    table: "app_stockout_memory",
    rows: () => Object.entries(load("app/stockout_memory.json")).map(([key, value]) => ({
      id: key, shop_code: key.split("|")[0] || "", doc: { key, ...value },
    })),
  },
  {
    table: "app_sms_sends",
    rows: () => load("app/sms_sends.json").sends.map((s, i) => ({
      id: `sms-${s.date}-${short(`${s.file}|${i}`)}`, sent_at: iso(`${s.date}T00:00:00+05:00`) || undefined, doc: s,
    })),
  },
  {
    table: "app_store_space",
    rows: () => Object.entries(load("app/store_space.json").stores).map(([code, value]) => ({ shop_code: code, doc: value })),
  },
  {
    table: "app_recordings",
    rows: () => load("app/recordings_2026-07.json").recordings.map((r) => ({
      id: String(r.id), period: String(r.registered_at || "").slice(0, 7), doc: r,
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
  const dupes = rows.filter((r) => r.id !== undefined && (seen.has(r.id) ? true : (seen.add(r.id), false))).length;
  if (dupes) {
    console.error(`${t.table}: ${dupes} duplicate ids in the source; nothing written for this table`);
    failed++;
    continue;
  }
  const existing = await countRows(t.table);
  const status = existing ? `SKIPPED, table already has ${existing} rows` : dryRun ? "would write" : "write";
  console.log(`${t.table.padEnd(24)} file ${String(rows.length).padStart(6)}  ${status}`);
  if (existing || dryRun) continue;

  // PostgREST needs every object in one request to have the same keys, so rows are grouped by their key set first.
  const groups = new Map();
  for (const r of rows) {
    const clean = Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined));
    const sig = Object.keys(clean).sort().join(",");
    if (!groups.has(sig)) groups.set(sig, []);
    groups.get(sig).push(clean);
  }
  for (const group of groups.values()) {
    for (let i = 0; i < group.length; i += 500) {
      const res = await fetch(`${base}/rest/v1/${t.table}`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify(group.slice(i, i + 500)),
      });
      if (!res.ok) throw new Error(`${t.table} insert failed at row ${i} (${res.status}): ${(await res.text()).slice(0, 240)}`);
    }
  }
  const after = await countRows(t.table);
  const ok = after === rows.length;
  if (!ok) failed++;
  console.log(`${"".padEnd(24)} read back ${after} rows: ${ok ? "matches the file" : "DOES NOT MATCH"}`);
}
if (dryRun) console.log("Dry run: nothing written.");
if (failed) process.exit(1);
