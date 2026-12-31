"use server";

import { BOARD_PLAN_KEY, BOARD_PLAN_PAGE } from "@/lib/constants";
import type { BoardPlan } from "@/lib/types";
import { redirect } from "next/navigation";
import { requireFinanceWrite } from "@/lib/access";
import { pakistanNow } from "@/lib/cron/promote-month";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { holdsPower } from "@/lib/powers";
import { applyBoardTotals } from "@/lib/projection/board";

const back = (flag: string): never => redirect(`${BOARD_PLAN_PAGE}?${flag}`);

// Saves the company total of the coming months. The finance head only (POWERS.finance_head). It has its own document, so
// no target, pay or job changes: Ata still types and approves the shop targets.
export async function saveBoardPlan(formData: FormData) {
  const email = await requireFinanceWrite();
  if (!holdsPower(email, "finance_head")) back("e=who");
  const typed: Record<string, string> = {};
  for (const [name, value] of formData.entries()) if (name.startsWith("total.")) typed[name.slice(6)] = String(value);

  let error = "";
  try {
    const row = await readAppConfigRow<BoardPlan>(BOARD_PLAN_KEY);
    const next = applyBoardTotals(row?.value ?? null, typed, email, pakistanNow(new Date()));
    if ((row?.updated_at ?? "") !== String(formData.get("seen") ?? "")) error = "changed";
    else if (typeof next === "string") error = next;
    else if (!(await writeAppConfigIf(BOARD_PLAN_KEY, next, email, row?.updated_at ?? null))) error = "changed";
    else await recordConfigChange({ key: BOARD_PLAN_KEY, by: email, screen: "finance/company-target", before: row?.value ?? null, after: next });
  } catch {
    error = "save";
  }
  back(error ? `e=${encodeURIComponent(error)}` : "ok=1");
}
