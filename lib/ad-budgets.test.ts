import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdSpendDoc, EcomTargets } from "@/lib/types";

const docs = vi.hoisted(() => new Map<string, { value: unknown; updated_at: string }>());
const roles: Record<string, string> = { "finance1@mendeez.com": "finance", "acc@example.com": "finance", "ef@example.com": "ecom_finance", "desk@example.com": "ecom_ops", "tech@example.com": "techmaster", "boss@example.com": "manager", "read@example.com": "head_read" };
vi.mock("@/lib/access", () => ({
  person: (e: string) => ({ role: roles[e] ?? "" }),
  canWriteFinance: (e: string) => ["finance", "ecom_finance", "techmaster", "manager"].includes(roles[e]),
  canOpen: () => true,
}));
vi.mock("@/lib/session", () => ({ isReadOnlyRole: (e: string) => roles[e] === "head_read" }));
vi.mock("@/lib/live/config-history", () => ({ recordConfigChange: async () => true }));
vi.mock("@/lib/live/app-config", () => ({
  readAppConfigRow: async (k: string) => docs.get(k) ?? null,
  writeAppConfigIf: async (k: string, value: unknown) => !!docs.set(k, { value, updated_at: "2" }),
}));

import { budgetChanges, budgetFields, maySetAdBudgets, otherFields, sameBudgets } from "@/lib/ad-budgets";
import { ALL_FIELDS, fieldName, readEcomTargetsForm, valueAt } from "@/lib/ecom-targets-form";
import { adSpendRows, saveAdSpend } from "@/lib/live/ad-spend";

const DOC: EcomTargets = {
  month: "2026-12", sales_target_booked_pkr: 11000000, spend_target_pkr: 1600000, booked_mer_target: 6.9, buffer_pct_over_breakeven: 30,
  new_customers: { month_target: 1200 }, channel_split_pct: { meta: 66, snapchat: 12, tiktok: 11, google: 11 }, bucket_poas_targets: { harvest: 7, prospect: 4 },
  budget_rule: { step_pct: 10, sample_floor_spend_30d_pkr: 50000, learning_hours: 72, momentum_off_days_into_sale: 10, min_test_budget_per_day_pkr: 3000 }, returns: { cost_per_return_pkr: 400 },
  next_month: { month: "2027-01", sales_target_booked_pkr: 9300000, spend_target_pkr: 1400000, booked_mer_target: 6.64, spend_includes_sms: true, sms_budget_pkr: 200000, marketing_ceiling_pkr: 1600000 },
};
const form = (over: Record<string, string>) => ({ ...Object.fromEntries(ALL_FIELDS.map((f) => [fieldName(f), valueAt(DOC, f.path)])), ...over });

beforeEach(() => {
  docs.clear();
  docs.set("ecom_targets", { value: DOC, updated_at: "1" });
});

describe("who sets the ad budgets", () => {
  it("Ata and finance, and nobody else", () => {
    expect(["ata@mendeez.com", ...Object.keys(roles)].filter(maySetAdBudgets)).toEqual(["ata@mendeez.com", "finance1@mendeez.com", "acc@example.com", "ef@example.com"]);
  });
  it("the targets form of anybody else leaves the budgets as they were, whatever is sent", () => {
    const r = readEcomTargetsForm(form({ spend_target_pkr: "9", "channel_split_pct.meta": "1", sales_target_booked_pkr: "12000000" }), DOC, otherFields);
    expect(r).toEqual({ ok: true, value: { ...DOC, sales_target_booked_pkr: 12000000 } });
  });
  it("the finance form changes the budgets and nothing else", () => {
    const r = readEcomTargetsForm(form({ spend_target_pkr: "1700000", sales_target_booked_pkr: "1" }), DOC, budgetFields);
    expect(r).toEqual({ ok: true, value: { ...DOC, spend_target_pkr: 1700000 } });
  });
  it("the settings editor sees a budget change in each document that holds one", () => {
    expect(sameBudgets("ecom_targets", DOC, { ...DOC, sales_target_booked_pkr: 1 })).toBe(true);
    expect(sameBudgets("ecom_targets", DOC, { ...DOC, spend_target_pkr: 1 })).toBe(false);
    expect(sameBudgets("ecom_targets", DOC, { ...DOC, weekly_spend_plan_pkr: { "2026-12-01": 5 } })).toBe(false);
    expect(sameBudgets("billing_ecom", { items: [{ id: 1, budget_pkr: 5 }] }, { items: [{ id: 1, budget_pkr: 6 }] })).toBe(false);
    expect(sameBudgets("billing_ecom", { items: [{ id: 1, budget_pkr: 5 }] }, { items: [{ id: 1, budget_pkr: 5, notes: "x" }] })).toBe(true);
    const plan = (ads: string) => ({ months: [{ month: "2026-12", ecom: { target: "x", ads_budget: ads } }] });
    expect(sameBudgets("campaign_plan", plan("1.6M"), plan("2M"))).toBe(false);
    expect(sameBudgets("photo_rules", { a: 1 }, { a: 2 })).toBe(true);
  });
  it("the history says what changed, from what to what", () => {
    expect(budgetChanges(DOC, { ...DOC, spend_target_pkr: 1700000, sales_target_booked_pkr: 1 })).toEqual(["Marketing spend target (PKR): 1,600,000 → 1,700,000"]);
  });
});

describe("what was really spent", () => {
  it("is typed per channel and month, next to the budget", async () => {
    expect(await saveAdSpend("desk@example.com", { month: "2026-12", channel: "meta", amount: "800000" })).toBe("");
    const { rows } = await adSpendRows("2026-12");
    expect(rows.find((r) => r.id === "meta")).toMatchObject({ budget: 1056000, actual: { amount_pkr: 800000, by: "desk@example.com" } });
    expect(rows.find((r) => r.id === "google")).toMatchObject({ budget: 176000, actual: null });
    expect((docs.get("ecom_targets")!.value as EcomTargets).spend_target_pkr).toBe(1600000);
  });
  it("a blank takes the figure away and leaves the others", async () => {
    await saveAdSpend("desk@example.com", { month: "2026-12", channel: "meta", amount: "5" });
    await saveAdSpend("desk@example.com", { month: "2026-12", channel: "sms", amount: "7" });
    await saveAdSpend("desk@example.com", { month: "2026-12", channel: "meta", amount: "" });
    expect(Object.keys((docs.get("ad_spend_actual")!.value as AdSpendDoc).months["2026-12"])).toEqual(["sms"]);
  });
  it("last month's budget is not used for a month without one, and SMS has its own", async () => {
    expect((await adSpendRows("2026-11")).rows.every((r) => r.budget === null)).toBe(true);
    expect((await adSpendRows("2027-01")).rows.find((r) => r.id === "sms")!.budget).toBe(200000);
  });
  it.each([["read@example.com", "meta", "5"], ["desk@example.com", "radio", "5"], ["desk@example.com", "meta", "-5"], ["desk@example.com", "meta", "1.5"]])("refuses %s %s %s", async (email, channel, amount) => {
    expect(await saveAdSpend(email, { month: "2026-12", channel, amount })).not.toBe("");
    expect(docs.has("ad_spend_actual")).toBe(false);
  });
});
