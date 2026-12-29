// Who works in the product uploader. It sits under E-com support, but the creative role prepares products there too, so
// it has its own check instead of the whole E-com support screen (orders and couriers stay closed to that role).
import { PRODUCT_CHECKS, UPLOADER_ROLES } from "@/lib/constants";
import type { ProductCheck } from "@/lib/types";
import { redirect } from "next/navigation";
import { canOpen, homeFor, person } from "@/lib/access";
import { holdsPower, isCeoApprover } from "@/lib/powers";
import { requireUser } from "@/lib/session";

export function canUseUploader(email: string): boolean {
  return canOpen(email, "ecom-ops") || (canOpen(email, "creative") && UPLOADER_ROLES.has(person(email)?.role || ""));
}

/** The guard of the uploader page and its actions. */
export async function requireUploader(): Promise<string> {
  const email = await requireUser({ module: "ecom-ops" });
  if (!canUseUploader(email)) redirect(homeFor(email));
  return email;
}

/** Sends a batch back, rejects it, or teaches the checker: the product approver, and Ata. */
export const mayJudgeProducts = (email: string) => holdsPower(email, "product_approver") || isCeoApprover(email);

export const allChecked = (checks: string[]) => (Object.keys(PRODUCT_CHECKS) as ProductCheck[]).every((c) => checks.includes(c));
