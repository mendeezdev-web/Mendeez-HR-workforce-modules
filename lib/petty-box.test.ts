import { describe, expect, it } from "vitest";
import type { PettyBoxEntry } from "@/lib/types";
import { countBeforeBaseline, pettyPendingNow, pettyRun, pettyShort, voidWouldShort } from "@/lib/petty-box";

let seq = 0;
const e = (type: string, date: string, amount: number, extra: Partial<PettyBoxEntry> = {}): PettyBoxEntry => ({ id: `E${++seq}`, type, date, at: `${date} 12:00:${String(seq % 60).padStart(2, "0")}`, amount, ...extra });
const count = (date: string, petty: number, at = `${date} 09:00:00`): PettyBoxEntry => ({ id: `C${++seq}`, type: "count", date, at, amount: 0, petty });

// A shop counted on 20 Sep with Rs 5,000 in the box. November: 20,000 taken from sales, 12,000 spent. December: 8,000
// taken, 3,000 spent, and 10,000 of the November leftover deposited on the 3rd.
const book = [
  count("2026-09-20", 5000),
  e("petty_topup", "2026-11-05", 20000),
  e("expense", "2026-11-10", 12000),
  e("petty_topup", "2026-12-02", 8000),
  e("petty_deposit", "2026-12-03", 10000),
  e("expense", "2026-12-04", 3000),
];

describe("pettyRun", () => {
  it("is null before the shop's first count", () => {
    expect(pettyRun([e("petty_topup", "2026-12-02", 100)], "2026-12-01", "2026-12-10")).toBeNull();
  });

  it("before the monthly rule the box is one running balance with nothing pending", () => {
    const run = pettyRun(book, "2026-11-01", "2026-11-30")!;
    expect(run.now).toEqual({ box: 13000, pending: 0, current: 13000 });
    expect(run.month).toMatchObject({ opening: 5000, topups: 20000, expenses: 12000, closing: 13000, movedToPending: 0 });
    expect(run.pendingMonth).toEqual({ leftover: 0, deposited: 0, pendingNow: 0 });
  });

  it("on 1 December last month's leftover becomes the pending deposit and this month starts at zero", () => {
    const run = pettyRun(book, "2026-12-01", "2026-12-02")!;
    expect(run.now).toEqual({ box: 21000, pending: 13000, current: 8000 });
    expect(run.month).toMatchObject({ opening: 0, topups: 8000, closing: 8000 });
    expect(run.pendingMonth).toEqual({ leftover: 13000, deposited: 0, pendingNow: 13000 });
  });

  it("a deposit comes out of the pending money; the box a count finds is both figures together", () => {
    const run = pettyRun(book, "2026-12-01", "2026-12-10")!;
    expect(run.now).toEqual({ box: 8000, pending: 3000, current: 5000 });
    expect(run.month).toMatchObject({ opening: 0, topups: 8000, expenses: 3000, bankedFromMonth: 0, closing: 5000 });
    expect(run.pendingMonth).toEqual({ leftover: 13000, deposited: 10000, pendingNow: 3000 });
    expect(pettyPendingNow(book, "2026-12-10")).toBe(3000);
  });

  it("a deposit larger than the pending money takes the rest out of this month's cash", () => {
    const run = pettyRun([...book, e("petty_deposit", "2026-12-06", 4000)], "2026-12-01", "2026-12-10")!;
    expect(run.now).toEqual({ box: 4000, pending: 0, current: 4000 });
    expect(run.month).toMatchObject({ bankedFromMonth: 1000, closing: 4000 });
  });

  it("early on the 1st, with no day on record yet, the whole box is already pending", () => {
    const run = pettyRun(book.slice(0, 3), "2026-12-01", "2026-12-01")!;
    expect(run.now).toEqual({ box: 13000, pending: 13000, current: 0 });
    expect(run.pendingMonth).toEqual({ leftover: 13000, deposited: 0, pendingNow: 13000 });
    expect(run.month).toMatchObject({ opening: 0, closing: 0 });
  });

  it("a till day with no petty entry still rolls the month on that day", () => {
    const run = pettyRun(book.slice(0, 3), "2026-12-01", "2026-12-05", ["2026-12-01", "2026-12-02"])!;
    expect(run.at.get("2026-12-01")).toEqual({ box: 13000, pending: 13000, current: 0 });
  });

  it("a look-back over two months shows what moved to pending in between", () => {
    const run = pettyRun(book, "2026-11-01", "2026-12-10")!;
    expect(run.month).toMatchObject({ opening: 5000, movedToPending: 13000, closing: 5000 });
  });

  it("ignores voided entries and entries recorded before the count on the count day", () => {
    const early = e("expense", "2026-09-20", 700, { at: "2026-09-20 08:00:00" });
    const late = e("expense", "2026-09-20", 300, { at: "2026-09-20 18:00:00" });
    const run = pettyRun([count("2026-09-20", 5000), early, late, e("expense", "2026-09-21", 999, { void: true })], "2026-09-01", "2026-09-30")!;
    expect(run.now!.box).toBe(4700);
  });

  it("finance corrections to the petty box move this month's figure", () => {
    const run = pettyRun([...book, e("correction", "2026-12-05", -500, { target: "petty" }), e("correction", "2026-12-05", 9999, { target: "drawer" })], "2026-12-01", "2026-12-10")!;
    expect(run.now).toEqual({ box: 7500, pending: 3000, current: 4500 });
  });
});

