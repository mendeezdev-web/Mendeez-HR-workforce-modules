import { describe, expect, it } from "vitest";
import { compareOldNew, dayState, ITEMS, passMark, type Group } from "@/lib/finance/old-new";
import { addDays } from "@/lib/finance/periods";
import type { OldNewSide, TieoutLine, TieoutLineNew } from "@/lib/types";

const DAY = "2026-12-28";
const OCEAN = "00100010003";
type Rows = Exclude<OldNewSide, { why: string }>;
const side = (rows: [string, string, number][], at = "2026-12-29 06:01"): Rows => ({ at, rows: rows.map(([d, shop, v]) => ({ d, shop, v })) });
const both = () => ({
  shops: { old: side([["2026-12-01", OCEAN, 40_000], [DAY, OCEAN, 100_000]]), now: side([["2026-12-01", OCEAN, 40_000], [DAY, OCEAN, 100_000]]) },
  online: { old: side([[DAY, "", 200_000]]), now: side([[DAY, "", 200_000]]) },
  all: { old: side([[DAY, "", 300_000]]), now: side([[DAY, "", 300_000]]) },
});
const compare = (change?: (s: Record<Group, { old: OldNewSide; now: OldNewSide }>) => void, names = {}) => {
  const s = both();
  change?.(s);
  return compareOldNew(DAY, s, names);
};
const one = (lines: TieoutLineNew[], item: string) => lines.filter((l) => l.item === item);
let id = 0;
const stored = (lines: TieoutLineNew[], reason = ""): TieoutLine[] =>
  lines.map((l) => ({ ...l, id: ++id, reasons: reason && l.counts ? [{ id: 1, reason, by_name: "Shoaib", by_email: "s@example.com", at: "" }] : [] }));

describe("comparing a closed day", () => {
  it("two sides that agree give one line for each figure, all the same", () => {
    const lines = compare();
    expect(lines.map((l) => l.item)).toEqual(ITEMS);
    expect(lines.every((l) => l.status === "same" && !l.counts)).toBe(true);
    expect(one(lines, "shops_month")[0]).toMatchObject({ old_value: 140_000, new_value: 140_000, shop_name: "Ocean Mall" });
  });
  it("keeps every difference, and only one over the limit has to be explained", () => {
    const small = one(compare((s) => ((s.shops.now as Rows).rows[1].v += 5)), "shops_day")[0];
    expect(small).toMatchObject({ status: "different", difference: 5, counts: false });
    const big = one(compare((s) => ((s.shops.now as Rows).rows[1].v -= 2_001)), "shops_day")[0];
    expect(big).toMatchObject({ status: "different", old_value: 100_000, new_value: 97_999, difference: -2_001, counts: true });
  });
  it("a shop only the old dashboard knows is a difference, under its old name", () => {
    const lines = compare((s) => void (s.shops.old as Rows).rows.push({ d: DAY, shop: "X9", v: 7_000 }), { X9: "Karim Block" });
    expect(one(lines, "shops_day").find((l) => l.shop_code === "X9")).toMatchObject({ shop_name: "Karim Block", old_value: 7_000, new_value: 0, counts: true });
  });
  it("a change to an earlier day of the month shows in the month to date", () => {
    const lines = compare((s) => ((s.shops.now as Rows).rows[0].v += 9_000));
    expect(one(lines, "shops_day")[0].status).toBe("same");
    expect(one(lines, "shops_month")[0]).toMatchObject({ difference: 9_000, counts: true });
  });
  it.each<[string, (s: Record<Group, { old: OldNewSide; now: OldNewSide }>) => void, string]>([
    ["the old file cannot be read", (s) => (s.online.old = { why: "ecom_summary.json is not there." }), "Old dashboard: ecom_summary.json is not there."],
    ["GTech did not answer", (s) => (s.online.now = { why: "GTech did not answer." }), "New dashboard: GTech did not answer."],
    ["the old file was saved before the day was over", (s) => ((s.online.old as Rows).at = "2026-12-28 21:15"), "Old dashboard: last refreshed 2026-12-28 21:15, before the day was over."],
    ["the file does not say when", (s) => ((s.online.old as Rows).at = ""), "Old dashboard: does not say when it was refreshed."],
    ["the two were read more than 3 hours apart", (s) => ((s.online.now as Rows).at = "2026-12-29 09:02"), "Read too far apart: old 2026-12-29 06:01, new 2026-12-29 09:02. Past days can still change in between."],
    ["one side does not have the day yet", (s) => ((s.online.now as Rows).rows[0].d = "2026-12-27"), "New dashboard: has no sales for this day."],
  ])("not compared, with the reason: %s", (_n, change, why) => {
    const lines = compare(change);
    for (const item of ["online_day", "online_month"]) expect(one(lines, item)).toMatchObject([{ status: "not_compared", old_value: null, difference: null, why }]);
    expect(one(lines, "shops_day")[0].status).toBe("same");
    expect(dayState(stored(lines))).toBe("not_compared");
  });
  it("a day with no sales on either side was compared: nothing was sold", () => {
    const lines = compare((s) => { for (const x of [s.online.old, s.online.now]) (x as Rows).rows[0].d = "2026-12-27"; });
    expect(one(lines, "online_day")).toMatchObject([{ status: "same", old_value: 0, new_value: 0 }]);
  });
  it("the same finding has the same key, a new finding another", () => {
    const keys = (l: TieoutLineNew[]) => l.map((x) => x.line_key);
    expect(keys(compare())).toEqual(keys(compare()));
    expect(new Set(keys(compare())).size).toBe(6);
    expect(keys(compare((s) => ((s.all.now as Rows).rows[0].v += 1))).filter((k) => !keys(compare()).includes(k))).toHaveLength(2);
  });
});

