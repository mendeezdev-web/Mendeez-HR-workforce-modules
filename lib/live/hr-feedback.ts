// HR's feedback about each employee. HR writes it (lib/actions/hr-people.ts addFeedbackAction); only the owner login,
// the CEO, can read it: every read here checks that, so a page that forgets to check still shows nothing to anyone else.
import { HR_FEEDBACK_KEY } from "@/lib/constants";
import type { HrFeedback } from "@/lib/types";
import { person } from "@/lib/access";
import { readAppConfig } from "@/lib/live/app-config";

/** The owner is the CEO: the one login that is not in the users table. */
export function isCeo(email: string): boolean {
  const p = person(email);
  return !!p && p.active && p.role === "owner";
}

/** One person's feedback, newest first. Empty for anyone but the CEO. */
export async function feedbackFor(viewer: string, employeeId: string): Promise<HrFeedback[]> {
  if (!isCeo(viewer)) return [];
  const doc = await readAppConfig<Record<string, HrFeedback[]>>(HR_FEEDBACK_KEY);
  return [...(doc?.[employeeId] || [])].sort((a, b) => b.at.localeCompare(a.at));
}
