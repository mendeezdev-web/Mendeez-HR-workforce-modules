import { describe, expect, it } from "vitest";
import type { CashRuleEntry } from "@/lib/types";
import { addRefusal, depositFigure, isDuplicateEntry, pettyMonthClosed, rewardDue, rewardTotals, voidRefusal } from "@/lib/shop-cash-rules";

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

// ---- what a shop may void or record, and how far back (the live dashboard's rules) ----

const entry = (over: Partial<CashRuleEntry>): CashRuleEntry => ({ id: "018-00001", type: "expense", date: "2026-12-10", at: "2026-12-10 12:00:00", void: false, ofId: "", category: "", ...over });
const TODAY = "2026-12-16";

describe("pettyMonthClosed", () => {
  it("keeps this month open", () => {
    expect(pettyMonthClosed("2026-12-01", "2026-12-16")).toBe(false);
  });
  it("keeps last month open for the first 3 days of the next, then closes it", () => {
    expect(pettyMonthClosed("2026-11-28", "2026-12-03")).toBe(false);
    expect(pettyMonthClosed("2026-11-28", "2026-12-04")).toBe(true);
  });
  it("closes anything older, and handles the January turn", () => {
    expect(pettyMonthClosed("2026-10-31", "2026-12-02")).toBe(true);
    expect(pettyMonthClosed("2026-12-31", "2027-01-03")).toBe(false);
    expect(pettyMonthClosed("2026-12-31", "2027-01-04")).toBe(true);
  });
});

describe("voidRefusal", () => {
  const count = entry({ id: "018-00000", type: "count", date: "2026-09-15" });

  it("lets a shop void its own recent expense", () => {
    const e = entry({});
    expect(voidRefusal([count, e], e, false, TODAY)).toBe("");
  });
  it("refuses an entry that is already void, and a void record itself, even for finance", () => {
    expect(voidRefusal([], entry({ void: true }), true, TODAY)).toBe("void");
    expect(voidRefusal([], entry({ type: "void" }), true, TODAY)).toBe("void");
  });
  it("refuses finance's own records to a shop", () => {
    expect(voidRefusal([], entry({ type: "verify" }), false, TODAY)).toBe("voidtype");
    expect(voidRefusal([], entry({ type: "reward_review" }), false, TODAY)).toBe("voidtype");
  });
  it("refuses an entry older than 31 days, and allows the 31st day", () => {
    expect(voidRefusal([], entry({ type: "deposit", date: "2026-11-15" }), false, TODAY)).toBe("");
    expect(voidRefusal([], entry({ type: "deposit", date: "2026-11-14" }), false, TODAY)).toBe("voidold");
  });
  it("refuses a petty entry of a closed month", () => {
    expect(voidRefusal([], entry({ type: "petty_topup", date: "2026-11-30" }), false, TODAY)).toBe("voidclosed");
    // a deposit is not part of the petty record, so the month close does not hold it
    expect(voidRefusal([], entry({ type: "deposit", date: "2026-11-30" }), false, TODAY)).toBe("");
  });
  it("refuses a day finance has verified, unless that verify was voided", () => {
    const e = entry({ date: "2026-12-10" });
    expect(voidRefusal([entry({ id: "v1", type: "verify", date: "2026-12-12" })], e, false, TODAY)).toBe("voidverified");
    expect(voidRefusal([entry({ id: "v1", type: "verify", date: "2026-12-12", void: true })], e, false, TODAY)).toBe("");
    expect(voidRefusal([entry({ id: "v1", type: "verify", date: "2026-12-09" })], e, false, TODAY)).toBe("");
  });
  it("refuses a deposit matched to the bank, a settled card day and a reviewed reward", () => {
    const dep = entry({ id: "d1", type: "deposit" });
    expect(voidRefusal([entry({ id: "m1", type: "deposit_matched", ofId: "d1" })], dep, false, TODAY)).toBe("voidmatched");
    const card = entry({ id: "c1", type: "card_settlement" });
    expect(voidRefusal([entry({ id: "s1", type: "card_settled", date: card.date })], card, false, TODAY)).toBe("voidsettled");
    const reward = entry({ id: "r1", category: "reward" });
    expect(voidRefusal([entry({ id: "rr", type: "reward_review", ofId: "r1" })], reward, false, TODAY)).toBe("voidreviewed");
  });
  it("refuses the opening count but allows a later count", () => {
    const first = entry({ id: "k1", type: "count", date: "2026-12-01" });
    const later = entry({ id: "k2", type: "count", date: "2026-12-10" });
    expect(voidRefusal([first, later], first, false, TODAY)).toBe("voidgolive");
    expect(voidRefusal([first, later], later, false, TODAY)).toBe("");
  });
  it("lets finance void anything that is still live", () => {
    const old = entry({ type: "verify", date: "2026-01-01" });
    expect(voidRefusal([old], old, true, TODAY)).toBe("");
  });
});

describe("addRefusal", () => {
  const count = entry({ id: "018-00000", type: "count", date: "2026-09-15" });

  it("lets a shop record today's entries once it has an opening count", () => {
    expect(addRefusal([count], "deposit", TODAY, false, TODAY)).toBe("");
  });
  it("refuses cash movements before the opening count, but not a count or a card settlement", () => {
    expect(addRefusal([], "expense", TODAY, false, TODAY)).toBe("golive");
    expect(addRefusal([{ ...count, void: true }], "deposit", TODAY, false, TODAY)).toBe("golive");
    expect(addRefusal([], "count", TODAY, false, TODAY)).toBe("");
    expect(addRefusal([], "card_settlement", TODAY, false, TODAY)).toBe("");
  });
  it("refuses a day more than 31 days back", () => {
    expect(addRefusal([count], "deposit", "2026-11-15", false, TODAY)).toBe("");
    expect(addRefusal([count], "deposit", "2026-11-14", false, TODAY)).toBe("backdate");
  });
  it("refuses a petty entry into a closed month", () => {
    expect(addRefusal([count], "expense", "2026-11-30", false, TODAY)).toBe("closed");
  });
  it("exempts finance from all of them", () => {
    expect(addRefusal([], "expense", "2026-01-01", true, TODAY)).toBe("");
  });
});
