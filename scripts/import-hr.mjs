// Import of the HR payroll snapshot from the old dashboard's HR page into Supabase (app_hr_payroll).
//
// The old app had no HR data file: hr/index.html carries the whole snapshot (the Apr-26 payroll cycle, 12 months of
// trend, exits, red flags) as `const D = {...}`. This reads that object, drops the bank fields, and stores it as one row.
//
// Usage (from mendeez-live/):
//   git -C ..\finance-dashboard show origin/main:hr/index.html > <scratch>\hr.html
//   node scripts/import-hr.mjs <scratch>\hr.html [--check]
//
// --check prints what would be written (counts only, never names or pay) and whether the row is already in Supabase
// (read only). Without it, the row for the cycle is upserted. Needs 0017_hr_payroll.sql to have been run first.
// Reads SUPABASE_URL and SUPABASE_SERVICE_KEY from .env.local. Idempotent: upsert by period.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const check = args.includes("--check");
const [pagePath] = args.filter((a) => a !== "--check");
if (!pagePath) {
  console.error("Usage: node scripts/import-hr.mjs <hr/index.html> [--check]");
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

// the data line of the old page: `const D = {...};`
const html = readFileSync(resolve(pagePath), "utf8");
const line = html.split(/\r?\n/).find((l) => l.startsWith("const D = "));
if (!line) {
  console.error("No `const D = ` line in that file. Is it the old hr/index.html?");
  process.exit(1);
}
const D = JSON.parse(line.slice("const D = ".length).replace(/;\s*$/, ""));

// Bank details never leave the old page. CNIC was not in it; any field that looks like one is dropped as well.
const DROP = /^(bank_|cnic|nic$|iban|account)/i;
const strip = (row) => Object.fromEntries(Object.entries(row).filter(([k]) => !DROP.test(k)));
const doc = {
  meta: D.meta || {},
  kpi: D.kpi || {},
  monthly_trend: D.monthly_trend || [],
  branch_monthly: D.branch_monthly || [],
  department_monthly: D.department_monthly || [],
  employees: (D.employees || []).map(strip),
  fnf_monthly: D.fnf_monthly || [],
  fnf_recent: (D.fnf_recent || []).map(strip),
  red_flags: (D.red_flags || []).map(strip),
  salary_outliers: (D.salary_outliers || []).map(strip),
  automation_roadmap: D.automation_roadmap || [],
};
const text = JSON.stringify(doc);
if (/bank_account|bank_acc_title|cnic|iban/i.test(text)) {
  console.error("Refusing: a bank or CNIC field is still in the snapshot.");
  process.exit(1);
}
const period = String(doc.meta.latest_period || "");
if (!/^\d{4}-\d{2}$/.test(period)) {
  console.error(`The snapshot has no payroll cycle (meta.latest_period is "${period}").`);
  process.exit(1);
}

console.log(`Payroll cycle ${period}, generated ${doc.meta.generated_at || "?"} in the old app.`);
console.log(
  `Employees ${doc.employees.length} · trend months ${doc.monthly_trend.length} · branch rows ${doc.branch_monthly.length} · ` +
    `department rows ${doc.department_monthly.length} · exits rows ${doc.fnf_recent.length} · red flags ${doc.red_flags.length} · ` +
    `salary outliers ${doc.salary_outliers.length} · roadmap rows ${doc.automation_roadmap.length}`,
);
console.log(`Bank fields dropped from ${(D.employees || []).filter((e) => Object.keys(e).some((k) => DROP.test(k))).length} employee rows. Size ${text.length} bytes.`);

const env = loadEnv(resolve(".env.local"));
const base = (env.SUPABASE_URL || "").replace(/\/$/, "");
const key = env.SUPABASE_SERVICE_KEY || "";
if (!base || !key) {
  console.error("SUPABASE_URL or SUPABASE_SERVICE_KEY is missing from .env.local");
  process.exit(1);
}
const head = { apikey: key, Authorization: `Bearer ${key}` };

if (check) {
  const res = await fetch(`${base}/rest/v1/app_hr_payroll?select=period,imported_at&order=period.desc`, { headers: head });
  if (res.status === 404) console.log("Table app_hr_payroll is not there yet: run supabase/migrations/0017_hr_payroll.sql first.");
  else if (!res.ok) console.log(`app_hr_payroll read failed (${res.status}).`);
  else {
    const rows = await res.json();
    console.log(`In Supabase: ${rows.length} cycle(s)${rows.length ? ` (${rows.map((r) => r.period).join(", ")})` : ""}. ${rows.some((r) => r.period === period) ? "This cycle would be replaced." : "This cycle would be added."}`);
  }
  console.log("Check: nothing written.");
  process.exit(0);
}

const res = await fetch(`${base}/rest/v1/app_hr_payroll?on_conflict=period`, {
  method: "POST",
  headers: { ...head, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
  body: JSON.stringify([
    {
      period,
      doc,
      source: `finance-dashboard hr/index.html (generated ${doc.meta.generated_at || "?"})`,
      imported_at: new Date().toISOString(),
      imported_by: "import-hr",
    },
  ]),
});
if (!res.ok) throw new Error(`app_hr_payroll upsert failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
console.log(`Imported payroll cycle ${period}.`);
