// The monthly payroll file HR uploads on /hr/upload: a CSV saved from the payroll Excel (File > Save as > CSV).
// Pure functions with no Node or server imports: the BROWSER reads the file with readPayrollCsv, so a CNIC column (or any
// column not listed below) never leaves the computer. The server checks the rows again with checkPayrollRows before
// anything is saved, and builds the stored cycle with buildPayrollSnapshot.
//
// Rules: a blank deduction, overtime or absence cell is 0 (nothing deducted); a blank or unreadable gross or net stops the
// upload. Totals are summed from the file's rows, never estimated. Exits, final settlements, red flags and salary
// outliers are not in a payroll file, so an uploaded cycle leaves them blank instead of carrying old numbers forward.
import type { HrEmployee, HrSnapshot } from "@/lib/live/hr";

type Kind = "text" | "money" | "count" | "date";
type Column = { key: keyof PayrollRow; label: string; kind: Kind; required?: boolean; aliases: string[] };

/** The headings the upload understands, with the other spellings it accepts. Matched without case, spaces or dots. */
export const PAYROLL_COLUMNS: Column[] = [
  { key: "id", label: "Employee ID", kind: "text", required: true, aliases: ["employee id", "emp id", "employee code", "emp code", "employee no", "emp no", "id", "code"] },
  { key: "name", label: "Name", kind: "text", required: true, aliases: ["name", "employee name", "emp name", "full name"] },
  { key: "designation", label: "Designation", kind: "text", aliases: ["designation", "role", "position"] },
  { key: "branch", label: "Branch", kind: "text", aliases: ["branch", "location", "store", "shop"] },
  { key: "department", label: "Department", kind: "text", aliases: ["department", "dept"] },
  { key: "category", label: "Category", kind: "text", aliases: ["category", "staff category"] },
  { key: "doj", label: "Date of joining", kind: "date", aliases: ["date of joining", "doj", "joining date", "join date"] },
  { key: "gross", label: "Gross", kind: "money", required: true, aliases: ["gross", "gross salary", "gross pay", "salary"] },
  { key: "net", label: "Net", kind: "money", required: true, aliases: ["net", "net pay", "net salary", "net payable"] },
  { key: "penalty", label: "Penalty", kind: "money", aliases: ["penalty", "penalties", "fine", "fines"] },
  { key: "advance", label: "Advance", kind: "money", aliases: ["advance", "advances", "advance deduction"] },
  { key: "loan", label: "Loan", kind: "money", aliases: ["loan", "loan deduction"] },
  { key: "ot_hours", label: "OT hours", kind: "count", aliases: ["ot hours", "overtime hours"] },
  { key: "ot_amount", label: "OT amount", kind: "money", aliases: ["ot amount", "overtime amount", "overtime", "ot"] },
  { key: "absent_days", label: "Absent days", kind: "count", aliases: ["absent days", "absent", "absents"] },
  { key: "leave_balance", label: "Leave balance", kind: "count", aliases: ["leave balance", "leaves balance"] },
  { key: "leave_entitlement", label: "Leave entitlement", kind: "count", aliases: ["leave entitlement", "leaves entitled", "annual leave"] },
  { key: "att_days_late", label: "Late days", kind: "count", aliases: ["late days", "days late", "late"] },
  { key: "att_total_late_mins", label: "Late minutes", kind: "count", aliases: ["late minutes", "late mins", "total late mins", "total late minutes"] },
  { key: "bank_name", label: "Bank name", kind: "text", aliases: ["bank name", "bank"] },
  { key: "bank_account", label: "Bank account", kind: "text", aliases: ["bank account", "bank account number", "account number", "account no", "acc no", "iban"] },
  { key: "bank_acc_title", label: "Account title", kind: "text", aliases: ["account title", "bank account title", "acc title"] },
];

// columns that are read on purpose and thrown away in the browser
const DROPPED = /^(cnic|nic|cnic no|cnic number|nic no|national id)$/;

export type PayrollRow = {
  id: string;
  name: string;
  designation: string;
  branch: string;
  department: string;
  category: string;
  doj: string | null;
  gross: number;
  net: number;
  penalty: number;
  advance: number;
  loan: number;
  ot_hours: number;
  ot_amount: number;
  absent_days: number;
  leave_balance: number | null;
  leave_entitlement: number | null;
  att_days_late: number;
  att_total_late_mins: number;
  bank_name: string;
  bank_account: string;
  bank_acc_title: string;
};

export type PayrollRead =
  | { ok: true; rows: PayrollRow[]; found: string[]; ignored: string[]; dropped: string[]; hasBank: boolean; notes: string[] }
  | { ok: false; problems: string[] };