describe("pettyShort (the overspend lock)", () => {
  it("lets an expense through that this month's cash can pay", () => {
    expect(pettyShort(book, { date: "2026-12-08", amount: 5000, at: "2026-12-08 10:00:00" }, "2026-12-10")).toBeNull();
  });
  it("refuses one that it cannot, saying what the box held: the pending deposit is not spending money", () => {
    expect(pettyShort(book, { date: "2026-12-08", amount: 6000, at: "2026-12-08 10:00:00" }, "2026-12-10")).toEqual({ balance: 5000, shortBy: 1000, day: "2026-12-08" });
  });
  it("a back-dated expense cannot leave an earlier day below zero", () => {
    // on 2 Dec the box held 8,000 of this month's cash; 3,000 was spent on the 4th
    expect(pettyShort(book, { date: "2026-12-02", amount: 6000, at: "2026-12-10 10:00:00" }, "2026-12-10")).toEqual({ balance: 5000, shortBy: 1000, day: "2026-12-04" });
  });
  it("judges nothing before the first count", () => {
    expect(pettyShort([], { date: "2026-12-08", amount: 6000, at: "2026-12-08 10:00:00" }, "2026-12-10")).toBeNull();
  });
});

describe("voidWouldShort", () => {
  it("refuses the void of a top-up that was already spent", () => {
    const topup = book[3];
    expect(voidWouldShort(book, { id: topup.id!, type: topup.type, date: topup.date }, "2026-12-10")).toEqual({ balance: -3000, day: "2026-12-04" });
  });
  it("allows it when the box stays at zero or above, and never judges other kinds of entry", () => {
    const spare = e("petty_topup", "2026-12-09", 2000);
    expect(voidWouldShort([...book, spare], { id: spare.id!, type: spare.type, date: spare.date }, "2026-12-10")).toBeNull();
    const expense = book[5];
    expect(voidWouldShort(book, { id: expense.id!, type: expense.type, date: expense.date }, "2026-12-10")).toBeNull();
  });
});

describe("countBeforeBaseline", () => {
  it("refuses a count dated before the shop's first count", () => {
    expect(countBeforeBaseline(book, "2026-09-19")).toBe(true);
    expect(countBeforeBaseline(book, "2026-09-20")).toBe(false);
    expect(countBeforeBaseline([], "2026-09-19")).toBe(false);
  });
});
