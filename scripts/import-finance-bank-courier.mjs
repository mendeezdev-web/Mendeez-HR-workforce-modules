// Import of the old Finance > Bank and Finance > Courier history into Supabase. Counts are printed, never amounts per line.
//
// Usage (from mendeez-live/), with <old> = the finance-dashboard checkout (only READ, through `git show origin/main:...`,
// so the stale working copy does not matter; run `git -C <old> fetch` first for the newest data):
//   node scripts/import-finance-bank-courier.mjs <old> --check     read only: what would be written, and what is already there
//   node scripts/import-finance-bank-courier.mjs <old> --write     writes into tables that are EMPTY; refuses otherwise
//
// Needs supabase/migrations/0018_finance_bank_courier.sql applied first.
//
// What goes where:
//   data/app/bank/book.json            -> app_bank_book (one row per entry, id BB-nnnnn; voided entries kept, as they were)
//                                         + its `opening` (and opening_history) -> app_config key 'bank_opening'
//   data/app/bank/accounts.json        -> app_bank_accounts (hbl, hmb: title and GTech GL code)
//   data/app/bank/tx_<id>.json         -> app_bank_lines (statement lines). The old app never received a statement upload:
//                                         none of these files exists on origin/main (checked 2026-12-08), so nothing is written.
//   data/app/bank/rules.json           -> not imported: it holds no rules.
//   data/app/courier_recon/index.json  -> app_courier_runs, one row per run with its run_<id>.json result. The summary is
//     + run_<id>.json                     COUNTED AGAIN from the lines with the new definition (matched = clean rows only;
//                                         the old 'matched' = found in GTech is kept as `found`), so rows = matched + red +
//                                         amber + other. Removed runs and re-check links are kept.
//   data/app/courier_recon/clears.json -> app_courier_clears (finance's written clears), when the file exists.
//   Not imported: courier_recon/ledger.json (the new app rebuilds the pending list from the runs on every read) and the
//   courier payment statements (courier_payments/*: the payment-statement upload is not part of this page yet).
//
// Reads SUPABASE_URL and SUPABASE_SERVICE_KEY from .env.local. After a write, each table is counted again and compared.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const mode = args.includes("--write") ? "write" : "check";
const [oldRepo] = args.filter((a) => !a.startsWith("--"));
if (!oldRepo) {
  console.error("Usage: node scripts/import-finance-bank-courier.mjs <finance-dashboard checkout> [--check | --write]");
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

// read-only: `git show` prints a file of the fetched origin/main; nothing in the old checkout is touched
const git = (...a) => execFileSync("git", ["-C", resolve(oldRepo), ...a], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
const list = (dir) => git("ls-tree", "--name-only", `origin/main:${dir}`).split(/\r?\n/).filter(Boolean);
const read = (path) => JSON.parse(git("show", `origin/main:${path}`).replace(/^﻿/, ""));
const exists = (dir, name) => list(dir).includes(name);

// ---- the same buckets as lib/finance/courier-recon.ts summarise() (kept in step by hand; the unit tests cover the TS one)
const RED = ["return_not_posted", "delivered_but_return_posted", "not_in_gtech"];
const AMBER = ["stuck", "cancelled_not_posted", "duplicate_in_file"];
const CLEAN = ["ok_delivered", "ok_returned", "ok_cancelled", "in_transit"];
const OTHER = ["before_feed", "status_unknown"];
function summarise(lines, window, gtechOnly, blank) {
  const counts = {};
  for (const l of lines) counts[l.flag] = (counts[l.flag] || 0) + 1;
  const sum = (fs) => fs.reduce((a, f) => a + (counts[f] || 0), 0);
  counts.not_in_courier_file = gtechOnly;
  counts.courier_blank = blank;
  return { rows: lines.length, found: lines.filter((l) => l.dc && l.flag !== "duplicate_in_file").length, matched: sum(CLEAN), red: sum(RED), amber: sum(AMBER), other: sum(OTHER), counts, window: window || { from: "", to: "" } };
}

// ---- bank
const book = read("data/app/bank/book.json");
const entries = book.entries || [];
const bookRows = entries.map((e) => ({ id: e.id, account: e.account, entry_date: e.date, doc: e }));
const opening = { ...(book.opening || {}) };
if (book.opening_history) opening._history = book.opening_history;
const accounts = read("data/app/bank/accounts.json").accounts || [];
const accountRows = accounts.map((a) => ({ id: a.id, bank: a.bank, last4: a.last4 || "", title: a.title || "", gl_code: a.gl_code || "" }));
const txFiles = list("data/app/bank").filter((n) => /^tx_.+\.json$/.test(n));
const lineRows = [];
for (const f of txFiles) {
  const doc = read(`data/app/bank/${f}`);
  const id = doc.account_id || f.replace(/^tx_|\.json$/g, "");
  for (const t of doc.tx || []) lineRows.push({ account_id: id, id: t.id, date: t.date, description: t.description || "", debit: t.debit || 0, credit: t.credit || 0, category: t.category || "Unclassified", ref: t.ref || "", balance: t.balance ?? null, note: t.note || "", seq: t.seq || 0, file: t.file || "", imported_by: t.imported_by || "import:bank" });
}
const rules = read("data/app/bank/rules.json").rules || [];

// ---- courier
const index = read("data/app/courier_recon/index.json");
const runFiles = new Set(list("data/app/courier_recon"));
const runRows = [];
const missingRunFiles = [];
for (const r of index.runs || []) {
  const name = `run_${r.id}.json`;
  if (!runFiles.has(name)) { missingRunFiles.push(r.id); continue; }
  const run = read(`data/app/courier_recon/${name}`);
  const result = run.result || {};
  const lines = (result.lines || []).map((l) => ({ i: l.i, cn: l.cn || "", status: l.status || "", cat: l.cat || "other", order: l.order || "", date: l.date || "", flag: l.flag, how: l.how || "", dc: l.dc || "", gtech_date: l.gtech_date || "", gtech_courier: l.gtech_courier || "", days: l.days ?? null, ret_dc: l.ret_dc || "", ret_date: l.ret_date || "", courier_mismatch: !!l.courier_mismatch }));
  const gtechOnly = (result.gtech_only || []).map((g) => ({ dc: g.dc, date: g.date, order: g.order || "", cn: g.cn || "", courier: g.courier || "", ret_dc: g.ret_dc || "" }));
  const blank = (result.courier_blank || []).map((g) => ({ dc: g.dc, date: g.date, order: g.order || "", cn: g.cn || "", ret_dc: g.ret_dc || "" }));
  runRows.push({
    id: Number(r.id), courier: r.courier || run.courier || "", label: r.label || run.label || "", file_name: r.file_name || run.file_name || "",
    by_email: r.by || run.by || "", by_name: r.by_name || run.by_name || "", at: r.at || run.at, recheck_of: r.recheck_of ?? run.recheck_of ?? null,
    removed: r.removed || null, summary: summarise(lines, (run.summary || {}).window, gtechOnly.length, blank.length), result: { lines, gtech_only: gtechOnly, courier_blank: blank },
    compact: lines.map((l) => [l.cn, l.order, l.cat, l.date, l.flag]),
    _old: run.summary || r.summary || {},
  });
}
const clearRows = [];
if (exists("data/app/courier_recon", "clears.json")) {
  const c = read("data/app/courier_recon/clears.json");
  for (const [key, doc] of Object.entries(c.clears || {})) clearRows.push({ key, doc });
}

// ---- report (counts only)
const byBank = {};
for (const e of entries) { const k = `${e.account} ${e.mode}${e.void ? " (void)" : ""}`; byBank[k] = (byBank[k] || 0) + 1; }
const dates = entries.map((e) => e.date).sort();
console.log(`Mode: ${mode}`);
console.log(`bank book: ${bookRows.length} entries (${entries.filter((e) => e.void).length} void), ${dates[0] || "-"} to ${dates[dates.length - 1] || "-"}, next id ${book.next_id} -> app_bank_book`);
console.log(`  by bank and direction: ${Object.entries(byBank).map(([k, n]) => `${k} ${n}`).join(", ")}`);
console.log(`bank opening: ${Object.keys(book.opening || {}).map((k) => `${k} on ${book.opening[k].date}`).join(", ")} -> app_config bank_opening`);
console.log(`bank accounts: ${accountRows.map((a) => `${a.id} (GL ${a.gl_code})`).join(", ")} -> app_bank_accounts`);
console.log(`statement files (tx_*.json): ${txFiles.length}, lines ${lineRows.length} -> app_bank_lines`);
console.log(`bank rules: ${rules.length} (not imported)`);
console.log(`courier runs: ${runRows.length} of ${(index.runs || []).length} in the index (${runRows.filter((r) => r.removed).length} removed, ${runRows.filter((r) => r.recheck_of).length} re-checks)${missingRunFiles.length ? `; no run file for #${missingRunFiles.join(", #")}` : ""} -> app_courier_runs`);
console.log(`  lines: ${runRows.reduce((s, r) => s + r.result.lines.length, 0)}`);
for (const r of runRows) {
  const s = r.summary, o = r._old;
  const ok = s.matched + s.red + s.amber + s.other === s.rows;
  console.log(`  #${r.id} ${r.courier}: rows ${s.rows} | old matched ${o.matched ?? "-"} red ${o.red ?? "-"} | new matched ${s.matched} red ${s.red} amber ${s.amber} not checked ${s.other} found ${s.found} ${ok ? "(adds up)" : "(DOES NOT ADD UP)"}`);
}
console.log(`courier clears: ${clearRows.length} -> app_courier_clears${clearRows.length ? "" : " (no clears.json on origin/main)"}`);

const env = loadEnv(resolve(".env.local"));
const base = (env.SUPABASE_URL || "").replace(/\/$/, "");
const key = env.SUPABASE_SERVICE_KEY || "";
if (!base || !key) {
  console.error("SUPABASE_URL or SUPABASE_SERVICE_KEY is missing from .env.local");
  process.exit(1);
}
const auth = { apikey: key, Authorization: `Bearer ${key}` };
async function count(table, filter = "", col = "id") {
  const res = await fetch(`${base}/rest/v1/${table}?select=${col}${filter}&limit=1`, { headers: { ...auth, Prefer: "count=exact" } });
  if (!res.ok) return `missing (${res.status}: apply migration 0018)`;
  return Number((res.headers.get("content-range") || "").split("/")[1] || 0);
}
async function insert(table, rows, onConflict = "", chunk = 200) {
  for (let i = 0; i < rows.length; i += chunk) {
    const res = await fetch(`${base}/rest/v1/${table}${onConflict ? `?on_conflict=${onConflict}` : ""}`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json", Prefer: `${onConflict ? "resolution=merge-duplicates," : ""}return=minimal` },
      body: JSON.stringify(rows.slice(i, i + chunk)),
    });
    if (!res.ok) throw new Error(`${table} insert failed (${res.status}): ${(await res.text()).slice(0, 160)}`);
  }
}

const before = {
  app_bank_book: await count("app_bank_book"),
  app_bank_lines: await count("app_bank_lines"),
  app_courier_runs: await count("app_courier_runs"),
  app_courier_clears: await count("app_courier_clears", "", "key"),
};
const openRes = await fetch(`${base}/rest/v1/app_config?select=key&key=eq.bank_opening`, { headers: auth });
const openExists = openRes.ok && (await openRes.json()).length > 0;
console.log(`already in the database: ${Object.entries(before).map(([t, n]) => `${t} ${n}`).join(", ")}, app_config bank_opening ${openExists ? "present" : "absent"}`);

if (mode === "check") {
  console.log("Check only: nothing written.");
  process.exit(0);
}
if (Object.values(before).some((n) => typeof n !== "number")) {
  console.error("Refusing to write: a target table is missing. Apply supabase/migrations/0018_finance_bank_courier.sql first.");
  process.exit(3);
}
if (before.app_bank_book > 0 || before.app_courier_runs > 0 || before.app_courier_clears > 0 || (lineRows.length && before.app_bank_lines > 0) || openExists) {
  console.error("Refusing to write: a target already has data. Review it first; this importer never overwrites.");
  process.exit(3);
}

await insert("app_bank_accounts", accountRows, "id");
await insert("app_bank_book", bookRows);
await insert("app_config", [{ key: "bank_opening", value: opening, updated_by: "import:bank", updated_at: new Date().toISOString() }], "key");
if (lineRows.length) await insert("app_bank_lines", lineRows);
await insert("app_courier_runs", runRows.map((r) => { const { _old: _unused, ...row } = r; void _unused; return row; }), "", 1);
if (clearRows.length) await insert("app_courier_clears", clearRows);

const after = {
  app_bank_book: await count("app_bank_book"),
  app_bank_lines: await count("app_bank_lines"),
  app_courier_runs: await count("app_courier_runs"),
  app_courier_clears: await count("app_courier_clears", "", "key"),
};
const errors = [];
if (after.app_bank_book !== bookRows.length) errors.push(`app_bank_book has ${after.app_bank_book}, expected ${bookRows.length}`);
if (lineRows.length && after.app_bank_lines !== lineRows.length) errors.push(`app_bank_lines has ${after.app_bank_lines}, expected ${lineRows.length}`);
if (after.app_courier_runs !== runRows.length) errors.push(`app_courier_runs has ${after.app_courier_runs}, expected ${runRows.length}`);
if (after.app_courier_clears !== clearRows.length) errors.push(`app_courier_clears has ${after.app_courier_clears}, expected ${clearRows.length}`);
console.log(`Read back: ${Object.entries(after).map(([t, n]) => `${t} ${n}`).join(", ")}`);
if (errors.length) {
  console.error("MISMATCH: " + errors.join("; "));
  process.exit(2);
}
console.log("Counts match.");
