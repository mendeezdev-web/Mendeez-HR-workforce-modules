import { describe, expect, it } from "vitest";
import type { RmPayDoc } from "@/lib/types";
import { readRmPayForm } from "@/lib/rm-pay-form";

const CURRENT: RmPayDoc = {
  _what: "kept",
  from: "2026-11-01",
  tiers: [{ min_achievement_pct: 100, amount: 100000 }],
  gate: "commission_v2.regional.gate",
};

const base = { mins: ["120", "100", "90"], amounts: ["150000", "100000", "60000"], from: "2026-11-01" };

describe("readRmPayForm", () => {
  it("keeps the tiers sorted highest achievement first", () => {
    const r = readRmPayForm({ ...base, mins: ["90", "120", "100"], amounts: ["60000", "150000", "100000"] }, CURRENT);
    if (!r.ok) throw new Error(r.error);
    expect(r.value.tiers.map((t) => t.min_achievement_pct)).toEqual([120, 100, 90]);
  });

  it("keeps the fields the form does not edit", () => {
    const r = readRmPayForm(base, CURRENT);
    if (!r.ok) throw new Error(r.error);
    expect(r.value._what).toBe("kept");
    expect(r.value.gate).toBe("commission_v2.regional.gate");
  });

  it("drops a row where both boxes are blank", () => {
    const r = readRmPayForm({ mins: ["120", "", "90"], amounts: ["150000", "", "60000"], from: "2026-11-01" }, CURRENT);
    if (!r.ok) throw new Error(r.error);
    expect(r.value.tiers).toHaveLength(2);
  });

  it("refuses a half-filled row and says which row", () => {
    expect(readRmPayForm({ mins: ["120", "100"], amounts: ["150000", ""], from: "2026-11-01" }, CURRENT)).toEqual({ ok: false, error: "row:2" });
  });

  it("refuses a non-number achievement or amount", () => {
    expect(readRmPayForm({ mins: ["abc"], amounts: ["100"], from: "2026-11-01" }, CURRENT)).toEqual({ ok: false, error: "row:1" });
    expect(readRmPayForm({ mins: ["100"], amounts: ["1.5"], from: "2026-11-01" }, CURRENT)).toEqual({ ok: false, error: "row:1" });
    expect(readRmPayForm({ mins: ["400"], amounts: ["100"], from: "2026-11-01" }, CURRENT)).toEqual({ ok: false, error: "row:1" });
  });

  it("refuses no tiers at all", () => {
    expect(readRmPayForm({ mins: ["", ""], amounts: ["", ""], from: "2026-11-01" }, CURRENT)).toEqual({ ok: false, error: "none" });
  });

  it("refuses two tiers with the same achievement", () => {
    expect(readRmPayForm({ mins: ["100", "100"], amounts: ["1", "2"], from: "2026-11-01" }, CURRENT)).toEqual({ ok: false, error: "dup" });
  });

  it("refuses a start date that is not a real date", () => {
    expect(readRmPayForm({ ...base, from: "2026-13-01" }, CURRENT)).toEqual({ ok: false, error: "from" });
    expect(readRmPayForm({ ...base, from: "1 Nov 2026" }, CURRENT)).toEqual({ ok: false, error: "from" });
  });

  it("does not change the document it was given", () => {
    const before = JSON.stringify(CURRENT);
    readRmPayForm({ ...base, amounts: ["1", "2", "3"] }, CURRENT);
    expect(JSON.stringify(CURRENT)).toBe(before);
  });
});
