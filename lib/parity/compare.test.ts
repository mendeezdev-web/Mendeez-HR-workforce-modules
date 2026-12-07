import { describe, expect, it } from "vitest";
import { compareTable, compareValues, isClean, parityReport, sumBy } from "./compare";

const key = (r: Record<string, unknown>) => `${r.d}|${r.loc}`;

describe("compareTable", () => {
  it("matches rows by key and reports each differing field", () => {
    const r = compareTable(
      "shop days",
      [{ d: "2026-12-01", loc: "A", s: 100, b: 2 }, { d: "2026-12-01", loc: "B", s: 50, b: 1 }, { d: "2026-12-02", loc: "A", s: 7, b: 1 }],
      [{ d: "2026-12-01", loc: "A", s: 100, b: 2 }, { d: "2026-12-01", loc: "B", s: 55, b: 1 }, { d: "2026-12-03", loc: "A", s: 9, b: 1 }],
      key,
      ["s", "b"],
    );
    expect([r.keysOld, r.keysNew, r.common, r.matched]).toEqual([3, 3, 2, 1]);
    expect(r.diffs).toEqual([{ key: "2026-12-01|B", field: "s", old: 50, new: 55, delta: 5 }]);
    expect(r.onlyOld).toEqual(["2026-12-02|A"]);
    expect(r.onlyNew).toEqual(["2026-12-03|A"]);
    expect(r.totals).toEqual([
      { field: "s", old: 150, new: 155, delta: 5 },
      { field: "b", old: 3, new: 3, delta: 0 },
    ]);
    expect(isClean(r)).toBe(false);
  });

  it("skips a field one app does not carry, and applies the tolerance", () => {
    const r = compareTable("t", [{ d: "x", loc: "y", s: 100, bcd: 4 }], [{ d: "x", loc: "y", s: 100.4 }], key, ["s", "bcd"], { tolerance: 0.5 });
    expect(r.diffs).toEqual([]);
    expect(isClean(r)).toBe(true);
  });

  it("compares text exactly", () => {
    const r = compareTable("t", [{ d: "x", loc: "y", flag: "ok" }], [{ d: "x", loc: "y", flag: "watch" }], key, ["flag"]);
    expect(r.diffs[0]).toMatchObject({ field: "flag", old: "ok", new: "watch", delta: null });
  });
});

describe("compareValues and sumBy", () => {
  it("compares headline figures", () => {
    expect(compareValues("h", { mtd: [10, 10], target: [5, 6] }).diffs).toEqual([{ key: "value", field: "target", old: 5, new: 6, delta: 1 }]);
  });
  it("sums day rows per key", () => {
    expect(sumBy([{ loc: "A", s: 1 }, { loc: "A", s: 2 }, { loc: "B", s: 5 }], (r) => String(r.loc), ["s"])).toEqual([
      { __key: "A", s: 3 },
      { __key: "B", s: 5 },
    ]);
  });
});

describe("parityReport", () => {
  it("lists a clean comparison, a differing one and one that could not run", () => {
    const clean = compareValues("Clean", { a: [1, 1] });
    const dirty = compareValues("Dirty", { a: [1, 3] });
    const text = parityReport("Parity", [clean, dirty, { name: "Broken", error: "no file" }]);
    expect(text).toContain("| ✅ Clean |");
    expect(text).toContain("| ⚠️ Dirty |");
    expect(text).toContain("| Broken | could not run: no file |");
    expect(text).toContain("| value | a | 1 | 3 | 2 |");
    expect(text).toContain("Every compared field matches.");
  });
});
