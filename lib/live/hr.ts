// HR: the payroll snapshot the old HR Command Centre showed (hr/index.html in the legacy app, the Apr-26 cycle and 12
// months of trend built from Navaid's payroll Excel). There is still no live HR or TimeTrax connection: the Apr-26
// snapshot was imported once from the old app into app_hr_payroll, and each later cycle is uploaded by HR on /hr/upload
// (lib/hr/payroll-file.ts builds it from the payroll CSV).
//
// Bank name, bank account and account title are not in this snapshot: they are in app_hr_bank, HR role only
// (lib/live/hr-bank.ts). CNIC was never in it.
// Per-person pay (names with gross, net, deductions, exits, red flags) is only for the people the legacy page was for:
// the HR role (Navaid), the owner and the tech master (see hrFullAccess), and to read only, finance (hrPayReader).
// Anyone else with the HR screen sees company totals only.
import { BANKISH, CACHE_KEY, FULL, HR_TABS } from "@/lib/constants";
import type { HrEmployee, HrRead, HrRow, HrSnapshot, Tab } from "@/lib/types";
import { person } from "@/lib/access";
import { DbError, dbSelect } from "@/lib/api/db";
import { cached, invalidate } from "@/lib/services/cache";
import { isPayApprover } from "@/lib/hr/pay-control";
import { holdsPower, isCeoApprover } from "@/lib/powers";
import { userMessage } from "@/lib/services/errors";

/** True when this login may see per-person pay on /hr. */
export function hrFullAccess(email: string) {
  const me = person(email);
  return !!me && me.active && FULL.has(me.role);
}

/**
 * True when this login may read per-person pay on /hr and change nothing: the finance role, and Ata and the finance head,
 * who approve pay changes. They see the payroll, the pay items and the approvals; no bank details, leave, files or feedback.
 */
export function hrPayReader(email: string) {
  const me = person(email);
  return !!me && me.active && !me.shop && !hrFullAccess(email) && (me.role === "finance" || isPayApprover(email));
}

/** Who answers for a check-in phone: HR, the systems coordinator (by name) and Ata. Not the tech master, who approves nothing. */
export function approvesPhones(email: string) {
  const me = person(email);
  return !!me && me.active && (me.role === "hr" || holdsPower(email, "phone_approver") || isCeoApprover(email));
}

/** The HR tabs this login opens; /hr draws no other. Everyone with the HR screen gets the overview, with company totals. */
export function hrTabsFor(email: string): Set<Tab> {
  if (hrFullAccess(email)) return new Set(HR_TABS.map((t) => t.key));
  return new Set<Tab>(["overview", ...(hrPayReader(email) ? (["payroll", "payitems", "changes"] as const) : []), ...(approvesPhones(email) ? (["phones"] as const) : [])]);
}

/** Drop the cached cycle after an upload, so /hr shows the new one at once. */
export function forgetHr() {
  invalidate(CACHE_KEY);
}

/** Every stored cycle, newest first (period and when it was stored only). Throws when the table cannot be read. */
export async function listHrCycles(): Promise<{ period: string; source: string; imported_at: string }[]> {
  return dbSelect("app_hr_payroll", "select=period,source,imported_at&order=period.desc&limit=240");
}

/** The latest stored cycle before `period` (what an upload for `period` carries its trend from), or null. Throws on a read failure. */
export async function hrCycleBefore(period: string): Promise<HrSnapshot | null> {
  const rows = await dbSelect<HrRow>("app_hr_payroll", `select=period,doc&period=lt.${encodeURIComponent(period)}&order=period.desc&limit=1`);
  return rows[0]?.doc || null;
}

/** The latest imported payroll cycle. Never throws: a missing table or row comes back as a reason the page shows. */
export async function getHr(): Promise<HrRead> {
  try {
    const rows = await cached(CACHE_KEY, 600, () => dbSelect<HrRow>("app_hr_payroll", "select=period,doc,source,imported_at&order=period.desc&limit=1"));
    const row = rows[0];
    if (!row) return { ok: false, reason: "No payroll cycle is saved yet. HR can upload the month's payroll file on HR > Upload payroll." };
    const doc = row.doc;
    // belt and braces: even if a bank field were ever stored, it is not passed on
    const employees = (doc.employees || []).map((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !BANKISH.test(k))) as HrEmployee);
    return { ok: true, period: row.period, source: row.source, importedAt: String(row.imported_at || "").slice(0, 10), data: { ...doc, employees } };
  } catch (e) {
    if (e instanceof DbError && /\(404\)/.test(e.message)) {
      return { ok: false, reason: "The HR table is not set up in the database yet, so the payroll snapshot is not imported." };
    }
    const detail = userMessage(e, "", 200);
    console.error("hr: payroll read failed:", detail);
    return { ok: false, reason: `The payroll could not be read right now. Reload in a minute.${detail ? ` (${detail})` : ""}` };
  }
}
