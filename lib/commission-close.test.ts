import { describe, expect, it } from "vitest";
import type { CommissionFeed } from "@/lib/types";
import { closeRefusal, closeSummary, monthBefore, monthsToClose, payChanges, recloseRefusal, withRateArchive } from "@/lib/commission-close";

describe("closeSummary", () => {
  it("gives the totals in the live dashboard's words (closed November 2026)", () => {
    const feed = { totals: { head_office: 88000, bounty: 0, manager_pay: 20000, till_cash: 150000, staff: 34, managers: 7 } } as unknown as CommissionFeed;
    expect(closeSummary(feed)).toEqual({ ladder: 88000, bounty: 0, manager_pay: 20000, till_cash: 150000, head_office_total: 108000, staff: 34, managers: 7 });
  });
  it("takes the bounty out of the ladder (closed September 2026)", () => {
    const feed = { totals: { head_office: 252270, bounty: 7270, manager_pay: 130000, till_cash: 152250, staff: 27, managers: 7 } } as unknown as CommissionFeed;
    expect(closeSummary(feed)).toMatchObject({ ladder: 245000, bounty: 7270, head_office_total: 382270 });
  });
});

describe("closeRefusal / monthsToClose", () => {
  const targets = ["2026-09", "2026-10", "2026-11", "2026-12", "2027-01"];
  it("closes only a finished month that has targets and is not closed yet", () => {
    expect(closeRefusal("2026-11", "2026-12-02", ["2026-10"], targets)).toBe("");
    expect(closeRefusal("2026-12", "2026-12-31", [], targets)).toBe("notover");
    expect(closeRefusal("2027-01", "2026-12-31", [], targets)).toBe("notover");
    expect(closeRefusal("2026-10", "2026-12-02", ["2026-10"], targets)).toBe("closed");
    expect(closeRefusal("2026-08", "2026-12-02", [], targets)).toBe("notargets");
    expect(closeRefusal("11-2026", "2026-12-02", [], targets)).toBe("month");
  });
  it("offers the finished months still open, newest first", () => {
    expect(monthsToClose("2026-12-02", ["2026-10"], targets)).toEqual(["2026-11", "2026-09"]);
    expect(monthsToClose("2026-09-15", [], targets)).toEqual([]);
  });
  it("opens last month on the 2nd, not the 1st, across a year end too; older months are not held back", () => {
    expect(closeRefusal("2026-11", "2026-12-01", [], targets)).toBe("early");
    expect(closeRefusal("2026-12", "2027-01-01", [], targets)).toBe("early");
    expect(closeRefusal("2026-12", "2027-01-02", [], targets)).toBe("");
    expect(monthsToClose("2026-12-01", [], targets)).toEqual(["2026-10", "2026-09"]);
    expect(monthBefore("2027-01-31")).toBe("2026-12");
  });
});

describe("closing a month again", () => {
  it("needs the newest closed month and a written reason", () => {
    expect(recloseRefusal("2026-11", ["2026-10", "2026-11"], "wrong shop in roster")).toBe("");
    expect(recloseRefusal("2026-10", ["2026-10", "2026-11"], "wrong shop in roster")).toBe("old");
    expect(recloseRefusal("2026-12", ["2026-10", "2026-11"], "wrong shop in roster")).toBe("month");
    expect(recloseRefusal("2026-11", ["2026-11"], "  fix    ")).toBe("reason");
  });
  it("lists only the people whose pay moves, someone added or dropped included", () => {
    const feed = (staff: unknown[], managers: unknown[] = []) => ({ staff, managers }) as unknown as CommissionFeed;
    const a = { code: "1", name: "A", head_office: 8000, till_cash: 500 };
    const b = { code: "2", name: "B", head_office: 5000, till_cash: 0 };
    const m = { code: "9", name: "M", store_code: "s", manager_pay: 10000 };
    expect(payChanges(feed([a, b], [m]), feed([a, b], [m]))).toEqual([]);
    expect(payChanges(feed([a, b], [m]), feed([{ ...a, till_cash: 1000 }], [m]))).toEqual([
      { name: "B", was: 5000, now: 0 },
      { name: "A (till cash)", was: 500, now: 1000 },
    ]);
  });
});

describe("withRateArchive", () => {
  const ladder = [{ min_achievement_pct: 100, amount: 8000 }];
  const before = {
    months: { "2026-10": {}, "2026-11": {}, "2026-12": {}, "2027-01": {} },
    commission_v2: { base_tiers: ladder, cash_reward: { slabs: [{ min_bill: 19000, bonus: 500 }] }, manager: { size_bands: [{ min: 0, pay: 10000 }] }, archive: { "2026-10": { base_tiers: [{ min_achievement_pct: 100, amount: 5000 }] } } },
  };
  const change = (patch: (v2: typeof before.commission_v2) => void) => {
    const after = structuredClone(before);
    patch(after.commission_v2);
    return after;
  };

  it("leaves the document alone when no rate changed", () => {
    const after = change(() => undefined);
    (after.months as Record<string, unknown>)["2027-02"] = {};
    expect(withRateArchive(before, after, "2026-12")).toEqual({ doc: after, archived: [] });
  });

  it("keeps the old rates for every month up to the active one that has none, and never touches a month already archived", () => {
    const after = change((v2) => (v2.base_tiers = [{ min_achievement_pct: 100, amount: 9000 }]));
    const { doc, archived } = withRateArchive(before, after, "2026-12");
    expect(archived).toEqual(["2026-11", "2026-12"]);
    const archive = (doc.commission_v2 as unknown as { archive: Record<string, { base_tiers: unknown; cash_slabs: unknown; manager_size_bands: unknown }> }).archive;
    expect(archive["2026-12"].base_tiers).toEqual(ladder);
    expect(archive["2026-12"].cash_slabs).toEqual(before.commission_v2.cash_reward.slabs);
    expect(archive["2026-12"].manager_size_bands).toEqual(before.commission_v2.manager.size_bands);
    expect(archive["2026-10"]).toEqual(before.commission_v2.archive["2026-10"]);
    expect(archive["2027-01"]).toBeUndefined();
    // the new rate is what was asked for, and the caller's object is not changed
    expect(doc.commission_v2.base_tiers).toEqual([{ min_achievement_pct: 100, amount: 9000 }]);
    expect((after.commission_v2.archive as Record<string, unknown>)["2026-12"]).toBeUndefined();
  });

  it("also fires on the till-cash slabs and the manager bands", () => {
    expect(withRateArchive(before, change((v2) => (v2.cash_reward.slabs = [])), "2026-12").archived).toEqual(["2026-11", "2026-12"]);
    expect(withRateArchive(before, change((v2) => (v2.manager.size_bands = [])), "2026-12").archived).toEqual(["2026-11", "2026-12"]);
  });

  it("does nothing a second time: the months now have their entry", () => {
    const first = withRateArchive(before, change((v2) => (v2.base_tiers = [])), "2026-12").doc;
    const again = structuredClone(first);
    again.commission_v2.base_tiers = [{ min_achievement_pct: 90, amount: 1 }];
    expect(withRateArchive(first, again, "2026-12").archived).toEqual([]);
  });
});
