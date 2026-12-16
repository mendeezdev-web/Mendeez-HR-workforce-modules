import { describe, expect, it } from "vitest";
import type { Targets } from "@/lib/types";
import { activeMonth, monthUsable, pakistanNow, planPromotion } from "./promote-month";

const STAMP = "2026-12-01 00:10";

function targets(): Targets {
  return {
    updated: "2026-11-30 10:00",
    months: {
      "2026-11": { status: "active", approved: true, retail: { total: 1 }, ecom: { target: 2 } },
      "2026-12": { status: "proposed", approved: true, retail: { total: 5_000_000 }, ecom: { target: 1_200_000 } },
      "2027-01": { status: "proposed", approved: false },
    },
  };
}

describe("planPromotion", () => {
  it("activates an approved month and closes the previous active month", () => {
    const plan = planPromotion(targets(), "2026-12", STAMP);
    expect(plan.action).toBe("activate");
    if (plan.action !== "activate") return;
    expect(plan.closed).toEqual(["2026-11"]);
    expect(plan.next.months?.["2026-12"]).toMatchObject({ status: "active", activated_at: STAMP });
    expect(plan.next.months?.["2026-11"]?.status).toBe("closed");
    expect(plan.next.updated).toBe(STAMP);
    expect(plan.retail).toBe(5_000_000);
    expect(plan.ecom).toBe(1_200_000);
  });

  it("does not change the input document", () => {
    const input = targets();
    planPromotion(input, "2026-12", STAMP);
    expect(input.months?.["2026-12"]?.status).toBe("proposed");
    expect(input.months?.["2026-11"]?.status).toBe("active");
  });

  it("is a no-op when the month is already active", () => {
    const t = targets();
    t.months!["2026-12"]!.status = "active";
    expect(planPromotion(t, "2026-12", STAMP)).toEqual({ action: "none", reason: "2026-12 is already active" });
  });

  it("does not activate a month that is not approved", () => {
    const plan = planPromotion(targets(), "2027-01", STAMP);
    expect(plan.action).toBe("none");
    expect(plan.action === "none" && plan.reason).toContain("not approved");
  });

  it("does nothing when there are no targets for the month", () => {
    expect(planPromotion(targets(), "2026-10", STAMP)).toEqual({ action: "none", reason: "no targets for 2026-10" });
  });

  it("refuses a document with no months", () => {
    expect(planPromotion({}, "2026-12", STAMP)).toEqual({ action: "none", reason: "targets has no months" });
  });
});

describe("pakistanNow", () => {
  it("gives the Pakistan month and time for a UTC instant near midnight", () => {
    // 19:10 UTC on 30 Nov is 00:10 on 1 Dec in Pakistan.
    expect(pakistanNow(new Date("2026-11-30T19:10:00Z"))).toEqual({ month: "2026-12", stamp: "2026-12-01 00:10" });
  });
});

describe("activeMonth", () => {
  it("takes this month when it was approved in advance, before any job promotes it", () => {
    expect(activeMonth(targets().months!, "2026-12")).toBe("2026-12");
  });
  it("keeps the last active month while this month is not approved", () => {
    expect(activeMonth(targets().months!, "2027-01")).toBe("2026-11");
  });
  it("never lets a future approval take over early", () => {
    expect(activeMonth(targets().months!, "2026-11")).toBe("2026-11");
    expect(activeMonth({ "2026-12": { status: "active" } }, "2026-11")).toBe("");
  });
  it("is empty when nothing is active or approved", () => {
    expect(activeMonth({ "2026-11": { status: "proposed" } }, "2026-11")).toBe("");
  });
});

describe("a month set without an approval", () => {
  it("is usable when someone set it, and not when the projection only proposed it", () => {
    expect(monthUsable({ approved: true })).toBe(true);
    expect(monthUsable({ approved: false, set_by: "retail-head" })).toBe(true);
    expect(monthUsable({ approved: false })).toBe(false);
    expect(monthUsable({ approved: false, set_by: "" })).toBe(false);
    expect(monthUsable(null)).toBe(false);
  });
  it("is activated on the 1st and read as the active month", () => {
    const t = targets();
    t.months!["2026-12"] = { status: "proposed", approved: false, set_by: "retail-head", retail: { total: 9 } };
    expect(planPromotion(t, "2026-12", STAMP).action).toBe("activate");
    expect(activeMonth(t.months!, "2026-12")).toBe("2026-12");
  });
});
