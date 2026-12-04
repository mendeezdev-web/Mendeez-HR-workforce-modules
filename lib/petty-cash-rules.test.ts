import { describe, expect, it } from "vitest";
import {
  balanceOf,
  correctionProblem,
  expenseProblem,
  needsTopupRequest,
  parseWhole,
  topupProblem,
} from "@/lib/petty-cash-rules";

describe("balanceOf", () => {
  it("sums the signed deltas", () => {
    expect(balanceOf([{ delta_pkr: 5000 }, { delta_pkr: -1200 }, { delta_pkr: 300 }])).toBe(4100);
  });
  it("is zero for an empty book", () => {
    expect(balanceOf([])).toBe(0);
  });
});

describe("parseWhole", () => {
  it("accepts whole rupees and rejects decimals, text and out-of-range values", () => {
    expect(parseWhole("1500")).toBe(1500);
    expect(parseWhole("15.5")).toBeNull();
    expect(parseWhole("abc")).toBeNull();
    expect(parseWhole("-5")).toBeNull();
    expect(parseWhole("20000000")).toBeNull();
  });
  it("accepts a negative value only when signed", () => {
    expect(parseWhole("-250", { signed: true })).toBe(-250);
    expect(parseWhole("-250")).toBeNull();
  });
});

describe("expenseProblem", () => {
  const ok = { amount: 500, description: "Water", float: 10000, balance: 4000 };
  it("passes a valid expense", () => {
    expect(expenseProblem(ok)).toBeNull();
  });
  it("refuses with no float set", () => {
    expect(expenseProblem({ ...ok, float: 0 })).toBe("nofloat");
  });
  it("refuses more than the balance", () => {
    expect(expenseProblem({ ...ok, amount: 4001 })).toBe("balance");
  });
  it("allows an expense equal to the balance", () => {
    expect(expenseProblem({ ...ok, amount: 4000 })).toBeNull();
  });
  it("needs a description and a positive amount", () => {
    expect(expenseProblem({ ...ok, description: "  " })).toBe("desc");
    expect(expenseProblem({ ...ok, amount: 0 })).toBe("amount");
  });
});

describe("topup and correction checks", () => {
  it("top-up needs a positive amount", () => {
    expect(topupProblem(null)).toBe("amount");
    expect(topupProblem(0)).toBe("amount");
    expect(topupProblem(100)).toBeNull();
  });
  it("correction needs a non-zero delta and a reason", () => {
    expect(correctionProblem(0, "fix")).toBe("amount");
    expect(correctionProblem(-300, "")).toBe("desc");
    expect(correctionProblem(-300, "typo on invoice")).toBeNull();
  });
});

describe("needsTopupRequest", () => {
  const base = { float: 10000, triggerPct: 30, reminderHours: 72, lastRequestedAt: null, now: new Date("2026-12-04T10:00:00Z") };
  it("asks when the balance falls below 30% of the float", () => {
    expect(needsTopupRequest({ ...base, balanceAfter: 2999 })).toBe(true);
    expect(needsTopupRequest({ ...base, balanceAfter: 3000 })).toBe(false);
  });
  it("does not ask again within the reminder window", () => {
    expect(needsTopupRequest({ ...base, balanceAfter: 1000, lastRequestedAt: "2026-12-04T00:00:00Z" })).toBe(false);
  });
  it("asks again after the reminder window", () => {
    expect(needsTopupRequest({ ...base, balanceAfter: 1000, lastRequestedAt: "2026-11-30T00:00:00Z" })).toBe(true);
  });
  it("never asks when no float is set", () => {
    expect(needsTopupRequest({ ...base, float: 0, balanceAfter: -5 })).toBe(false);
  });
});
