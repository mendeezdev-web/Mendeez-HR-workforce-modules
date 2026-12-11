// The form and the CSV file on each HR tab (Workforce, Payroll, Leave and attendance, Red flags, Roadmap): they change
// the cycle HR is showing, one tab's part of it at a time. A whole new month still comes from /hr/upload.
// Pure functions with no Node or server imports: the BROWSER reads the file with readEntryCsv, so a CNIC column (or any
// column the tab does not list) never leaves the computer. The server checks the rows again with checkEntryRows and
// changes the stored cycle with applyEntry.
//
// Rules: a blank box or cell is not a change (the figure stays as it is; write 0 to clear a number). A file is saved
// whole or not at all. Pay changes move the cycle's totals by the difference, so the trend, the branch and department
// tables and the tiles stay in step with the staff rows. Bank details are not taken here.
import { DROPPED, EMPLOYEE_ID, HR_ENTRY, HR_ENTRY_TEXT_MAX, PAYROLL_FILE_MAX_ROWS } from "@/lib/constants";
import type { HrEmployee, HrEntryField, HrEntryRead, HrEntryRow, HrEntryTab, HrSnapshot } from "@/lib/types";
import { parseCsv, readAmount, readDate, tenure } from "@/lib/hr/payroll-file";

const norm = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function isEntryTab(tab: unknown): tab is HrEntryTab {
  return typeof tab === "string" && Object.prototype.hasOwnProperty.call(HR_ENTRY, tab);
}

/** The field a tab's rows are told apart by, so a file cannot carry the same one twice. Red flags have none. */
function keyField(tab: HrEntryTab) {
  return tab === "flags" ? "" : tab === "roadmap" ? "task" : "id";
}

/** One box or cell. Blank is "no change" (value undefined). */
function readCell(f: HrEntryField, raw: string): { value?: string | number } | { problem: string } {
  const t = String(raw ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  if (!t) return {};
  if (f.key === "id" || f.key === "employee_id") {
    return EMPLOYEE_ID.test(t) ? { value: t } : { problem: `${f.label} "${t.slice(0, 40)}" has characters other than letters, digits, - and _.` };
  }
  if (f.kind === "text") return { value: t.slice(0, HR_ENTRY_TEXT_MAX.text) };
  if (f.kind === "long") return { value: t.slice(0, HR_ENTRY_TEXT_MAX.long) };
  if (f.kind === "choice") {
    const hit = (f.options || []).find((o) => o.toLowerCase() === t.toLowerCase());
    return hit ? { value: hit } : { problem: `${f.label} "${t.slice(0, 40)}" is not one of ${(f.options || []).join(", ")}.` };
  }
  if (f.kind === "date") {
    const d = readDate(t);
    return d ? { value: d } : { problem: `${f.label} "${t.slice(0, 40)}" could not be read. Write it as 2025-01-07 or 07-Jan-2025.` };
  }
  const n = readAmount(t);
  if (n === null) return { problem: `${f.label} "${t.slice(0, 40)}" is not a number.` };
  if (f.kind === "count" && n < 0) return { problem: `${f.label} cannot be below 0.` };
  return { value: n };
}

/** One row from boxes or cells (`get` gives the raw text for a field). The same check runs in the browser and on the server. */
export function readEntryRow(tab: HrEntryTab, get: (f: HrEntryField) => string): { ok: true; row: HrEntryRow } | { ok: false; problems: string[] } {
  const row: HrEntryRow = {};
  const problems: string[] = [];
  for (const f of HR_ENTRY[tab].fields) {
    const res = readCell(f, get(f));
    if ("problem" in res) problems.push(res.problem);
    else if (res.value !== undefined) row[f.key] = res.value;
    else if (f.required) problems.push(`${f.label} is blank.`);
  }
  if (problems.length) return { ok: false, problems };
  if ((tab === "payroll" || tab === "leave") && Object.keys(row).length < 2) return { ok: false, problems: ["Nothing to change: fill at least one figure."] };
  return { ok: true, row };
}

/** Reads the CSV text into rows for the tab. Runs in the browser. */
export function readEntryCsv(tab: HrEntryTab, text: string): HrEntryRead {
  const spec = HR_ENTRY[tab];
  const all = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ""));
  const aliasOf = new Map<string, HrEntryField>();
  for (const f of spec.fields) for (const a of f.aliases) aliasOf.set(a, f);
  const required = spec.fields.filter((f) => f.required);

  // the heading row: the first of the top 15 rows with every needed heading
  let hi = -1;
  for (let i = 0; i < Math.min(all.length, 15); i++) {
    const keys = new Set(all[i].map((h) => aliasOf.get(norm(h))?.key));
    if (required.every((f) => keys.has(f.key))) { hi = i; break; }
  }
  if (hi < 0) {
    return { ok: false, problems: [`No heading row with ${required.map((f) => f.label).join(", ")} was found in the first 15 rows. Download the example file to see the headings.`] };
  }

  const at = new Map<string, number>();
  const found: string[] = [];
  const ignored: string[] = [];
  const dropped: string[] = [];
  all[hi].forEach((h, i) => {
    const n = norm(h);
    if (!n) return;
    const f = aliasOf.get(n);
    if (DROPPED.test(n)) dropped.push(h.trim());
    else if (f && !at.has(f.key)) { at.set(f.key, i); found.push(f.label); }
    else ignored.push(h.trim());
  });

  const key = keyField(tab);
  const seen = new Set<string>();
  const problems: string[] = [];
  const rows: HrEntryRow[] = [];
  let skipped = 0;
  for (let i = hi + 1; i < all.length; i++) {
    const cells = all[i];
    const cell = (f: HrEntryField) => (at.has(f.key) ? String(cells[at.get(f.key)!] ?? "") : "");
    // a total line at the bottom of a sheet: nothing in the needed columns
    if (required.every((f) => !cell(f).trim())) { skipped++; continue; }
    const res = readEntryRow(tab, cell);
    if (!res.ok) { for (const p of res.problems) problems.push(`Line ${i + 1}: ${p}`); continue; }
    if (key) {
      const k = String(res.row[key]).toLowerCase();
      if (seen.has(k)) { problems.push(`Line ${i + 1}: "${res.row[key]}" is on the file twice.`); continue; }
      seen.add(k);
    }
    rows.push(res.row);
  }
  if (!rows.length && !problems.length) problems.push("The file has headings but no rows.");
  if (rows.length > PAYROLL_FILE_MAX_ROWS) problems.push(`The file has ${rows.length} rows; the most is ${PAYROLL_FILE_MAX_ROWS}.`);
  if (problems.length) return { ok: false, problems: problems.slice(0, 30).concat(problems.length > 30 ? [`and ${problems.length - 30} more`] : []) };
  return { ok: true, rows, found, ignored, dropped, notes: skipped ? [`${skipped} line${skipped === 1 ? "" : "s"} without ${required.map((f) => f.label).join(" or ")} skipped.`] : [] };
}

