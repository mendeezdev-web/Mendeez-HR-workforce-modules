"use server";

import { CASH_FINANCE_ROLES } from "@/lib/constants";
import { redirect } from "next/navigation";
import { person, requireWrite, shopLock } from "@/lib/access";
import { closeRefusal, closeSummary, payChanges, recloseRefusal } from "@/lib/commission-close";
import { monthUsable } from "@/lib/cron/promote-month";
import { replayCommissionMonth } from "@/lib/live/commission-feed";
import { readTargetsConfig } from "@/lib/live/targets-config";
import { getClosedMonth, insertClosedMonth, listClosedMonths, replaceClosedMonth } from "@/lib/records/commission-history";
import { pktToday } from "@/lib/services/dates";
import type { ClosedMonth } from "@/lib/types";

/** Finance and the owner close a pay month. */
async function closer() {
  const email = await requireWrite("finance");
  if (shopLock(email) || !CASH_FINANCE_ROLES.has(person(email)?.role || "")) redirect("/outlets/commission?e=closewho");
  return email;
}

/** The month worked out one last time from GTech: that month's targets, roster and rates. */
async function statement(month: string, email: string, targets: Record<string, unknown>): Promise<Omit<ClosedMonth, "closed_at">> {
  const { feed, ledger } = await replayCommissionMonth(month);
  const final = `FINAL - all ${feed.days_in_month} days of ${month}`;
  const archive = ((targets.commission_v2 as { archive?: Record<string, unknown> } | undefined)?.archive || {}) as Record<string, unknown>;
  return { month, closed_by: email, rates_from: archive[month] ? "archive" : "current", summary: closeSummary(feed), feed: { ...feed, as_of: final }, ledger: { ...ledger, as_of: final } };
}

/** Closes one finished pay month, from the 2nd of the next one, and stores its final statement. */
export async function closeCommissionMonth(formData: FormData) {
  const email = await closer();
  const back = (flag: string): never => redirect(`/outlets/commission?e=${flag}`);
  const month = String(formData.get("month") || "").trim();

  const closed = await listClosedMonths();
  if (!closed) back("closetable");
  const targets = (await readTargetsConfig().catch(() => null)) || {};
  const targetMonths = Object.entries((targets.months || {}) as Record<string, { approved?: boolean }>).filter(([, row]) => monthUsable(row)).map(([m]) => m);
  const refusal = closeRefusal(month, pktToday(), closed!.map((row) => row.month), targetMonths);
  if (refusal) back(`close${refusal}`);

  let saved = false;
  try {
    await insertClosedMonth(await statement(month, email, targets));
    saved = true;
  } catch (e) {
    console.warn("[commission-close]", month, e instanceof Error ? e.message : e);
  }
  if (!saved) back("closefail");
  redirect(`/outlets/commission?month=${month}&closed=1`);
}

/**
 * Closes the newest closed month again, for a roster or a bill that was put right after the close. The statement it
 * replaces is kept with who did it and why. When nobody's pay changes, nothing is stored.
 */
export async function recloseCommissionMonth(formData: FormData) {
  const email = await closer();
  const month = String(formData.get("month") || "").trim();
  const reason = String(formData.get("reason") || "").replace(/[<>]/g, "").trim().slice(0, 300);
  const back = (flag: string): never => redirect(`/outlets/commission?${/^\d{4}-\d{2}$/.test(month) ? `month=${month}&` : ""}e=${flag}`);

  const closed = await listClosedMonths();
  if (!closed) back("closetable");
  const refusal = recloseRefusal(month, closed!.map((row) => row.month), reason);
  if (refusal) back(`reclose${refusal}`);

  let result = "reclosefail";
  try {
    const held = await getClosedMonth(month);
    const targets = (await readTargetsConfig().catch(() => null)) || {};
    // without the targets the month would be worked out on nothing: the replay throws, and the statement stays
    const next = await statement(month, email, targets);
    if (!held || !payChanges(held.feed, next.feed).length) result = "reclosesame";
    else result = (await replaceClosedMonth(next, held.closed_at, reason)) ? "" : "recloserace";
  } catch (e) {
    console.warn("[commission-close] again", month, e instanceof Error ? e.message : e);
  }
  if (result) back(result);
  redirect(`/outlets/commission?month=${month}&closed=2`);
}
