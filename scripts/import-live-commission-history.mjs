// One-off: copies the pay months the LIVE dashboard already closed into the new app's closed-months table
// (app_commission_history), so the new Commission page shows exactly what was paid.
//
// Why not close them again in the new app: a month worked out again weeks later differs slightly (September and October
// each by Rs 500 of till cash when this was written), because GTech figures and the purchase rules have moved since.
// The live statements are the ones finance paid from.
//
// Run from the mendeez-live folder, after scripts/sql/commission-history.sql has been run in Supabase:
//   node scripts/import-live-commission-history.mjs            shows what it would do, writes nothing
//   node scripts/import-live-commission-history.mjs --write    stores the months
// It reads the live file straight from the live repo next to this one (../finance-dashboard, origin/main), without
// changing anything there. Run "git -C ../finance-dashboard fetch" first to have the latest. To use a copy of the file
// instead, give its path:  node scripts/import-live-commission-history.mjs <commission_history.json> [--write]
//
// Safe to run twice: a month that is already in the table is left exactly as it is. Only months closed under the
// current pay model (commission_v2: September 2026 on) are copied; June to August used the old cash-reward policy and
// have a different shape. Reads SUPABASE_URL and SUPABASE_SERVICE_KEY from .env.local.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const write = args.includes("--write");
const file = args.find((a) => a !== "--write");

function liveText() {
  if (file) return readFileSync(file, "utf8");
  try {
    return execFileSync("git", ["-C", "../finance-dashboard", "show", "origin/main:data/commission_history.json"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch {
    console.error("Could not read data/commission_history.json from ../finance-dashboard (origin/main). Run this from the mendeez-live folder, or give the file's path.");
    process.exit(1);
  }
}

/** The rows to store, from the live file's text. Exported in spirit: kept pure so it is easy to read and check. */
function rowsFrom(text) {
  const hist = JSON.parse(text.replace(/^\uFEFF/, ""));
  const rows = [];
  for (const [month, entry] of Object.entries(hist.months || {})) {
    if (!/^\d{4}-\d{2}$/.test(month) || !entry || entry.policy !== "commission_v2" || !entry.feed || !entry.ledger || !entry.summary) continue;
    if (entry.feed.month !== month || entry.ledger.month !== month) throw new Error(`${month}: the statement inside is for another month`);
    const t = entry.feed.totals;
    const s = entry.summary;
    // the stored totals must agree with each other before anything is copied
    if (s.till_cash !== t.till_cash || s.manager_pay !== t.manager_pay || s.ladder + s.bounty !== t.head_office || s.staff !== entry.feed.staff.length) {
      throw new Error(`${month}: the summary and the statement do not agree`);
    }
    // the live close kept each shop's sales and target under "progress"; the new pages read them from the statement
    const stores = (entry.progress && entry.progress.stores) || [];
    const feed = {
      ...entry.feed,
      shop_nets: Object.fromEntries(stores.map((x) => [String(x.code), Math.round(Number(x.mtd) || 0)])),
      shop_targets: Object.fromEntries(stores.map((x) => [String(x.code), Math.round(Number(x.target) || 0)])),
    };
    rows.push({
      month,
      // the live stamp is Pakistan time, "2026-12-02 06:05"
      closed_at: `${String(entry.closed_at).replace(" ", "T")}:00+05:00`,
      closed_by: "live dashboard (imported)",
      rates_from: entry.rates_from === "archive" ? "archive" : "current",
      summary: { ladder: s.ladder, bounty: s.bounty, manager_pay: s.manager_pay, till_cash: s.till_cash, head_office_total: s.head_office_total, staff: s.staff, managers: s.managers },
      feed,
      ledger: entry.ledger,
    });
  }
  return rows.sort((a, b) => a.month.localeCompare(b.month));
}

const rows = rowsFrom(liveText());
if (!rows.length) {
  console.error("No closed commission_v2 months found in that file.");
  process.exit(1);
}
const rs = (n) => "Rs " + Number(n).toLocaleString("en-US");
for (const r of rows) {
  console.log(`${r.month}  closed ${r.closed_at.slice(0, 10)}  rates: ${r.rates_from}  ladder ${rs(r.summary.ladder)}  bounty ${rs(r.summary.bounty)}  managers ${rs(r.summary.manager_pay)}  till cash ${rs(r.summary.till_cash)}  ${r.summary.staff} staff, ${r.summary.managers} managers, ${r.ledger.till.length} till rows`);
}
if (!write) {
  console.log("\nNothing was written. Add --write to store these months.");
  process.exit(0);
}

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split(/\r?\n/)
    .filter((line) => /^[A-Z0-9_]+=/.test(line))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const base = (env.SUPABASE_URL || "").replace(/\/$/, "");
const key = env.SUPABASE_SERVICE_KEY || "";
if (!base || !key) {
  console.error("SUPABASE_URL or SUPABASE_SERVICE_KEY is missing from .env.local. Nothing was written.");
  process.exit(1);
}
// one month per request (a statement is several hundred KB); an existing month is skipped, never overwritten
let failed = false;
for (const row of rows) {
  const res = await fetch(`${base}/rest/v1/app_commission_history?on_conflict=month`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=representation" },
    body: JSON.stringify([row]),
  });
  if (!res.ok) {
    failed = true;
    console.error(`${row.month}: NOT stored (${res.status}) ${(await res.text()).slice(0, 200)}`);
    continue;
  }
  const stored = await res.json();
  console.log(`${row.month}: ${stored.length ? "stored" : "already in the table, left as it is"}`);
}
process.exit(failed ? 1 : 0);
