// The staff HR has marked as left the company (bug doc tab 70). The payroll file has no exits, and each month's upload
// replaces the cycle, so leavers are kept in their own app_config document (HR_LEAVERS_KEY), across months. Each row
// keeps a copy of the person's payroll record from when they were marked, so their record stays on /hr after they drop
// off the file. Marking someone as left takes them off the Workforce list only; the payroll totals stay as the file has them.
import { HR_LEAVERS_KEY } from "@/lib/constants";
import type { HrLeavers } from "@/lib/types";
import { readAppConfig } from "@/lib/live/app-config";

/** The leavers by employee id. Empty when none are saved or the document cannot be read (logged in readAppConfig). */
export async function getHrLeavers(): Promise<HrLeavers> {
  const doc = await readAppConfig<HrLeavers>(HR_LEAVERS_KEY);
  return { rows: doc?.rows && typeof doc.rows === "object" ? doc.rows : {} };
}