/** Employee ids as revealBank accepts them (lib/live/hr-bank.ts). */
export const EMPLOYEE_ID = /^[\w-]{1,40}$/;
export const PAYROLL_PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_ROWS = 2000;

const norm = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let r: string[] = [];
  let c = "";
  let q = false;
  const t = String(text || "").replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"') {
        if (t[i + 1] === '"') { c += '"'; i++; } else q = false;
      } else c += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { r.push(c); c = ""; }
    else if (ch === "\n") { r.push(c); rows.push(r); r = []; c = ""; }
    else if (ch !== "\r") c += ch;
  }
  if (c !== "" || r.length) { r.push(c); rows.push(r); }
  return rows;
}

/** "45,000", "Rs 45000", "(1,500)", "-1500", "" -> number; null when it is not a number. Blank is 0. */
export function readAmount(s: string): number | null {
  let t = String(s ?? "").trim();
  if (t === "" || t === "-" || t === "—") return 0;
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  t = t.replace(/^rs\.?\s*/i, "").replace(/pkr/i, "").replace(/,/g, "").trim();
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return neg ? -Math.abs(n) : n;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** "2025-01-07", "07-Jan-2025", "7 January 25" -> "2025-01-07"; anything else (7/1/2025 included: day or month first?) -> null. */
export function readDate(s: string): string | null {
  const t = String(s || "").trim();
  if (!t) return null;
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  let y: number, mo: number, d: number;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else {
    m = t.match(/^(\d{1,2})[\s\-/.]+([a-z]{3,9})[\s\-/.,]+(\d{2}|\d{4})$/i);
    if (!m || !MONTHS[m[2].slice(0, 3).toLowerCase()]) return null;
    d = +m[1];
    mo = MONTHS[m[2].slice(0, 3).toLowerCase()];
    y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  }
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || y < 1950 || y > 2100) return null;
  return dt.toISOString().slice(0, 10);
}

/** Reads the CSV text into payroll rows. Runs in the browser. */
export function readPayrollCsv(text: string): PayrollRead {
  const all = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ""));
  const aliasOf = new Map<string, Column>();
  for (const col of PAYROLL_COLUMNS) for (const a of col.aliases) aliasOf.set(a, col);

  // the heading row: the first of the top 15 rows with an id, a name and a gross heading
  let hi = -1;
  for (let i = 0; i < Math.min(all.length, 15); i++) {
    const keys = new Set(all[i].map((h) => aliasOf.get(norm(h))?.key));
    if (keys.has("id") && keys.has("name") && keys.has("gross")) { hi = i; break; }
  }
  if (hi < 0) {
    return { ok: false, problems: ["No heading row with Employee ID, Name and Gross was found in the first 15 rows. Save the payroll sheet as CSV and check the headings (see the list on this page)."] };
  }

  const at = new Map<keyof PayrollRow, number>();
  const found: string[] = [];
  const ignored: string[] = [];
  const dropped: string[] = [];
  all[hi].forEach((h, i) => {
    const n = norm(h);
    if (!n) return;
    const col = aliasOf.get(n);
    if (DROPPED.test(n)) dropped.push(h.trim());
    else if (col && !at.has(col.key)) { at.set(col.key, i); found.push(col.label); }
    else ignored.push(h.trim());
  });
  const missing = PAYROLL_COLUMNS.filter((c) => c.required && !at.has(c.key)).map((c) => c.label);
  if (missing.length) return { ok: false, problems: [`Missing column: ${missing.join(", ")}.`] };

  const problems: string[] = [];
  const rows: PayrollRow[] = [];
  const seen = new Set<string>();
  let badDates = 0;
  let skipped = 0;
  for (let i = hi + 1; i < all.length; i++) {
    const cells = all[i];
    const cell = (k: keyof PayrollRow) => (at.has(k) ? String(cells[at.get(k)!] ?? "").trim() : "");
    const id = cell("id");
    const name = cell("name").replace(/\s+/g, " ");
    // a total or blank line at the bottom of the sheet
    if (!id && (!name || /total/i.test(name))) { skipped++; continue; }
    const line = `Line ${i + 1}${name ? ` (${name})` : ""}`;
    if (!EMPLOYEE_ID.test(id)) { problems.push(`${line}: the employee ID "${id}" is blank or has characters other than letters, digits, - and _.`); continue; }
    if (seen.has(id)) { problems.push(`${line}: employee ID ${id} is on the file twice.`); continue; }
    seen.add(id);
    if (!name) { problems.push(`${line}: no name.`); continue; }
    const row = { id, name } as PayrollRow;
    for (const col of PAYROLL_COLUMNS) {
      if (col.key === "id" || col.key === "name") continue;
      const raw = cell(col.key);
      if (col.kind === "text") (row as Record<string, unknown>)[col.key] = raw.slice(0, 120);
      else if (col.kind === "date") {
        const d = readDate(raw);
        if (raw && !d) badDates++;
        row.doj = d;
      } else {
        const n = readAmount(raw);
        if (n === null) { problems.push(`${line}: ${col.label} "${raw}" is not a number.`); continue; }
        if ((col.key === "gross" || col.key === "net") && !raw) { problems.push(`${line}: ${col.label} is blank.`); continue; }
        if ((col.key === "leave_balance" || col.key === "leave_entitlement") && !raw) (row as Record<string, unknown>)[col.key] = null;
        else (row as Record<string, unknown>)[col.key] = n;
      }
    }
    row.bank_account = row.bank_account.replace(/\s+/g, "");
    rows.push(row);
  }
  if (!rows.length && !problems.length) problems.push("The file has headings but no staff rows.");
  if (rows.length > MAX_ROWS) problems.push(`The file has ${rows.length} rows; the most is ${MAX_ROWS}.`);
  if (problems.length) return { ok: false, problems: problems.slice(0, 30).concat(problems.length > 30 ? [`and ${problems.length - 30} more`] : []) };

  const notes: string[] = [];
  if (skipped) notes.push(`${skipped} blank or total line${skipped === 1 ? "" : "s"} skipped.`);
  if (badDates) notes.push(`${badDates} joining date${badDates === 1 ? "" : "s"} could not be read (write them as 2025-01-07 or 07-Jan-2025); tenure is blank for ${badDates === 1 ? "that person" : "those people"}.`);
  const hasBank = at.has("bank_account");
  return { ok: true, rows, found, ignored, dropped, hasBank, notes };
}

