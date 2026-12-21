import { describe, expect, it } from "vitest";
import { delayLimit, isDelayed } from "./courier-delay";

describe("courier delay", () => {
  it("Karachi limit is 5 days, other cities 6", () => {
    expect(delayLimit("Karachi")).toBe(5);
    expect(delayLimit("KARACHI CITY")).toBe(5);
    expect(delayLimit("Lahore")).toBe(6);
    expect(delayLimit("")).toBe(6);
    expect(delayLimit(undefined)).toBe(6);
  });
  it("flags only after more than the limit", () => {
    expect(isDelayed({ state: "in_transit", days: 5, city: "Karachi" })).toBe(false);
    expect(isDelayed({ state: "in_transit", days: 6, city: "Karachi" })).toBe(true);
    expect(isDelayed({ state: "in_transit", days: 6, city: "Lahore" })).toBe(false);
    expect(isDelayed({ state: "in_transit", days: 7, city: "Lahore" })).toBe(true);
  });
  it("keeps missing parcels flagged and never flags finished ones", () => {
    expect(isDelayed({ state: "missing", days: 31, city: "Lahore" })).toBe(true);
    for (const state of ["delivered", "returned", "coming_back", "not_posted"] as const) expect(isDelayed({ state, days: 40, city: "Karachi" })).toBe(false);
  });
});
