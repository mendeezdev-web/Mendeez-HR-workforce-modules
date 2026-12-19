// Staff bank details (bank name, account number, account title) for the payroll cycle, from app_hr_bank: copied once
// from the old HR page, kept apart from the payroll snapshot (app_hr_payroll). Server-only.
//
// Only the HR role sees them: not the owner, not the tech master, not head office. Every other login gets nothing,
// and the table is never read for them. The page gets the bank name and the last four digits only; the whole number
// and the account title come one at a time from revealBank, which first writes who asked to app_hr_bank_reveals.
// If that log line cannot be written, the number is not given.
import { PERIOD } from "@/lib/constants";
import type { HrBankMasked, HrBankReveal, HrBankRevealLog, HrBankRow } from "@/lib/types";
import { person } from "@/lib/access";
import { dbInsert, dbSelect } from "@/lib/api/db";
import { openField } from "@/lib/services/field-crypto";

/** True when this login may see staff bank details: an active user with the HR role, nobody else. */
export function hrBankAccess(email: string) {
  const me = person(email);
  return !!me && me.active && me.role === "hr";
}

/** Masked bank details by employee id for the cycle, or null when this login may not see them or they cannot be read. */
export async function getHrBank(email: string, period: string): Promise<Map<string, HrBankMasked> | null> {
  if (!hrBankAccess(email) || !PERIOD.test(period)) return null;
  try {
    const rows = await dbSelect<HrBankRow>("app_hr_bank", `select=employee_id,bank_name,bank_account&period=eq.${period}&order=employee_id.asc`);
    // A sealed account number (lib/services/field-crypto.ts) is opened here, on the server, to take the last four digits.
    return new Map(
      rows.map((r) => {
        const account = openField(r.bank_account) ?? "";
        return [r.employee_id, { bank_name: r.bank_name, last4: account.slice(-4), has_account: !!r.bank_account }];
      }),
    );
  } catch {
    return null;
  }
}

/** One employee's whole account number and title, after logging who asked. */
export async function revealBank(email: string, period: string, employeeId: string, employeeName: string): Promise<HrBankReveal> {
  if (!hrBankAccess(email)) return { ok: false, error: "Bank details are for the HR role only." };
  if (!PERIOD.test(period) || !/^[\w-]{1,40}$/.test(employeeId)) return { ok: false, error: "Unknown employee." };
  try {
    const [row] = await dbSelect<HrBankRow>(
      "app_hr_bank",
      `select=employee_id,bank_account,bank_acc_title&period=eq.${period}&employee_id=eq.${encodeURIComponent(employeeId)}&limit=1`,
    );
    if (!row) return { ok: false, error: "No bank details for this employee." };
    await dbInsert("app_hr_bank_reveals", [
      {
        revealed_by: email,
        revealed_by_name: person(email)?.name || "",
        period,
        employee_id: employeeId,
        employee_name: employeeName.slice(0, 120),
      },
    ]);
    const account = openField(row.bank_account);
    if (account === null) return { ok: false, error: "The account number is sealed and could not be opened: check FIELD_ENCRYPTION_KEY." };
    return { ok: true, account, title: row.bank_acc_title };
  } catch {
    return { ok: false, error: "Could not record the reveal, so the number is not shown. Try again in a minute." };
  }
}

/** The latest reveals, newest first, for the HR role and the people who may see per-person pay. Never the numbers. */
export async function recentBankReveals(limit = 20): Promise<HrBankRevealLog[] | null> {
  try {
    return await dbSelect<HrBankRevealLog>(
      "app_hr_bank_reveals",
      `select=revealed_at,revealed_by,revealed_by_name,employee_id,employee_name&order=revealed_at.desc,id.desc&limit=${limit}`,
    );
  } catch {
    return null;
  }
}
