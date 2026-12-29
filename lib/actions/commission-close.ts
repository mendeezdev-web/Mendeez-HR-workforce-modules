"use server";

import { CASH_FINANCE_ROLES } from "@/lib/constants";
import { redirect } from "next/navigation";
import { person, requireWrite, shopLock } from "@/lib/access";
import { closeRefusal, closeSummary } from "@/lib/commission-close";
import { monthUsable } from "@/lib/cron/promote-month";
import { replayCommissionMonth } from "@/lib/live/commission-feed";
import { readTargetsConfig } from "@/lib/live/targets-config";
import { insertClosedMonth, listClosedMonths } from "@/lib/records/commission-history";
import { pktToday } from "@/lib/services/dates";

/**
 * Closes one finished pay month: works it out one last time from GTech (that month's targets, roster and rates) and
 * stores the final statement. Written once; a closed month is never worked out again. Finance and the admins only.
 */
export async function closeCommissionMonth(formData: FormData) {
  const email = await requireWrite("finance");
  const back = (flag: string): never => redirect(`/outlets/commission?e=${flag}`);
  if (shopLock(email) || !CASH_FINANCE_ROLES.has(person(email)?.role || "")) back("closewho");
  const month = String(formData.get("month") || "").trim();

  const closed = await listClosedMonths();
  if (!closed) back("closetable");
  const targets = (await readTargetsConfig().catch(() => null)) || {};
  const targetMonths = Object.entries((targets.months || {}) as Record<string, { approved?: boolean }>).filter(([, row]) => monthUsable(row)).map(([m]) => m);
  const refusal = closeRefusal(month, pktToday().slice(0, 7), closed!.map((row) => row.month), targetMonths);
  if (refusal) back(`close${refusal}`);

  let saved = false;
  try {
    const { feed, ledger } = await replayCommissionMonth(month);
    const final = `FINAL - all ${feed.days_in_month} days of ${month}`;
    const archive = ((targets.commission_v2 as { archive?: Record<string, unknown> } | undefined)?.archive || {}) as Record<string, unknown>;
    await insertClosedMonth({
      month,
      closed_by: email,
      rates_from: archive[month] ? "archive" : "current",
      summary: closeSummary(feed),
      feed: { ...feed, as_of: final },
      ledger: { ...ledger, as_of: final },
    });
    saved = true;
  } catch (e) {
    console.warn("[commission-close]", month, e instanceof Error ? e.message : e);
  }
  if (!saved) back("closefail");
  redirect(`/outlets/commission?month=${month}&closed=1`);
}
