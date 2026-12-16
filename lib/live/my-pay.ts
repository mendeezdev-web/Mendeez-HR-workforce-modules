// One person's own pay and leave, for My profile: their row in the last few payroll cycles (app_hr_payroll), found
// by the HR employee ID linked to their login (Users > Staff logins). A person only ever gets their own rows.
// Bank details are never in these cycles (see lib/live/hr.ts). Server-only.
import { BANKISH } from "@/lib/constants";
import type { HrEmployee } from "@/lib/types";
import { dbSelect } from "@/lib/api/db";
import { cached } from "@/lib/services/cache";

const CYCLES = 6;

type CycleRow = { period: string; employees: HrEmployee[] | null };

async function lastCycles(): Promise<CycleRow[]> {
  return cached("hr:my-pay:v1", 600, () =>
    dbSelect<CycleRow>("app_hr_payroll", `select=period,employees:doc->employees&order=period.desc&limit=${CYCLES}`),
  );
}

export type MyPay = { ok: true; rows: { period: string; e: HrEmployee }[] } | { ok: false; reason: string };

/** This employee's rows, newest cycle first. Empty rows when the ID is not in any of the last cycles. */
export async function myPay(employeeId: string): Promise<MyPay> {
  const id = employeeId.trim();
  if (!id) return { ok: false, reason: "HR has not linked your login to your employee record yet." };
  try {
    const cycles = await lastCycles();
    const rows = cycles.flatMap((c) => {
      const e = (c.employees || []).find((x) => String(x.id).trim() === id);
      if (!e) return [];
      const clean = Object.fromEntries(Object.entries(e).filter(([k]) => !BANKISH.test(k))) as HrEmployee;
      return [{ period: c.period, e: clean }];
    });
    return { ok: true, rows };
  } catch {
    return { ok: false, reason: "The payroll could not be read right now. Reload in a minute." };
  }
}