/** The server's own check of the rows the browser sent: same shapes and limits, nothing extra kept. */
export function checkPayrollRows(input: unknown): { ok: true; rows: PayrollRow[] } | { ok: false; problem: string } {
  if (!Array.isArray(input) || !input.length) return { ok: false, problem: "No staff rows were sent." };
  if (input.length > MAX_ROWS) return { ok: false, problem: "Too many rows." };
  const rows: PayrollRow[] = [];
  const seen = new Set<string>();
  const txt = (v: unknown) => (typeof v === "string" ? v.replace(/[<>]/g, "").trim().slice(0, 120) : "");
  const fin = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return { ok: false, problem: "A row is not readable." };
    const r = raw as Record<string, unknown>;
    const id = txt(r.id);
    if (!EMPLOYEE_ID.test(id) || seen.has(id)) return { ok: false, problem: `Employee ID "${id}" is not valid or is twice.` };
    seen.add(id);
    const name = txt(r.name);
    if (!name) return { ok: false, problem: `Employee ${id} has no name.` };
    const row = { id, name } as PayrollRow;
    for (const col of PAYROLL_COLUMNS) {
      if (col.key === "id" || col.key === "name") continue;
      const v = r[col.key];
      if (col.kind === "text") (row as Record<string, unknown>)[col.key] = txt(v);
      else if (col.kind === "date") row.doj = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
      else if ((col.key === "leave_balance" || col.key === "leave_entitlement") && v == null) (row as Record<string, unknown>)[col.key] = null;
      else {
        const n = fin(v);
        if (n === null) return { ok: false, problem: `Employee ${id}: ${col.label} is not a number.` };
        (row as Record<string, unknown>)[col.key] = n;
      }
    }
    row.bank_account = row.bank_account.replace(/\s+/g, "");
    rows.push(row);
  }
  return { ok: true, rows };
}

const add = (rows: PayrollRow[], k: keyof PayrollRow) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);

/** What the preview shows: totals and counts, never a name with pay or a bank number. */
export function payrollSummary(rows: PayrollRow[], prev: HrSnapshot | null) {
  const before = new Set((prev?.employees || []).map((e) => String(e.id)));
  const now = new Set(rows.map((r) => r.id));
  return {
    headcount: rows.length,
    gross: add(rows, "gross"),
    net: add(rows, "net"),
    deductions: add(rows, "penalty") + add(rows, "advance") + add(rows, "loan"),
    overtime: add(rows, "ot_amount"),
    branches: new Set(rows.map((r) => r.branch).filter(Boolean)).size,
    departments: new Set(rows.map((r) => r.department).filter(Boolean)).size,
    withBank: rows.filter((r) => r.bank_account).length,
    prevPeriod: prev?.meta.latest_period || "",
    joined: prev ? rows.filter((r) => !before.has(r.id)).length : null,
    notOnFile: prev ? [...before].filter((id) => !now.has(id)).length : null,
  };
}

