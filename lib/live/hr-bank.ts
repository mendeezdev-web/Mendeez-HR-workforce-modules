// Staff bank details (bank name, account number, account title) for the payroll cycle, from app_hr_bank: copied once
// from the old HR page, kept apart from the payroll snapshot (app_hr_payroll). Server-only.
//
// Only the HR role sees them: not the owner, not the tech master, not head office. Every other login gets nothing,
// and the table is never read for them.
import { person } from "@/lib/access";
import { dbSelect } from "@/lib/api/db";

export type HrBank = { bank_name: string; bank_account: string; bank_acc_title: string };

/** True when this login may see staff bank details: an active user with the HR role, nobody else. */
export function hrBankAccess(email: string) {
  const me = person(email);
  return !!me && me.active && me.role === "hr";
}

/** Bank details by employee id for the cycle, or null when this login may not see them or they cannot be read. */
export async function getHrBank(email: string, period: string): Promise<Map<string, HrBank> | null> {
  if (!hrBankAccess(email) || !/^\d{4}-\d{2}$/.test(period)) return null;
  try {
    const rows = await dbSelect<HrBank & { employee_id: string }>(
      "app_hr_bank",
      `select=employee_id,bank_name,bank_account,bank_acc_title&period=eq.${period}&order=employee_id.asc`,
    );
    return new Map(rows.map(({ employee_id, ...bank }) => [employee_id, bank]));
  } catch {
    return null;
  }
}
