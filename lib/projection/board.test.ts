import { describe, expect, it } from "vitest";
import type { ProjectionLogSnapshot, SplitLine, SuggestionDoc, SuggestionMonth, TargetsDoc } from "@/lib/types";
import { applyBoardTotals, bestMonths, boardMonths, splitBoard, targetReview } from "./board";

const A = "00100010001";
const B = "00100010003";
const now = { month: "2026-12", stamp: "2026-12-31 10:00" };

const line = (code: string, past: number | null, more: Partial<SplitLine> = {}): SplitLine => ({ code, past, best: past, units: 300, need: 100, ...more });
const sumOf = (o: Record<string, number>) => Object.values(o).reduce((a, v) => a + v, 0);

describe("the company totals", () => {
  it("covers this month and the eleven after it, never a finished month", () => {
    const months = boardMonths("2026-12");
    expect([months[0], months[1], months.at(-1), months.length]).toEqual(["2026-12", "2027-01", "2027-11", 12]);
    expect(applyBoardTotals(null, { "2026-11": "30,000,000" }, "x", now)).toBe("same");
  });

  it("keeps who typed each month and when, and leaves the other months alone", () => {
    const old = { months: { "2026-11": { total: 5_000_000, by: "a", at: "1" }, "2027-01": { total: 6_000_000, by: "a", at: "1" } } };
    expect(applyBoardTotals(old, { "2027-01": "6,000,000", "2027-02": "7 000 000", "2027-03": "" }, "b", now)).toEqual({
      months: { ...old.months, "2027-02": { total: 7_000_000, by: "b", at: now.stamp } },
      updated: now.stamp,
    });
    expect((applyBoardTotals(old, { "2027-01": " " }, "b", now) as { months: object }).months).toEqual({ "2026-11": old.months["2026-11"] });
  });

  it("refuses words, minus signs and a total typed in millions", () => {
    for (const bad of ["abc", "-30000000", "30", "30.5", "0"]) expect(applyBoardTotals(null, { "2027-01": bad }, "b", now)).toBe("amount:2027-01");
  });
});

describe("the split", () => {
  it("adds up to the total exactly, whatever the numbers", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 500; i++) {
      const lines = [...Array.from({ length: 9 }, (_, n) => line(`s${n}`, 1 + rnd() * 5e6, { best: 1 + rnd() * 8e6, units: Math.round(rnd() * 3000), need: rnd() * 2000 })), line("ecom", 1 + rnd() * 9e6, { units: null, need: null })];
      const total = 1_000_000 + Math.floor(rnd() * 9e7);
      const { shares } = splitBoard(total, lines)!;
      expect(sumOf(shares)).toBe(total);
      expect(Object.values(shares).every((v) => Number.isInteger(v) && v >= 0)).toBe(true);
    }
  });

  it("follows the suggestion, and gives more to a shop whose best months are better", () => {
    expect(splitBoard(100, [line(A, 60), line("ecom", 40)])!.shares).toEqual({ [A]: 60, ecom: 40 });
    const { shares } = splitBoard(1000, [line(A, 50, { best: 80 }), line(B, 50, { best: 40 }), line("ecom", 50, { best: 80 })])!;
    expect(shares[A]).toBeGreaterThan(shares[B]);
    expect(shares[A]).toBe(shares.ecom);
  });

  it("marks down a shop short of stock only for what the other shops cannot spare, and never by more than half", () => {
    const lines = (units: number) => [line(A, 50, { units: 0 }), line(B, 50, { units }), line("ecom", 50, { units: null, need: null })];
    const plenty = splitBoard(3000, lines(300))!;
    expect(plenty.shares).toEqual({ [A]: 1000, [B]: 1000, ecom: 1000 });
    expect(plenty.shortOfStock).toEqual([]);
    const none = splitBoard(3000, lines(150))!;
    expect(none.shares[A] / none.shares[B]).toBeCloseTo(0.5, 2);
    expect(none.shortOfStock).toEqual([A]);
    // Online's stock is not known: it is between the two, neither helped nor hurt
    expect(none.shares.ecom).toBe(1000);
    expect(none.noStock).toEqual(["ecom"]);
  });

  it("names a shop without figures instead of guessing, and does not split without Online", () => {
    expect(splitBoard(100, [line(A, 50), line(B, null), line("ecom", 50)])).toMatchObject({ shares: { [A]: 50, ecom: 50 }, leftOut: [B] });
    expect(splitBoard(100, [line(A, 50), line(B, 50), line("ecom", null)])).toBeNull();
    expect(splitBoard(100, [])).toBeNull();
  });

  it("takes the best three full months of the last twelve", () => {
    expect(bestMonths({ "2025-11": 900, "2025-12": 60, "2026-05": 30, "2026-08": 90, "2026-11": 10, "2026-12": 800 }, "2026-11")).toBe(60);
    expect(bestMonths({}, "2026-11")).toBeNull();
  });
});