function tenure(doj: string | null, period: string) {
  if (!doj) return null;
  const end = Date.UTC(+period.slice(0, 4), +period.slice(5, 7), 0);
  const years = (end - Date.parse(doj + "T00:00:00Z")) / (365.25 * 86400e3);
  return years >= 0 ? Math.round(years * 10) / 10 : null;
}

function prevPeriodOf(period: string) {
  const y = +period.slice(0, 4);
  const m = +period.slice(5, 7);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/**
 * The stored cycle for `period`: this file's staff and totals, with the 12-cycle trend, branch and department history
 * carried from the cycle before (`prev`). Bank fields are never put in it (they go to app_hr_bank on their own).
 */
export function buildPayrollSnapshot(
  period: string,
  rows: PayrollRow[],
  prev: HrSnapshot | null,
  info: { file: string; by: string; at: Date },
): HrSnapshot {
  const employees: HrEmployee[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    designation: r.designation,
    branch: r.branch,
    department: r.department,
    doj: r.doj,
    tenure_years: tenure(r.doj, period),
    gross: r.gross,
    net: r.net,
    penalty: r.penalty,
    loan: r.loan,
    advance: r.advance,
    ot_hours: r.ot_hours,
    ot_amount: r.ot_amount,
    absent_days: r.absent_days,
    leave_balance: r.leave_balance,
    leave_entitlement: r.leave_entitlement,
    att_days_late: r.att_days_late,
    att_total_late_mins: r.att_total_late_mins,
    category: r.category,
  }));

  const point = {
    period,
    headcount: rows.length,
    gross: add(rows, "gross"),
    net: add(rows, "net"),
    ot_hours: add(rows, "ot_hours"),
    ot_amount: add(rows, "ot_amount"),
    penalty: add(rows, "penalty"),
    loan: add(rows, "loan"),
    advance: add(rows, "advance"),
    absent_days: add(rows, "absent_days"),
  };
  const trend = [...(prev?.monthly_trend || []).filter((m) => m.period !== period && m.period < period), point]
    .sort((a, b) => a.period.localeCompare(b.period))
    .slice(-12);
  const keepPeriods = new Set(trend.map((m) => m.period));

  const byBranch = new Map<string, { headcount: number; gross: number }>();
  const byDept = new Map<string, number>();
  for (const r of rows) {
    const b = r.branch || "Not given";
    const cur = byBranch.get(b) || { headcount: 0, gross: 0 };
    byBranch.set(b, { headcount: cur.headcount + 1, gross: cur.gross + r.gross });
    const d = r.department || "Not given";
    byDept.set(d, (byDept.get(d) || 0) + r.gross);
  }
  const branch_monthly = [
    ...(prev?.branch_monthly || []).filter((x) => x.period !== period && keepPeriods.has(x.period)),
    ...[...byBranch].map(([branch, v]) => ({ period, branch, ...v })),
  ];
  const department_monthly = [
    ...(prev?.department_monthly || []).filter((x) => x.period !== period && keepPeriods.has(x.period)),
    ...[...byDept].map(([department, cost]) => ({ period, department, cost })),
  ];

  const before = trend.find((m) => m.period === prevPeriodOf(period));
  const pkt = new Date(info.at.getTime() + 5 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
  return {
    meta: {
      ...(prev?.meta || {}),
      generated_at: pkt,
      latest_period: period,
      company: prev?.meta.company,
      scope: prev?.meta.scope,
      source: "upload",
      file: info.file.slice(0, 120),
      uploaded_by: info.by,
    } as HrSnapshot["meta"],
    kpi: {
      active_headcount: point.headcount,
      headcount_delta: before ? point.headcount - before.headcount : undefined,
      monthly_gross_pkr: point.gross,
      monthly_net_pkr: point.net,
      // not in a payroll file: left blank, never carried from an older cycle
      ytd_exits: undefined,
      ytd_fnf_paid_pkr: undefined,
      red_flag_count: undefined,
      critical_flags: undefined,
    },
    monthly_trend: trend,
    branch_monthly,
    department_monthly,
    employees,
    // final settlements and exits up to the last cycle that had them (the old file); the page says how far they go
    fnf_monthly: prev?.fnf_monthly || [],
    fnf_recent: prev?.fnf_recent || [],
    red_flags: [],
    salary_outliers: [],
    automation_roadmap: prev?.automation_roadmap || [],
  };
}

/** app_hr_bank rows for the cycle: only rows with an account number. */
export function payrollBankRows(period: string, rows: PayrollRow[]) {
  return rows
    .filter((r) => r.bank_account)
    .map((r) => ({ period, employee_id: r.id, bank_name: r.bank_name, bank_account: r.bank_account, bank_acc_title: r.bank_acc_title }));
}
