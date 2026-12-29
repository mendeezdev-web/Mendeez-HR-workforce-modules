import { AD_BUDGET_CHANNELS, AD_SPEND_ACTUAL_KEY, CONFIG_HISTORY_TABLE, ECOM_TARGETS_KEY, ISO_MONTH_RE } from "@/lib/constants";
import type { AdSpendDoc, AdSpendRow, EcomTargets } from "@/lib/types";
import { canOpen } from "@/lib/access";
import { dbSelect, eq } from "@/lib/api/db";
import { budgetChanges } from "@/lib/ad-budgets";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { goalsFor } from "@/lib/marketing/cockpit-rules";
import { isReadOnlyRole } from "@/lib/session";

// Ad spend against budget for one month: the budget comes from the e-com targets (set by Ata and finance), the spend is
// typed in by the e-com team from the ad accounts.

export const mayEnterAdSpend = (email: string) => canOpen(email, "ecom") && !isReadOnlyRole(email);

/** One line per channel. Throws when either document cannot be read: a missing figure must not look like zero. */
export async function adSpendRows(month: string): Promise<{ rows: AdSpendRow[]; total: number | null; hasTargets: boolean }> {
  const [targets, spent] = await Promise.all([readAppConfigRow<EcomTargets>(ECOM_TARGETS_KEY), readAppConfigRow<AdSpendDoc>(AD_SPEND_ACTUAL_KEY)]);
  const goals = goalsFor(targets?.value ?? null, month);
  const typed = spent?.value.months?.[month] ?? {};
  const next = targets?.value.next_month as { month?: string; sms_budget_pkr?: number | null } | null | undefined;
  const sms = next?.month && month >= next.month ? (next.sms_budget_pkr ?? null) : null;
  const rows = AD_BUDGET_CHANNELS.map(({ id, label }) => ({
    id,
    label,
    budget: id === "sms" ? sms : goals?.spendTarget != null && goals.split[id] != null ? Math.round((goals.spendTarget * goals.split[id]) / 100) : null,
    actual: typed[id] ?? null,
  }));
  return { rows, total: goals?.spendTarget ?? null, hasTargets: !!goals };
}

/** Saves what one channel really cost in one month. Blank takes the figure away. Returns what is wrong, or "". */
export async function saveAdSpend(email: string, input: { month: string; channel: string; amount: string }): Promise<string> {
  if (!mayEnterAdSpend(email)) return "Your login cannot enter ad spend.";
  if (!ISO_MONTH_RE.test(input.month)) return "The month must be written as YYYY-MM.";
  if (!AD_BUDGET_CHANNELS.some((c) => c.id === input.channel)) return "Choose a channel from the list.";
  const text = input.amount.trim();
  if (text && !(/^\d+$/.test(text) && Number(text) <= 50_000_000)) return "The amount must be whole rupees, up to 50,000,000.";
  try {
    const row = await readAppConfigRow<AdSpendDoc>(AD_SPEND_ACTUAL_KEY);
    const months = { ...(row?.value.months ?? {}) };
    const line = { ...(months[input.month] ?? {}) };
    if (text) line[input.channel] = { amount_pkr: Number(text), by: email, at: new Date().toISOString() };
    else delete line[input.channel];
    const after: AdSpendDoc = { months: { ...months, [input.month]: line } };
    if (!(await writeAppConfigIf(AD_SPEND_ACTUAL_KEY, after, email, row?.updated_at ?? null))) return "Somebody else saved a figure at the same moment. Nothing was changed. Try again.";
    await recordConfigChange({ key: AD_SPEND_ACTUAL_KEY, by: email, screen: "ecom-report/spend", before: row?.value ?? null, after });
    return "";
  } catch {
    return "The figure could not be saved. Nothing was changed.";
  }
}

export type BudgetHistoryLine = { id: number; at: string; by: string; changes: string[] };

/** Who changed which budget, newest first, or null when the history cannot be read. */
export async function budgetHistory(): Promise<BudgetHistoryLine[] | null> {
  try {
    const rows = await dbSelect<{ id: number; at: string; by: string; before: EcomTargets | null; after: EcomTargets | null }>(CONFIG_HISTORY_TABLE, `select=id,at,by,before,after&key=${eq(ECOM_TARGETS_KEY)}&order=id.desc&limit=60`);
    return rows.map((r) => ({ id: r.id, at: r.at, by: r.by, changes: budgetChanges(r.before, r.after) })).filter((r) => r.changes.length);
  } catch {
    return null;
  }
}