describe("what a day amounts to", () => {
  const off = () => compare((s) => ((s.shops.now as Rows).rows[1].v -= 9_000));
  it("no run, clean, open, explained", () => {
    expect(dayState([])).toBe("missing");
    expect(dayState(stored(compare()))).toBe("clean");
    expect(dayState(stored(off()))).toBe("open");
    expect(dayState(stored(off(), "late bill"))).toBe("explained");
  });
  it("a small difference needs no reason", () => {
    expect(dayState(stored(compare((s) => ((s.shops.now as Rows).rows[1].v += 5))))).toBe("clean");
  });
  it("a second run that agrees does not take the first difference away", () => {
    expect(dayState([...stored(off()), ...stored(compare())])).toBe("open");
    expect(dayState([...stored(off(), "late bill"), ...stored(compare())])).toBe("explained");
  });
  it("a second run can compare what the first could not", () => {
    const first = compare((s) => (s.online.old = { why: "x" }));
    expect(dayState([...stored(first), ...stored(compare())])).toBe("clean");
  });
  it("a new difference after an explained one needs its own reason", () => {
    const worse = compare((s) => ((s.shops.now as Rows).rows[1].v -= 90_000));
    expect(dayState([...stored(off(), "late bill"), ...stored(worse)])).toBe("open");
  });
});

describe("the pass mark", () => {
  // Friday 15 January 2027: the 14 days are 1 to 14 January, with Sundays on the 3rd and the 10th, so 12 working days.
  const TODAY = "2027-01-15";
  const clean = compare();
  const open = compare((s) => ((s.shops.now as Rows).rows[1].v -= 9_000));
  const on = (day: string, lines: TieoutLineNew[], reason = "") => stored(lines.map((l) => ({ ...l, day })), reason);
  const book = (change: Record<string, TieoutLine[] | null> = {}) =>
    Array.from({ length: 14 }, (_, i) => addDays("2027-01-01", i)).flatMap((d) => (d in change ? (change[d] ?? []) : on(d, clean)));

  it("counts the working days, not the Sundays", () => {
    expect(passMark(book(), TODAY)).toMatchObject({ from: "2027-01-01", to: "2027-01-14", since: "2027-01-01", clean: 12, passed: true });
  });
  it("an unexplained difference starts the count again", () => {
    expect(passMark(book({ "2027-01-05": on("2027-01-05", open) }), TODAY)).toMatchObject({ since: "2027-01-06", clean: 8, passed: false });
  });
  it("its reason puts the days back", () => {
    expect(passMark(book({ "2027-01-05": on("2027-01-05", open, "late bill") }), TODAY)).toMatchObject({ clean: 12, passed: true });
  });
  it("on the first two days it still leaves ten", () => {
    expect(passMark(book({ "2027-01-02": on("2027-01-02", open) }), TODAY)).toMatchObject({ since: "2027-01-03", clean: 10, passed: true });
  });
  it("an unexplained difference on a Sunday counts too", () => {
    expect(passMark(book({ "2027-01-10": on("2027-01-10", open) }), TODAY)).toMatchObject({ since: "2027-01-11", clean: 4, passed: false });
  });
  it("a day without a run, or not compared, is never a clean day, and does not start the count again", () => {
    const half = compare((s) => (s.all.old = { why: "x" }));
    expect(passMark(book({ "2027-01-05": null }), TODAY)).toMatchObject({ since: "2027-01-01", clean: 11 });
    expect(passMark(book({ "2027-01-05": null, "2027-01-06": on("2027-01-06", half), "2027-01-07": null }), TODAY)).toMatchObject({ clean: 9, passed: false });
  });
  it("a missed Sunday costs nothing", () => {
    expect(passMark(book({ "2027-01-03": null }), TODAY).clean).toBe(12);
  });
  it("days before the 14 are listed when asked, and never counted", () => {
    const r = passMark([...on("2026-12-31", clean), ...book({ "2027-01-01": null })], TODAY, 31);
    expect(r.days).toHaveLength(31);
    expect(r).toMatchObject({ from: "2027-01-01", clean: 11 });
  });
  it("started on the 4th: ten good working days are there on the 14th, but the 14 days end on the 17th", () => {
    const since4 = (to: number) => Array.from({ length: to - 3 }, (_, i) => addDays("2027-01-04", i)).flatMap((d) => on(d, clean));
    expect(passMark(since4(14), "2027-01-15")).toMatchObject({ clean: 10, full: false, passed: false });
    expect(passMark(since4(17), "2027-01-18")).toMatchObject({ from: "2027-01-04", to: "2027-01-17", clean: 12, full: true, passed: true });
  });
  it("nothing stored yet is not a pass", () => {
    expect(passMark([], TODAY)).toMatchObject({ clean: 0, passed: false });
  });
});
