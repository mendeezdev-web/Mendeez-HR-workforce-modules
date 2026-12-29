// Ad and marketing budgets: only Ata and finance set them, and every change is in the settings history. The e-com team
// enters what was really spent (ad_spend_actual). The rules that decide what counts as a budget are here, so the targets
// form, the settings editor and the spend tab all refuse the same thing.
import { isDeepStrictEqual } from "node:util";
import { AD_BUDGET_ROLES, BILLING_KEY, ECOM_TARGETS_KEY, PLAN_KEY } from "@/lib/constants";
import type { BillingDoc, EcomTargets, FieldDef } from "@/lib/types";
import { canWriteFinance, person } from "@/lib/access";
import { ALL_FIELDS, fieldName, valueAt } from "@/lib/ecom-targets-form";
import { holdsPower, isCeoApprover } from "@/lib/powers";

export function maySetAdBudgets(email: string): boolean {
  if (isCeoApprover(email)) return true;
  return canWriteFinance(email) && (holdsPower(email, "finance_head") || AD_BUDGET_ROLES.has(person(email)?.role || ""));
}

const BUDGET_FIELDS = new Set(["spend_target_pkr", "channel_split_pct.meta", "channel_split_pct.snapchat", "channel_split_pct.tiktok", "channel_split_pct.google", "next_month.spend_target_pkr", "next_month.marketing_ceiling_pkr", "next_month.sms_budget_pkr", "next_month.spend_includes_sms"]);
export const isBudgetField = (f: FieldDef) => BUDGET_FIELDS.has(fieldName(f));
export const budgetFields = ALL_FIELDS.filter(isBudgetField);
export const otherFields = ALL_FIELDS.filter((f) => !isBudgetField(f));

const at = (o: unknown, key: string) => (o && typeof o === "object" ? ((o as Record<string, unknown>)[key] ?? null) : null);

/** The part of a settings document that is a budget, or null for a document that holds none. */
function budgetsIn(key: string, doc: unknown): unknown {
  if (key === ECOM_TARGETS_KEY) {
    const next = at(doc, "next_month");
    return [...budgetFields.map((f) => valueAt((doc ?? {}) as EcomTargets, f.path)), at(doc, "weekly_spend_plan_pkr") ?? {}, at(next, "weekly_spend_plan_pkr") ?? {}, at(next, "channel_split_pct")];
  }
  if (key === BILLING_KEY) return Object.fromEntries(((at(doc, "items") as BillingDoc["items"] | null) ?? []).filter((i) => i.budget_pkr != null).map((i) => [i.id, i.budget_pkr]));
  if (key === PLAN_KEY) {
    const found: unknown[] = [];
    const walk = (o: unknown, path: string) => {
      if (!o || typeof o !== "object") return;
      for (const [k, v] of Object.entries(o)) (k === "ads_budget" || k === "sms_budget" ? found.push([`${path}.${k}`, v]) : walk(v, `${path}.${k}`));
    };
    walk(doc, "");
    return found;
  }
  return null;
}
export const sameBudgets = (key: string, before: unknown, after: unknown) => isDeepStrictEqual(budgetsIn(key, before), budgetsIn(key, after));

/** What a save changed among the budgets, for the history list: "Meta (%): 66 → 60". */
export function budgetChanges(before: EcomTargets | null, after: EcomTargets | null): string[] {
  const show = (v: string) => (v === "" ? "not set" : /^\d{4,}$/.test(v) ? Number(v).toLocaleString("en-PK") : v);
  return budgetFields.flatMap((f) => {
    const [a, b] = [valueAt(before ?? {}, f.path), valueAt(after ?? {}, f.path)];
    return a === b ? [] : [`${f.path[0] === "next_month" ? "Next month: " : ""}${f.label}: ${show(a)} → ${show(b)}`];
  });
}
