import { describe, expect, it } from "vitest";
import { purchases } from "@/lib/api/meta";

describe("purchases", () => {
  it("reads one purchase type by a fixed preference, whatever order Meta lists them in", () => {
    const a = [{ action_type: "omni_purchase", value: "12" }, { action_type: "purchase", value: "10" }, { action_type: "link_click", value: "400" }];
    expect(purchases(a)).toBe(10);
    expect(purchases([...a].reverse())).toBe(10);
  });
  it("falls back to the next type, and never adds them up", () => {
    expect(purchases([{ action_type: "offsite_conversion.fb_pixel_purchase", value: "7" }, { action_type: "omni_purchase", value: "9" }])).toBe(9);
    expect(purchases([{ action_type: "offsite_conversion.fb_pixel_purchase", value: "7" }])).toBe(7);
  });
  it("is 0 when there is no purchase, or no list", () => {
    expect(purchases([{ action_type: "link_click", value: "400" }])).toBe(0);
    expect(purchases(undefined)).toBe(0);
  });
});
