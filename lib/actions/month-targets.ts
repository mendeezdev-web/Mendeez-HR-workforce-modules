"use server";

import { MONTH_TARGETS_PAGE } from "@/lib/constants";
import type { TargetsDoc } from "@/lib/types";
import { redirect } from "next/navigation";
import { canOpen, person } from "@/lib/access";
import { isCeoApprover } from "@/lib/powers";
import { requireUser } from "@/lib/session";
import { scopedCodes } from "@/lib/access-shops";
import { readAppConfigRow } from "@/lib/live/app-config";
import { writeMonthTargets } from "@/lib/live/month-targets-write";
import { pakistanNow } from "@/lib/cron/promote-month";
import { canSetMonthTargets, monthTargetsWindow } from "@/lib/month-targets";

function back(month: string, flag: string): never {
  redirect(`${MONTH_TARGETS_PAGE}?month=${encodeURIComponent(month)}&e=${encodeURIComponent(flag)}`);
}

function whole(value: FormDataEntryValue | null): number | null | "bad" {
  const text = String(value ?? "").replace(/[,\s]/g, "");
  if (!text) return null;
  if (!/^\d{1,12}$/.test(text)) return "bad";
  return Number(text);
}

/**
 * Sets the shop targets (and the e-com target) for the current month or a coming month, typed on the targets screen.
 * Head office only: the CEO module, or a retail login that is not limited to some shops. Only Ata's numbers become the
 * month's targets, in the same document the CEO's approval writes, so My Outlet, the roster split and commission all
 * read them. Anyone else's, a tech login's too, wait as a proposal with a reason until Ata approves them. A blank
 * shop keeps the target it already has. Each shop's target is split equally over the sellers on that month's roster.
 */
export async function saveMonthTargets(formData: FormData) {
  const email = await requireUser({ module: "retail" });
  const month = String(formData.get("month") ?? "");
  const ceo = canOpen(email, "ceo");
  const allowed = canSetMonthTargets(ceo, person(email)?.role, await scopedCodes(email));
  if (!allowed) redirect(MONTH_TARGETS_PAGE);
  const now = pakistanNow(new Date());
  if (!monthTargetsWindow(now.month).includes(month)) back(now.month, "month");

  const row = await readAppConfigRow<TargetsDoc>("targets").catch(() => null);
  if (!row) back(month, "read");
  const stores: Record<string, number> = {};
  for (const code of Object.keys(row.value.store_map ?? {})) {
    const value = whole(formData.get(`store.${code}`));
    if (value === "bad") back(month, `amount:${code}`);
    if (value != null && value > 0) stores[code] = value;
  }
  const ecomValue = whole(formData.get("ecom"));
  if (ecomValue === "bad") back(month, "ecom");

  const result = await writeMonthTargets({ email, month, stores, ecom: ecomValue, note: String(formData.get("note") ?? ""), screen: "month-targets", approver: isCeoApprover(email) });
  if (result !== "ok" && result !== "proposed") back(month, result);
  redirect(`${MONTH_TARGETS_PAGE}?month=${encodeURIComponent(month)}&ok=${result === "ok" ? "1" : "proposed"}`);
}
