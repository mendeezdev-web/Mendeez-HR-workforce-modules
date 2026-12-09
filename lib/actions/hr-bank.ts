"use server";

// Reveal one employee's whole bank account number on /hr. Checks the HR screen and the HR role, and logs who asked
// before the number leaves the server (lib/live/hr-bank.ts revealBank).
import type { HrBankReveal } from "@/lib/types";
import { requireModule } from "@/lib/access";
import { getHr } from "@/lib/live/hr";
import { revealBank } from "@/lib/live/hr-bank";

export async function revealBankAction(employeeId: string): Promise<HrBankReveal> {
  const email = await requireModule("hr");
  const hr = await getHr();
  if (!hr.ok) return { ok: false, error: hr.reason };
  const employee = hr.data.employees.find((e) => String(e.id) === String(employeeId));
  if (!employee) return { ok: false, error: "Unknown employee." };
  return revealBank(email, hr.period, String(employee.id), employee.name);
}
