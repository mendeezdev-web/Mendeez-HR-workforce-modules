import { describe, expect, it } from "vitest";
import type { EcomTargets } from "@/lib/types";
import { ALL_FIELDS, fieldName, readEcomTargetsForm, valueAt } from "@/lib/ecom-targets-form";

const DOC: EcomTargets = {
  _what: "E-com targets",
  month: "2026-12",
  sales_target_booked_pkr: 11000000,
  spend_target_pkr: 1600000,
  booked_mer_target: 6.9,
  new_customers: { month_target: 1200, status: "kept", _note: "kept" },
  buffer_pct_over_breakeven: 30,
  channel_split_pct: { meta: 66, snapchat: 12, tiktok: 11, google: 11 },
  bucket_poas_targets: { harvest: 7, prospect: 4 },
  weekly_spend_plan_pkr: { "2026-12-01": 85000, "2026-12-08": 90000 },
  category_targets_override_pkr: {},
  budget_rule: { roas_basis: "returns_adjusted", step_pct: 10, sample_floor_spend_30d_pkr: 50000, learning_hours: 72, momentum_off_days_into_sale: 10, min_test_budget_per_day_pkr: 3000 },
  returns: { cost_per_return_pkr: 400, basis: "assumed" },
  next_month: {
    month: "2027-01",
    sales_target_booked_pkr: 9300000,
    spend_target_pkr: 1400000,
    booked_mer_target: 6.64,
    spend_includes_sms: true,
    weekly_spend_plan_pkr: {},
    new_customers: null,
    _note: "kept",
    sms_budget_pkr: 200000,
    marketing_ceiling_pkr: 1600000,
  },
};

/** The form as the browser would send it, built from a document. */
function formFrom(doc: EcomTargets): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of ALL_FIELDS) out[fieldName(f)] = valueAt(doc, f.path);
  return out;
}

describe("readEcomTargetsForm", () => {
  it("returns the same document when nothing is changed", () => {
    const result = readEcomTargetsForm(formFrom(DOC), DOC);
    expect(result).toEqual({ ok: true, value: DOC });
  });

  it("changes only the fields on the form and keeps the rest", () => {
    const form = { ...formFrom(DOC), sales_target_booked_pkr: "12000000", "channel_split_pct.meta": "65", "channel_split_pct.snapchat": "13" };
    const result = readEcomTargetsForm(form, DOC);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.sales_target_booked_pkr).toBe(12000000);
    expect((result.value.channel_split_pct as Record<string, number>).meta).toBe(65);
    expect(result.value.weekly_spend_plan_pkr).toEqual(DOC.weekly_spend_plan_pkr);
    expect(result.value._what).toBe(DOC._what);
    expect((result.value.next_month as Record<string, unknown>)._note).toBe("kept");
  });

  it("does not change the document it was given", () => {
    const before = JSON.stringify(DOC);
    readEcomTargetsForm({ ...formFrom(DOC), spend_target_pkr: "999" }, DOC);
    expect(JSON.stringify(DOC)).toBe(before);
  });

  it("refuses a channel split that does not add to 100", () => {
    const result = readEcomTargetsForm({ ...formFrom(DOC), "channel_split_pct.meta": "70" }, DOC);
    expect(result).toEqual({ ok: false, error: "channel" });
  });

  it("refuses a value that is not a whole number for a whole-number field", () => {
    expect(readEcomTargetsForm({ ...formFrom(DOC), spend_target_pkr: "1.5e6" }, DOC)).toEqual({ ok: false, error: "invalid:spend_target_pkr" });
    expect(readEcomTargetsForm({ ...formFrom(DOC), spend_target_pkr: "" }, DOC)).toEqual({ ok: false, error: "invalid:spend_target_pkr" });
    expect(readEcomTargetsForm({ ...formFrom(DOC), spend_target_pkr: "-5" }, DOC)).toEqual({ ok: false, error: "invalid:spend_target_pkr" });
  });

  it("allows two decimals on the MER and POAS fields only", () => {
    const ok = readEcomTargetsForm({ ...formFrom(DOC), booked_mer_target: "6.75" }, DOC);
    expect(ok.ok).toBe(true);
    const bad = readEcomTargetsForm({ ...formFrom(DOC), spend_target_pkr: "100.5" }, DOC);
    expect(bad.ok).toBe(false);
  });

  it("refuses a next-month value that is not YYYY-MM", () => {
    expect(readEcomTargetsForm({ ...formFrom(DOC), "next_month.month": "January 2027" }, DOC)).toEqual({ ok: false, error: "month" });
  });

  it("keeps the current next-month value when the month box is left empty", () => {
    const result = readEcomTargetsForm({ ...formFrom(DOC), "next_month.month": "" }, DOC);
    if (!result.ok) throw new Error(result.error);
    expect((result.value.next_month as Record<string, unknown>).month).toBe("2027-01");
  });

  it("reads an unticked checkbox as false", () => {
    const form = formFrom(DOC);
    delete form["next_month.spend_includes_sms"];
    const result = readEcomTargetsForm(form, DOC);
    if (!result.ok) throw new Error(result.error);
    expect((result.value.next_month as Record<string, unknown>).spend_includes_sms).toBe(false);
  });

  it("creates a missing group, such as the budget rules, when a field is set", () => {
    const bare: EcomTargets = { ...DOC };
    delete bare.budget_rule;
    const result = readEcomTargetsForm({ ...formFrom(DOC), "budget_rule.step_pct": "15" }, bare);
    if (!result.ok) throw new Error(result.error);
    expect((result.value.budget_rule as Record<string, unknown>).step_pct).toBe(15);
  });
});

describe("a number that may be left blank", () => {
  it("saves a blank new-customers target as no target", () => {
    const result = readEcomTargetsForm({ ...formFrom(DOC), "new_customers.month_target": "" }, DOC);
    if (!result.ok) throw new Error(result.error);
    const saved = result.value.new_customers as Record<string, unknown>;
    expect(saved.month_target).toBeNull();
    expect(saved.status).toBe("kept");
  });

  it("shows no target as a blank field, and saving it again keeps it", () => {
    const none = { ...DOC, new_customers: { ...(DOC.new_customers as object), month_target: null } } as unknown as EcomTargets;
    expect(valueAt(none, ["new_customers", "month_target"])).toBe("");
    expect(readEcomTargetsForm(formFrom(none), none)).toEqual({ ok: true, value: none });
  });

  it("still refuses a value that is not a number", () => {
    expect(readEcomTargetsForm({ ...formFrom(DOC), "new_customers.month_target": "many" }, DOC)).toEqual({ ok: false, error: "invalid:new_customers.month_target" });
    expect(readEcomTargetsForm({ ...formFrom(DOC), "new_customers.month_target": "-1" }, DOC)).toEqual({ ok: false, error: "invalid:new_customers.month_target" });
  });
});
