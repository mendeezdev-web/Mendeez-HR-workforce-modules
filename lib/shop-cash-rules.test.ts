import { describe, expect, it } from "vitest";
import { depositFigure, isDuplicateEntry, rewardDue, rewardTotals } from "@/lib/shop-cash-rules";

describe("depositFigure", () => {
  it("takes the petty top-up off the cash to deposit (DMTR, 4 Dec 2026: 58,065 cash, 3,987 to the box)", () => {
    expect(depositFigure({ cash: 58065, refund: 0, topups: 3987, deposited: 0 })).toEqual({ expected: 54078, still: 54078 });
  });
  it("takes cash refunds and recorded deposits off", () => {
    expect(depositFigure({ cash: 10000, refund: 500, topups: 1000, deposited: 8500 })).toEqual({ expected: 8500, still: 0 });
  });
  it("does not deduct expenses: they leave the petty box, funded by the top-up", () => {
    expect(depositFigure({ cash: 10000, refund: 0, topups: 0, deposited: 0 }).expected).toBe(10000);
  });
});

describe("rewardTotals", () => {
  const days = [
    { d: "2026-11-30", rewards: { n: 1, amt: 750 } },
    { d: "2026-12-01", rewards: { n: 2, amt: 2750 } },
    { d: "2026-12-02", rewards: { n: 1, amt: 1000 } },
  ];
  const entry = (amount: number, date: string, purchaseDate = "", category = "reward") => ({ type: "expense", amount, date, category, purchaseDate });
  it("counts earned by sales day and paid by purchase day, within the range", () => {
    const paid = [entry(2000, "2026-12-03", "2026-12-01"), entry(750, "2026-12-01", "2026-11-30"), entry(500, "2026-12-02", "", "0003")];
    expect(rewardTotals(days, paid, "2026-12-01", "2026-12-07")).toEqual({ earned: 3750, earnedCount: 3, paid: 2000, paidCount: 1, unpaid: 1750 });
  });
  it("never shows a negative amount still to pay", () => {
    expect(rewardTotals(days, [entry(9000, "2026-12-02")], "2026-12-01", "2026-12-07").unpaid).toBe(0);
  });
});

describe("isDuplicateEntry", () => {
  const book = [{ type: "deposit", date: "2026-12-07", amount: 4684, at: "2026-12-07 13:36:49", ref: "74688235" }];
  it("refuses the same deposit (day, amount, bank reference) saved again later", () => {
    expect(isDuplicateEntry(book, { type: "deposit", date: "2026-12-07", amount: 4684, ref: " 74688235" }, "2026-12-07 18:00:00")).toBe(true);
  });
  it("refuses any repeat of the same kind, day and amount within two minutes", () => {
    const topup = [{ type: "petty_topup", date: "2026-12-07", amount: 7176, at: "2026-12-07 15:47:45" }];
    expect(isDuplicateEntry(topup, { type: "petty_topup", date: "2026-12-07", amount: 7176 }, "2026-12-07 15:48:08")).toBe(true);
    expect(isDuplicateEntry(topup, { type: "petty_topup", date: "2026-12-07", amount: 7176 }, "2026-12-07 16:10:00")).toBe(false);
  });
  it("allows one slip split over several days, and ignores voided entries", () => {
    expect(isDuplicateEntry(book, { type: "deposit", date: "2026-12-06", amount: 4684, ref: "74688235" }, "2026-12-07 13:36:55")).toBe(false);
    expect(isDuplicateEntry([{ ...book[0], void: true }], { type: "deposit", date: "2026-12-07", amount: 4684, ref: "74688235" }, "2026-12-07 13:36:55")).toBe(false);
  });
});

describe("rewardDue", () => {
  const purchase = { reward: 2000, bills: ["SMDT-051226-0007", "SMDT-051226-0008"] };
  it("is the full reward when nothing is recorded", () => {
    expect(rewardDue(purchase, [])).toEqual({ paid: 0, due: 2000 });
  });
  it("subtracts rewards recorded on any bill of the purchase, but not voided ones", () => {
    const book = [
      { type: "expense", category: "reward", bills: ["smdt-051226-0008"], amount: 750 },
      { type: "expense", category: "reward", bills: ["SMDT-051226-0007"], amount: 1250, void: true },
      { type: "expense", category: "0003", bills: ["SMDT-051226-0007"], amount: 300 },
    ];
    expect(rewardDue(purchase, book)).toEqual({ paid: 750, due: 1250 });
  });
  it("is zero once paid in full", () => {
    expect(rewardDue(purchase, [{ type: "expense", category: "reward", bills: ["SMDT-051226-0007"], amount: 2000 }]).due).toBe(0);
  });
});
