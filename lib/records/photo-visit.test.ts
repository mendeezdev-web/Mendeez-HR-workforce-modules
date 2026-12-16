import { describe, expect, it } from "vitest";
import { applyVisit, newVisit, shelfTargets, visitBlocker } from "./photo-visit";
import { PhotoWalkError } from "@/lib/records/photo-errors";

const line = (over: Partial<{ oh: number; s30: number; bc: string; d: string; nm: string }> = {}) => ({ oh: 0, s30: 3, bc: "1", d: "D1", nm: "Shirt", ...over });

const form = {
  cash: { drawer_counted: "5000", drawer_book: "5200", petty_counted: "300", petty_book: "300", note: "" },
  checks: { attendance_working: "yes", attendance_records: "yes" },
  shelf_found: [],
  rewards_reviewed: "2",
  complaints_reviewed: true,
};

describe("shelfTargets", () => {
  it("keeps lines with no stock that sold in the last 30 days, best sellers first, five at most", () => {
    const lines = [
      line({ bc: "a", s30: 2 }),
      line({ bc: "b", s30: 9 }),
      line({ bc: "c", oh: 4, s30: 9 }),
      line({ bc: "d", s30: 0 }),
      line({ bc: "e", s30: 5 }),
      line({ bc: "f", s30: 1 }),
      line({ bc: "g", s30: 7 }),
      line({ bc: "h", s30: 4 }),
    ];
    const got = shelfTargets(lines).map((t) => t.barcode);
    expect(got).toEqual(["b", "g", "e", "h", "a"]);
    expect(shelfTargets(lines)[0].found).toBeNull();
  });
});

describe("applyVisit", () => {
  const visit = newVisit(shelfTargets([line({ bc: "x", s30: 4 })]), { open: 0, awaiting_verdict: 0 });

  it("works out the drawer and petty differences against the books", () => {
    const v = applyVisit(visit, form, { open: 0, awaiting_verdict: 0 }, "a@x", "2026-12-04 15:00:00");
    expect(v.cash?.drawer_diff).toBe(-200);
    expect(v.cash?.petty_diff).toBe(0);
    expect(v.submitted_at).toBe("2026-12-04 15:00:00");
    expect(v.rewards_reviewed).toBe(2);
  });

  it("refuses a visit with no drawer count", () => {
    const raw = { ...form, cash: { ...form.cash, drawer_counted: "" } };
    expect(() => applyVisit(visit, raw, { open: 0, awaiting_verdict: 0 }, "a@x", "t")).toThrow(PhotoWalkError);
  });

  it("refuses without the attendance answers", () => {
    const raw = { ...form, checks: { attendance_working: "yes" } };
    expect(() => applyVisit(visit, raw, { open: 0, awaiting_verdict: 0 }, "a@x", "t")).toThrow(/attendance/);
  });

  it("records found or not found against each shelf line by position", () => {
    const raw = { ...form, shelf_found: [{ i: 0, found: true }] };
    const v = applyVisit(visit, raw, { open: 0, awaiting_verdict: 0 }, "a@x", "t");
    expect(v.shelf[0].found).toBe(true);
  });

  it("keeps the complaints count the server read, not the one typed in the form", () => {
    const raw = { ...form, complaints_reviewed: true, complaints: { open: 0 } };
    const v = applyVisit(visit, raw, { open: 3, awaiting_verdict: 1 }, "a@x", "t");
    expect(v.complaints.open).toBe(3);
    expect(v.complaints.awaiting_verdict).toBe(1);
  });
});

describe("visitBlocker", () => {
  const base = newVisit([], { open: 0, awaiting_verdict: 0 });

  it("says the form must be filled in first", () => {
    expect(visitBlocker(base, { open: 0, awaiting_verdict: 0 })).toMatch(/Fill the visit form/);
  });

  it("refuses to finish while an open complaint is not reviewed", () => {
    const submitted = { ...base, submitted_at: "t", complaints: { open: 2, awaiting_verdict: 0, reviewed: false, note: null } };
    expect(visitBlocker(submitted, { open: 2, awaiting_verdict: 0 })).toMatch(/2 open complaints/);
  });

  it("lets the visit finish once the complaints are reviewed, or none are open", () => {
    const reviewed = { ...base, submitted_at: "t", complaints: { open: 2, awaiting_verdict: 0, reviewed: true, note: null } };
    expect(visitBlocker(reviewed, { open: 2, awaiting_verdict: 0 })).toBeNull();
    const none = { ...base, submitted_at: "t" };
    expect(visitBlocker(none, { open: 0, awaiting_verdict: 0 })).toBeNull();
  });
});