const live = (rec: number, more: Partial<SuggestionMonth> = {}): SuggestionMonth => ({ rec, low: rec * 0.9, high: rec * 1.1, A: rec, B: rec, smly: rec, trend_raw: 1, rate90_per_day: 100_000, eid: null, stock: { asp: 2000, units_fast_medium: 5000 }, ...more });
const history = { "2026-09": 4_000_000, "2026-10": 4_000_000, "2026-11": 4_000_000 };
const projection: SuggestionDoc = {
  last_complete_month: "2026-11",
  stores: [
    { code: A, name: "DHA", history, months: { "2027-01": live(4_000_000) } },
    { code: B, name: "Ocean", history, months: { "2027-01": live(4_000_000, { smly: null, A: null, stock: { asp: 2000, units_fast_medium: 1000 } }) } },
  ],
  ecom: { history, trend_raw: 0.5, rate_per_day: 150_000, months: { "2027-01": { rec: 4_000_000, low: 3_600_000, high: 4_400_000, A: 4_000_000, B: 4_000_000, smly: 4_000_000 } } },
};
const month = (approved: boolean, target: number) => ({ approved, retail: { total: target, stores: [{ code: A, target }] }, ecom: { target: 900 } });
const targets: TargetsDoc = {
  months: { "2026-10": month(true, 100), "2026-11": month(true, 200), "2026-12": month(false, 300) },
  proposed: { "2027-01": { by: "r", at: "1", reason: "x", source: "typed", stores: { [B]: { target: 77, by: "r", at: "1" } }, ecom: null } },
};
const base = { month: "2027-01", storeMap: { [A]: "DHA", "00100010024": "Closed shop" }, projection, frozen: null, total: null, targets, progress: null };
const row = (r: ReturnType<typeof targetReview>, code: string) => r.rows.find((x) => x.code === code)!;

describe("the review rows", () => {
  it("never lets the company total change the suggestion", () => {
    const suggestions = (total: number | null) => targetReview({ ...base, total }).rows.map((r) => [r.code, r.rec, r.low, r.high]);
    expect(suggestions(90_000_000)).toEqual(suggestions(null));
    const r = targetReview({ ...base, total: 24_000_000 });
    expect(r.rows.reduce((a, x) => a + x.share!, 0)).toBe(24_000_000);
    expect(row(r, A).gap).toBeCloseTo(100, 0);
  });

  it("shows the last approved target, the proposal and the flags, and leaves out what is not known", () => {
    const r = targetReview({ ...base, progress: { days_elapsed: 30, stores: [{ code: A, target: 0, mtd: 50 } as never], ecom: { target: 100, mtd: 80 } as never } });
    expect(r.lastMonth).toBe("2026-11");
    expect(row(r, A)).toMatchObject({ share: null, gap: null, last: 200, approved: null, proposed: null, sold: 50, soldPct: null, cover: 2.5, flags: [] });
    expect(row(r, B)).toMatchObject({ last: null, proposed: 77, sold: null, cover: 0.5 });
    expect(row(r, B).flags).toEqual(["No last year to compare", "Needs 2,000 more fast pieces"]);
    expect(row(r, "ecom")).toMatchObject({ last: 900, soldPct: 80, cover: null, flags: ["Fall limited to 40%"] });
    expect(row(r, "ecom").why).toBe("Sold Rs 4.00M in Jan 2026. Last 3 months: -50% on last year. Recent pace Rs 4.50M in 30 days.");
  });

  it("uses the suggestion frozen on the 15th when there is one", () => {
    const frozen: ProjectionLogSnapshot = { taken_on: "2026-12-15", stores: { [A]: { name: "DHA", rec: 3_000_000, low: 1, high: 2, A: 3, B: 3 } }, network: { rec: 1, low: 1, high: 1 } };
    const r = targetReview({ ...base, frozen });
    expect(r.frozenOn).toBe("2026-12-15");
    expect(row(r, A).rec).toBe(3_000_000);
    expect(row(r, B).rec).toBeNull();
  });

  it("without the projection it lists the open shops with the figures missing", () => {
    const r = targetReview({ ...base, projection: null, total: 24_000_000 });
    expect(r.split).toBeNull();
    expect(r.rows.map((x) => [x.code, x.rec, x.share])).toEqual([[A, null, null], ["ecom", null, null]]);
    expect(row(r, A).why).toContain("missing");
  });
});
