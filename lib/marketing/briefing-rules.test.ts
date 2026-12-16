import { describe, expect, it } from "vitest";
import type { BriefingDoc, DayRow } from "@/lib/types";
import { briefingBlocks, buildContext, dateLabel, keepLatest, splitBold } from "./briefing-rules";
import { pulseFor } from "./pulse-rules";

describe("dateLabel", () => {
  it("writes the day the prompt asks for", () => {
    expect(dateLabel("2026-05-27")).toBe("27 May 2026");
    expect(dateLabel("2026-12-04")).toBe("4 Dec 2026");
  });
});

describe("buildContext", () => {
  const rows: DayRow[] = [
    { d: "2026-12-03", orders: 7, revenue: 7000 },
    { d: "2026-12-04", orders: 14, revenue: 21000 },
  ];
  const pulse = pulseFor(rows, "2026-12-05");

  it("labels the briefing with yesterday, and gives yesterday's numbers", () => {
    const c = buildContext("2026-12-05", pulse, null);
    expect(c.date_label).toBe("4 Dec 2026");
    expect(c.yesterday).toEqual({ revenue_pkr: 21000, orders: 14, aov_pkr: 1500 });
  });
  it("says the inventory check is not available, and never that stock is healthy", () => {
    const c = buildContext("2026-12-05", pulse, null);
    expect(String(c.low_stock_status)).toMatch(/Not available/);
    expect(JSON.stringify(c)).not.toMatch(/healthy/);
  });
  it("sends no campaigns when Meta is not connected", () => {
    expect(buildContext("2026-12-05", pulse, null).meta_campaigns).toBeNull();
  });
  it("rounds campaign ROAS and spend, and keeps the period", () => {
    const c = buildContext("2026-12-05", pulse, {
      period: "last 7 days",
      campaigns: [{ name: "Catalog", status: "ACTIVE", spend: 1234.6, purchases: 3.4, roas: 2.3456 }],
    });
    expect(c.meta_campaigns).toEqual({
      period: "last 7 days",
      active_campaigns: [{ name: "Catalog", status: "ACTIVE", spend_pkr: 1235, purchases: 3, roas: 2.35 }],
    });
  });
});

describe("keepLatest", () => {
  const entry = (n: number) => ({ generated_at: "t", text: String(n), numbers: { yesterday_revenue: 0, yesterday_orders: 0, day_vs_7d_pct: null } });
  it("keeps the newest days and drops the rest", () => {
    const doc: BriefingDoc = { days: {} };
    for (let i = 1; i <= 16; i++) doc.days[`2026-12-${String(i).padStart(2, "0")}`] = entry(i);
    const kept = Object.keys(keepLatest(doc, 14).days);
    expect(kept).toHaveLength(14);
    expect(kept[0]).toBe("2026-12-03");
    expect(kept[13]).toBe("2026-12-16");
  });
  it("leaves a short history alone", () => {
    const doc: BriefingDoc = { days: { "2026-12-01": entry(1) } };
    expect(keepLatest(doc)).toEqual(doc);
  });
});

describe("briefingBlocks", () => {
  it("reads headings, bullets, italics and paragraphs", () => {
    const md = "# Mendeez Daily Briefing — 4 Dec 2026\n\n*For the modern-day man.*\n\n**1. Yesterday's Pulse**\nRevenue was up.\n\n- Scale Catalog\n## Close\n";
    expect(briefingBlocks(md)).toEqual([
      { kind: "h1", text: "Mendeez Daily Briefing — 4 Dec 2026" },
      { kind: "p", text: "For the modern-day man." },
      { kind: "p", text: "**1. Yesterday's Pulse**" },
      { kind: "p", text: "Revenue was up." },
      { kind: "li", text: "Scale Catalog" },
      { kind: "h2", text: "Close" },
    ]);
  });
});

describe("splitBold", () => {
  it("splits the bold runs from the rest, in order", () => {
    expect(splitBold("Plain **bold** and **more**.")).toEqual([
      { text: "Plain ", bold: false },
      { text: "bold", bold: true },
      { text: " and ", bold: false },
      { text: "more", bold: true },
      { text: ".", bold: false },
    ]);
  });
  it("returns the text whole when there is no bold", () => {
    expect(splitBold("just text")).toEqual([{ text: "just text", bold: false }]);
  });
});
