import { describe, expect, it } from "vitest";
import type { MonthQuery, MonthSalesFeed, MonthSalesRow, OnlineHistory } from "@/lib/types";
import { lastDone, monthToMonth, onlineGaps, readMonthQuery } from "@/lib/month-to-month";

const row = (ym: string, cat: string, shopNet: number, onlineNet = 0): MonthSalesRow => ({ ym, cat, shopNet, shopUnits: shopNet / 10, onlineNet, onlineUnits: onlineNet / 10 });

/** Two years: polo 100 a month last year and 120 this year in the shops; online 50 and 40. Today is 15 March 2026. */
function feed(change: Partial<MonthSalesFeed> = {}): MonthSalesFeed {
  const months = [...Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, "0")}`), "2026-01", "2026-02", "2026-03"];
  return {
    generated: "2026-03-15 10:00",
    today: "2026-03-15",
    rows: months.flatMap((ym) => [row(ym, "Polo", ym < "2026" ? 100 : 120, ym < "2026" ? 50 : 40), ...(ym === "2025-01" ? [row(ym, "Hoodie", 30)] : [])]),
    shopMonths: months,
    onlineOrders: Object.fromEntries(months.map((ym) => [ym, 100])),
    ...change,
  };
}
const fine: OnlineHistory = { months: [{ month: "2025-02", orders: 100, booked: 55 }] };
const ask = (next: Partial<MonthQuery> = {}): MonthQuery => ({ year: 2026, channel: "shops", measure: "net", cat: "", month: 0, growth: 10, ...next });

describe("month to month", () => {
  it("compares finished months only, and never the month in progress", () => {
    const got = monthToMonth(feed(), fine, ask());
    expect(got.done).toBe(2);
    expect(got.lines[0]).toMatchObject({ before: 130, now: 120, state: "done" });
    expect(got.lines[1]).toMatchObject({ before: 100, now: 120, growth: 20 });
    expect(got.lines[2]).toMatchObject({ before: 100, now: 120, growth: null, state: "running" });
    expect(got.lines[3]).toMatchObject({ before: 100, now: null, growth: null, state: "ahead" });
    expect(got.toDate).toMatchObject({ before: 230, now: 240, growth: 4.3 });
  });

  it("plans next year on this year where the month is finished, else on last year, and marks it", () => {
    const got = monthToMonth(feed(), fine, ask());
    expect(got.lines[1].plan).toBeCloseTo(132);
    expect(got.lines[1].planOnLastYear).toBe(false);
    expect(got.lines[2].plan).toBeCloseTo(110);
    expect(got.lines[2].planOnLastYear).toBe(true);
    expect(got.planYear).toBeCloseTo(2 * 132 + 10 * 110);
  });

  it("a category sold in one of the years only is a real zero in the other", () => {
    const got = monthToMonth(feed(), fine, ask({ month: 1 }));
    expect(got.categories).toEqual([
      { cat: "Polo", before: 100, now: 120, growth: 20 },
      { cat: "Hoodie", before: 30, now: 0, growth: -100 },
    ]);
    expect(monthToMonth(feed(), fine, ask({ month: 2 })).categories.map((c) => c.cat)).toEqual(["Polo"]);
  });

  it("the parts add up to the total", () => {
    for (const channel of ["shops", "online", "all"] as const) {
      const got = monthToMonth(feed(), fine, ask({ channel }));
      expect(got.categories.reduce((sum, c) => sum + (c.now ?? 0), 0)).toBe(got.toDate.now);
      expect(got.categories.reduce((sum, c) => sum + (c.before ?? 0), 0)).toBe(got.toDate.before);
    }
  });

  it("an online gap month takes Shopify's total, and has no pieces and no categories", () => {
    const thin = feed();
    thin.onlineOrders["2025-02"] = 3;
    const all = monthToMonth(thin, fine, ask({ channel: "all" }));
    expect(all.lines[1]).toMatchObject({ before: 155, now: 160 });
    expect(all.shopifyMonths).toEqual(["2025-02"]);
    expect(all.categories.find((c) => c.cat === "Polo")).toMatchObject({ before: null, now: 320, growth: null });
    expect(monthToMonth(thin, fine, ask({ channel: "all", measure: "units" })).lines[1].before).toBeNull();
    expect(monthToMonth(thin, fine, ask()).lines[1].before).toBe(100);
  });

  it("a gap that Shopify's history only covers in part is not known", () => {
    const thin = feed();
    thin.onlineOrders["2025-02"] = 3;
    const got = monthToMonth(thin, { months: [{ month: "2025-02", orders: 100, booked: 20, partial: "to 2025-02-10" }] }, ask({ channel: "online" }));
    expect(got.lines[1].before).toBeNull();
    expect(got.unknownMonths).toEqual(["2025-02"]);
    expect(got.toDate.before).toBeNull();
  });

  it("without Shopify's history no online month is shown, and the shops still are", () => {
    for (const history of [null, {}, { months: [] }]) {
      expect(onlineGaps(feed(), history).size).toBe(15);
      expect(monthToMonth(feed(), history, ask({ channel: "all" })).lines.every((l) => l.before == null && l.now == null)).toBe(true);
      expect(monthToMonth(feed(), history, ask()).toDate.now).toBe(240);
    }
  });

  it("a month GTech does not hold is not known, not zero", () => {
    const f = feed();
    const got = monthToMonth({ ...f, rows: f.rows.filter((r) => r.ym !== "2025-02"), shopMonths: f.shopMonths.filter((m) => m !== "2025-02") }, fine, ask());
    expect(got.lines[1]).toMatchObject({ before: null, growth: null });
    expect(got.toDate.before).toBeNull();
  });

  it("an empty feed gives no years and no figures", () => {
    const empty: MonthSalesFeed = { generated: "", today: "2026-03-15", rows: [], shopMonths: [], onlineOrders: {} };
    const got = monthToMonth(empty, null, readMonthQuery({}, empty));
    expect(got.years).toEqual([]);
    expect(got.categories).toEqual([]);
    expect(got.toDate).toEqual({ before: null, now: null, growth: null });
  });

  it("in January the page opens on the year that just ended", () => {
    const f = feed({ today: "2026-01-02" });
    f.shopMonths.unshift("2024-12");
    expect(readMonthQuery({}, f).year).toBe(2025);
    expect(lastDone(2026, "2026-01-02")).toBe(0);
    const got = monthToMonth(f, fine, ask());
    expect(got.toDate.now).toBeNull();
    expect(got.categories).toEqual([]);
  });

  it("reads the address safely", () => {
    const f = feed();
    expect(readMonthQuery({ year: "1999", ch: "x", m: "cost", cat: "nope", month: "13", growth: "abc" }, f)).toEqual(ask({ growth: 15 }));
    expect(readMonthQuery({ ch: "all", m: "units", cat: "Polo", month: "2", growth: "0" }, f)).toEqual(ask({ channel: "all", measure: "units", cat: "Polo", month: 2, growth: 0 }));
    expect(readMonthQuery({ growth: "" }, f).growth).toBe(15);
  });
});
