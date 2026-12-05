// The monthly performance report, written on demand for a finished month. Stored in app_config under MONTHLY_KEY (the
// newest 12 months). Nothing is scheduled: the report is written when someone asks for it.
import { anthropicConfigured, anthropicText } from "@/lib/api/anthropic";
import { getEcomSnapshot } from "@/lib/live/ecom-report-snapshot";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { MONTHLY_PROMPT } from "@/lib/marketing/monthly-prompt";
import {
  buildMonthlyContext,
  keepLatestReports,
  monthBounds,
  monthOf,
  previousMonth,
  summarizeMonth,
  type MonthlyDoc,
  type MonthlyReport,
} from "@/lib/marketing/monthly-rules";
import { pktToday } from "@/lib/services/dates";

export const MONTHLY_KEY = "marketing_monthly_reports";

export async function readMonthlyDoc(): Promise<MonthlyDoc> {
  const row = await readAppConfigRow<MonthlyDoc>(MONTHLY_KEY);
  return { reports: row?.value?.reports ?? {} };
}

/** Writes the report for a finished month. Throws missing-key, bad-month, not-finished, no-orders, incomplete, or the model error. */
export async function writeMonthlyReport(month: string, today = pktToday()): Promise<MonthlyReport> {
  if (!anthropicConfigured()) throw new Error("missing-key");
  const target = monthBounds(month);
  if (!target) throw new Error("bad-month");
  if (month >= monthOf(today)) throw new Error("not-finished");
  const snap = await getEcomSnapshot();
  if (!snap || snap.daily.length === 0) throw new Error("no-orders");
  const current = summarizeMonth(snap.daily, month);
  if (!current) throw new Error("incomplete");
  const priorMonth = previousMonth(month);
  const prior = summarizeMonth(snap.daily, priorMonth);
  const context = buildMonthlyContext({ target, current, prior, priorBounds: monthBounds(priorMonth)! });
  const text = await anthropicText(MONTHLY_PROMPT, "CONTEXT DATA\n" + JSON.stringify(context), 4000);
  return {
    generated_at: new Date().toISOString(),
    month,
    label: target.label,
    text,
    numbers: { orders: current.orders, revenue: current.revenue, aov: current.aov },
  };
}

/** Stores one report, keeping the newest 12. Retries on a concurrent save. */
export async function saveMonthlyReport(report: MonthlyReport): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await readAppConfigRow<MonthlyDoc>(MONTHLY_KEY);
    const current = row?.value?.reports ?? {};
    const next = keepLatestReports({ reports: { ...current, [report.month]: report } });
    if (await writeAppConfigIf<MonthlyDoc>(MONTHLY_KEY, next, "marketing-monthly", row?.updated_at ?? null)) return;
  }
  throw new Error("changed");
}