/** The server's own check of the rows the browser sent: same rules, nothing extra kept. */
export function checkEntryRows(tab: HrEntryTab, input: unknown): { ok: true; rows: HrEntryRow[] } | { ok: false; problem: string } {
  if (!Array.isArray(input) || !input.length) return { ok: false, problem: "No rows were sent." };
  if (input.length > PAYROLL_FILE_MAX_ROWS) return { ok: false, problem: "Too many rows." };
  const key = keyField(tab);
  const seen = new Set<string>();
  const rows: HrEntryRow[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return { ok: false, problem: "A row is not readable." };
    const r = raw as Record<string, unknown>;
    const res = readEntryRow(tab, (f) => {
      const v = r[f.key];
      return typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "";
    });
    if (!res.ok) return { ok: false, problem: `Row ${rows.length + 1}: ${res.problems[0]}` };
    if (key) {
      const k = String(res.row[key]).toLowerCase();
      if (seen.has(k)) return { ok: false, problem: `"${res.row[key]}" is sent twice.` };
      seen.add(k);
    }
    rows.push(res.row);
  }
  return { ok: true, rows };
}

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** The example file a tab offers: its headings and a few made-up rows. */
export function entryExampleCsv(tab: HrEntryTab) {
  const spec = HR_ENTRY[tab];
  return [spec.fields.map((f) => f.label), ...spec.example].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

// ---- changing the stored cycle ----

const SUMMED = ["gross", "net", "ot_hours", "ot_amount", "penalty", "loan", "advance", "absent_days"] as const;

type Sums = Record<(typeof SUMMED)[number], number> & { headcount: number; branch: Map<string, { headcount: number; gross: number }>; dept: Map<string, number> };

function sumsOf(list: HrEmployee[]): Sums {
  const s = { headcount: list.length, branch: new Map(), dept: new Map() } as Sums;
  for (const k of SUMMED) s[k] = 0;
  for (const e of list) {
    for (const k of SUMMED) s[k] += Number(e[k]) || 0;
    const b = e.branch || "Not given";
    const cur = s.branch.get(b) || { headcount: 0, gross: 0 };
    s.branch.set(b, { headcount: cur.headcount + 1, gross: cur.gross + (Number(e.gross) || 0) });
    const d = e.department || "Not given";
    s.dept.set(d, (s.dept.get(d) || 0) + (Number(e.gross) || 0));
  }
  return s;
}

/**
 * Moves the cycle's totals by the difference between the staff rows before (`a`) and after (`b`) a change. By the
 * difference, not recomputed: a cycle imported from the old page may total a department in its own way, and a change
 * to one person must not rewrite what was stored for everyone else.
 */
function retotal(doc: HrSnapshot, period: string, a: Sums, b: Sums) {
  const dh = b.headcount - a.headcount;
  const point = doc.monthly_trend.find((m) => m.period === period);
  if (point) {
    point.headcount += dh;
    for (const k of SUMMED) point[k] = (Number(point[k]) || 0) + b[k] - a[k];
  } else {
    doc.monthly_trend.push({ period, headcount: b.headcount, gross: b.gross, net: b.net, ot_hours: b.ot_hours, ot_amount: b.ot_amount, penalty: b.penalty, loan: b.loan, advance: b.advance, absent_days: b.absent_days });
    doc.monthly_trend.sort((x, y) => x.period.localeCompare(y.period));
  }
  const k = doc.kpi;
  k.active_headcount = k.active_headcount == null ? b.headcount : k.active_headcount + dh;
  if (k.headcount_delta != null) k.headcount_delta += dh;
  k.monthly_gross_pkr = k.monthly_gross_pkr == null ? b.gross : k.monthly_gross_pkr + b.gross - a.gross;
  k.monthly_net_pkr = k.monthly_net_pkr == null ? b.net : k.monthly_net_pkr + b.net - a.net;

  for (const name of new Set([...a.branch.keys(), ...b.branch.keys()])) {
    const x = a.branch.get(name) || { headcount: 0, gross: 0 };
    const y = b.branch.get(name) || { headcount: 0, gross: 0 };
    if (x.headcount === y.headcount && x.gross === y.gross) continue;
    const row = doc.branch_monthly.find((r) => r.period === period && r.branch === name);
    if (row) {
      row.headcount += y.headcount - x.headcount;
      row.gross += y.gross - x.gross;
    } else if (y.headcount) doc.branch_monthly.push({ period, branch: name, ...y });
  }
  doc.branch_monthly = doc.branch_monthly.filter((r) => r.period !== period || r.headcount > 0 || Math.abs(r.gross) >= 0.5);

  for (const name of new Set([...a.dept.keys(), ...b.dept.keys()])) {
    const x = a.dept.get(name) || 0;
    const y = b.dept.get(name) || 0;
    if (x === y) continue;
    const row = doc.department_monthly.find((r) => r.period === period && r.department === name);
    if (row) row.cost += y - x;
    else if (b.dept.has(name)) doc.department_monthly.push({ period, department: name, cost: y });
  }
  doc.department_monthly = doc.department_monthly.filter((r) => r.period !== period || b.dept.has(r.department) || Math.abs(r.cost) >= 0.5);
}

const WORKFORCE_TEXT = ["name", "designation", "branch", "department", "category"] as const;
const PAY_FIELDS = ["gross", "net", "ot_hours", "ot_amount", "penalty", "advance", "loan", "absent_days"] as const;
const LEAVE_FIELDS = ["leave_balance", "leave_entitlement", "att_days_late", "att_total_late_mins"] as const;

/**
 * The cycle with the tab's rows applied, or the first problems that stop it (nothing is changed then). `replace` is for
 * the list tabs only (red flags, roadmap): the rows become the whole list instead of being added to it.
 */
export function applyEntry(
  stored: HrSnapshot,
  period: string,
  tab: HrEntryTab,
  rows: HrEntryRow[],
  replace: boolean,
  info: { by: string; at: Date },
): { ok: true; doc: HrSnapshot; added: number; updated: number } | { ok: false; problem: string } {
  const doc: HrSnapshot = structuredClone(stored);
  doc.employees ||= [];
  doc.monthly_trend ||= [];
  doc.branch_monthly ||= [];
  doc.department_monthly ||= [];
  doc.red_flags ||= [];
  doc.automation_roadmap ||= [];
  doc.kpi ||= {};
  const byId = new Map(doc.employees.map((e) => [String(e.id), e]));
  const problems: string[] = [];
  let added = 0;
  let updated = 0;

  if (tab === "workforce" || tab === "payroll" || tab === "leave") {
    const before = sumsOf(doc.employees);
    const unknown: string[] = [];
    for (const r of rows) {
      const id = String(r.id);
      const e = byId.get(id);
      if (tab === "workforce") {
        const doj = typeof r.doj === "string" ? r.doj : null;
        if (e) {
          if (Object.keys(r).length < 2) { problems.push(`Employee ${id}: nothing to change.`); continue; }
          for (const k of WORKFORCE_TEXT) if (typeof r[k] === "string") e[k] = r[k] as string;
          if (doj) { e.doj = doj; e.tenure_years = tenure(doj, period); }
          updated++;
        } else {
          if (typeof r.name !== "string") { problems.push(`Employee ${id} is not on the staff list: give a Name to add them.`); continue; }
          const text = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : "");
          const person: HrEmployee = {
            id, name: r.name, designation: text("designation"), branch: text("branch"), department: text("department"), category: text("category"),
            doj, tenure_years: tenure(doj, period),
            gross: 0, net: 0, penalty: 0, loan: 0, advance: 0, ot_hours: 0, ot_amount: 0, absent_days: 0,
            leave_balance: null, leave_entitlement: null, att_days_late: 0, att_total_late_mins: 0,
          };
          doc.employees.push(person);
          byId.set(id, person);
          added++;
        }
      } else {
        if (!e) { unknown.push(id); continue; }
        for (const k of tab === "payroll" ? PAY_FIELDS : LEAVE_FIELDS) if (typeof r[k] === "number") (e as Record<string, unknown>)[k] = r[k];
        updated++;
      }
    }
    if (unknown.length) {
      problems.push(`Not on the staff list: ${unknown.slice(0, 10).join(", ")}${unknown.length > 10 ? ` and ${unknown.length - 10} more` : ""}. Add them on the Workforce tab first.`);
    }
    if (!problems.length && tab !== "leave") retotal(doc, period, before, sumsOf(doc.employees));
  } else if (tab === "flags") {
    const list = replace ? [] : doc.red_flags;
    let next = list.reduce((m, f) => Math.max(m, Number(f.flag_id) || 0), 0) + 1;
    for (const r of rows) {
      const id = typeof r.employee_id === "string" ? r.employee_id : null;
      const e = id ? byId.get(id) : undefined;
      const name = typeof r.name === "string" ? r.name : e?.name || "";
      if (!name) { problems.push(id ? `Employee ${id} is not on the staff list: give a Name for the flag "${r.flag_name}".` : `The flag "${r.flag_name}" needs a Name or an Employee ID from the staff list.`); continue; }
      list.push({
        flag_id: next++,
        flag_name: String(r.flag_name),
        employee_id: id,
        name,
        branch: typeof r.branch === "string" ? r.branch : e?.branch || null,
        evidence: String(r.evidence),
        severity: String(r.severity),
        recommended_action: typeof r.recommended_action === "string" ? r.recommended_action : "",
      });
      added++;
    }
    doc.red_flags = list;
    doc.kpi.red_flag_count = list.length;
    doc.kpi.critical_flags = list.filter((f) => f.severity === "Critical").length;
  } else {
    const list = replace ? [] : doc.automation_roadmap;
    for (const r of rows) {
      const task = String(r.task);
      const cur = list.find((x) => norm(x.task) === norm(task));
      const text = (k: string, was: string) => (typeof r[k] === "string" ? (r[k] as string) : was);
      if (cur) {
        if (Object.keys(r).length < 2) { problems.push(`"${task}" is already on the roadmap: fill a column to change it.`); continue; }
        cur.v1 = text("v1", cur.v1);
        cur.v2 = text("v2", cur.v2);
        cur.v3 = text("v3", cur.v3);
        updated++;
      } else {
        list.push({ task, v1: text("v1", ""), v2: text("v2", ""), v3: text("v3", "") });
        added++;
      }
    }
    doc.automation_roadmap = list;
  }

  if (problems.length) return { ok: false, problem: problems.slice(0, 8).join(" ") + (problems.length > 8 ? ` And ${problems.length - 8} more.` : "") };
  doc.meta = { ...(doc.meta || {}), edited_at: new Date(info.at.getTime() + 5 * 3600e3).toISOString().slice(0, 16).replace("T", " "), edited_by: info.by };
  return { ok: true, doc, added, updated };
}
