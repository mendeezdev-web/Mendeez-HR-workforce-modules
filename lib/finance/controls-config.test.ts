import { describe, expect, it } from "vitest";
import { DEFAULT_FINANCE_CONTROLS } from "@/lib/constants";
import { financeControls } from "./controls-config";

describe("financeControls", () => {
  it("uses the defaults when nothing is stored", () => {
    expect(financeControls(null)).toEqual(DEFAULT_FINANCE_CONTROLS);
  });

  it("takes stored numbers key by key and ignores anything that is not a number", () => {
    const c = financeControls({ unbanked: { red_deposit_pct: 50, amber_deposit_pct: "x" }, policy_conflicts: { open: 2, items: ["a", "b"] } });
    expect(c.unbanked).toEqual({ red_deposit_pct: 50, amber_deposit_pct: 85 });
    expect(c.policy_conflicts).toEqual({ open: 2, items: ["a", "b"] });
    expect(c.trajectory).toEqual(DEFAULT_FINANCE_CONTROLS.trajectory);
  });
});
