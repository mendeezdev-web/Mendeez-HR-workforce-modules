"use server";

// The form and the CSV file on each HR tab (components/hr/tab-entry.tsx) save here: one row from the form, or the rows
// the browser read from the file (lib/hr/tab-entry.ts readEntryCsv). They change the cycle HR is showing. A whole new
// month, and bank details, still go through /hr/upload (lib/actions/hr-upload.ts).
//
// Who: the people who may see per-person pay on /hr (hr, owner, techmaster: hrFullAccess), the same as the upload.
import { PAYROLL_PERIOD } from "@/lib/constants";
import type { HrEntrySave, HrRow } from "@/lib/types";
import { person, requireModule } from "@/lib/access";
import { dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { applyEntry, checkEntryRows, isEntryTab } from "@/lib/hr/tab-entry";
import { forgetHr, hrFullAccess } from "@/lib/live/hr";
import { hrRecords } from "@/lib/live/hr-changes";
import { userMessage } from "@/lib/services/errors";

/**
 * `period` is the cycle the page was showing when the form was opened. If a newer month has been uploaded since, nothing
 * is saved: the rows were meant for the month on screen, not for the new one.
 */
export async function saveHrEntry(tab: unknown, period: string, rows: unknown, replace: boolean): Promise<HrEntrySave> {
  const email = await requireModule("hr");
  if (!hrFullAccess(email)) return { ok: false, error: "Changing HR figures is for HR only." };
  if (!isEntryTab(tab) || !PAYROLL_PERIOD.test(String(period))) return { ok: false, error: "Reload the page and try again." };
  const checked = checkEntryRows(tab, rows);
  if (!checked.ok) return { ok: false, error: checked.problem };

  try {
    // The form could change HR's own pay with nobody else looking. Flags and the roadmap hold no pay.
    if (tab === "workforce" || tab === "payroll" || tab === "leave") {
      const { ids } = await hrRecords();
      const own = checked.rows.find((r) => ids.has(String(r.id ?? "").trim()));
      if (own) return { ok: false, error: `Employee ${own.id} is HR's own record, so nothing was saved. Add a pay item instead (it goes to Ata and finance), or take that row out.` };
    }
    const [row] = await dbSelect<HrRow>("app_hr_payroll", "select=period,doc&order=period.desc&limit=1");
    if (!row) return { ok: false, error: "No payroll month is saved yet. Upload the month's payroll first." };
    if (row.period !== period) return { ok: false, error: `HR now shows ${row.period}, not ${period}. Reload the page, then save again.` };
    const res = applyEntry(row.doc, period, tab, checked.rows, tab === "flags" || tab === "roadmap" ? !!replace : false, {
      by: person(email)?.name || email,
      at: new Date(),
    });
    if (!res.ok) return { ok: false, error: res.problem };
    const saved = await dbUpdate("app_hr_payroll", `period=${eq(period)}`, { doc: res.doc });
    if (!saved.length) return { ok: false, error: "Nothing was saved: the month was not found. Reload the page and try again." };
    forgetHr();
    return { ok: true, added: res.added, updated: res.updated, period };
  } catch (e) {
    console.error("hr-entry: save failed:", e instanceof Error ? e.message : e);
    return { ok: false, error: `Not saved. Try again in a minute. (${userMessage(e, "", 160)})` };
  }
}
