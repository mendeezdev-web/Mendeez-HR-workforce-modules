import { describe, expect, it } from "vitest";
import type { MonthlyDoc } from "@/lib/types";
import { buildMonthlyContext, keepLatestReports, monthBounds, pctChange, previousMonth, reportBlocks, summarizeMonth } from "./monthly-rules";

describe("monthBounds", () => {
  it("gives the first and last day, and the length, of a month", () => {
    expect(monthBounds("2026-02")).toEqual({ month: "2026-02", first: "2026-02-01", last: "2026-02-28", days: 28, label: "February 2026" });
    expect(monthBounds("2028-02")?.days).toBe(29);
  });
  it("refuses a bad month", () => {
    expect(monthBounds("2026-13")).toBeNull();
    expect(monthBounds("May 2026")).toBeNull();
  });
});

describe("previousMonth", () => {
  it("steps back across a year", () => {
    expect(previousMonth("2026-01")).toBe("2025-12");
    expect(previousMonth("2026-11")).toBe("2026-10");
  });
});

describe("summarizeMonth", () => {
  const full = Array.from({ length: 30 }, (_, i) => ({ d: `2026-11-${String(i + 1).padStart(2, "0")}`, orders: 2, revenue: 5000 }));

  it("sums a month whose every day is present", () => {
    const s = summarizeMonth(full, "2026-11");
    expect(s).toEqual({ month: "2026-11", days: 30, orders: 60, revenue: 150000, aov: 2500 });
  });

  it("refuses a month with a missing day rather than reporting a partial total", () => {
    expect(summarizeMonth(full.slice(1), "2026-11")).toBeNull();
  });

  it("leaves AOV blank when there are no orders", () => {
    const zero = full.map((r) => ({ ...r, orders: 0, revenue: 0 }));
    expect(summarizeMonth(zero, "2026-11")?.aov).toBeNull();
  });
});

describe("pctChange", () => {
  it("gives the change in percent to one decimal place", () => {
    expect(pctChange(110, 100)).toBe(10);
    expect(pctChange(90, 120)).toBe(-25);
  });
  it("is blank without a base", () => {
    expect(pctChange(5, 0)).toBeNull();
    expect(pctChange(5, null)).toBeNull();
  });
});

describe("buildMonthlyContext", () => {
  const target = monthBounds("2026-11")!;
  const priorBounds = monthBounds("2026-10")!;
  const current = { month: "2026-11", days: 30, orders: 60, revenue: 150000, aov: 2500 };

  it("leaves Meta, units, UPT and YoY blank for a past month", () => {
    const ctx = buildMonthlyContext({ target, current, prior: null, priorBounds });
    expect(ctx.numbers.current.meta_spend_pkr).toBeNull();
    expect(ctx.numbers.current.upt).toBeNull();
    expect(ctx.numbers.delta_yoy_pct).toBeNull();
    expect(ctx.prior_available).toBe(false);
    expect(ctx.numbers.prior).toBeNull();
  });

  it("works out month-on-month change when the prior month is there", () => {
    const prior = { month: "2026-10", days: 31, orders: 50, revenue: 120000, aov: 2400 };
    const ctx = buildMonthlyContext({ target, current, prior, priorBounds });
    expect(ctx.numbers.delta_mom_pct.online_orders).toBe(20);
    expect(ctx.numbers.delta_mom_pct.online_revenue).toBe(25);
  });
});

describe("keepLatestReports", () => {
  it("keeps the newest reports", () => {
    const reports: MonthlyDoc["reports"] = {};
    for (let m = 1; m <= 14; m++) reports[`2025-${String(m).padStart(2, "0")}`] = { generated_at: "", month: "", label: "", text: "", numbers: { orders: 0, revenue: 0, aov: null } };
    const kept = keepLatestReports({ reports });
    expect(Object.keys(kept.reports)).toHaveLength(12);
    expect(kept.reports["2025-14"]).toBeDefined();
    expect(kept.reports["2025-01"]).toBeUndefined();
  });
});

describe("reportBlocks", () => {
  it("reads headings, lists, paragraphs and a table", () => {
    const md = ["# Title", "## 1. Headline", "A paragraph.", "- item", "", "| Metric | Last month |", "|---|---:|", "| Orders | 60 |", "Closing line."].join("\n");
    const blocks = reportBlocks(md);
    expect(blocks.map((b) => b.kind)).toEqual(["h1", "h2", "p", "li", "table", "p"]);
    const table = blocks[4];
    expect(table.kind === "table" && table.header).toEqual(["Metric", "Last month"]);
    expect(table.kind === "table" && table.rows).toEqual([["Orders", "60"]]);
  });
});
