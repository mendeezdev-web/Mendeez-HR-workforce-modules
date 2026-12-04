import { describe, expect, it } from "vitest";
import { buildUserPrompt, computeSignals, type EcomDay } from "@/lib/cron/morning-watch";
import type { DailyShopRow } from "@/lib/live/retail-daily";

const DHA = "00100010001";
const BADAR = "00100010002";

function row(d: string, loc: string, s: number, ret = 0, u = 10, b = 5): DailyShopRow {
  return { d, loc, b, u, s, disc: 0, ret, rtb: 0, rtu: 0, cap: 0, rv: 0, rb: 0, nc: 0, rc: 0 };
}

// Friday 2026-12-04 is "today" in PKT when asOf is 10:00 PKT that day, so yesterday is Thursday 2026-12-03.
const ASOF = Date.parse("2026-12-04T05:00:00Z");
const DAY = "2026-12-03";

describe("computeSignals", () => {
  it("reports yesterday in PKT and nets returns off sales", () => {
    const shop = [row(DAY, DHA, 10000, 1000), row(DAY, BADAR, 5000, 0)];
    const out = computeSignals({ shopDay: shop, ecomDaily: [], asOf: ASOF });
    expect(out.report_day).toBe(DAY);
    expect((out.retail as { net: number }).net).toBe(14000);
  });

  it("compares with the same weekday over the last four weeks", () => {
    const shop = [row(DAY, DHA, 12000)];
    for (const back of [7, 14, 21, 28]) shop.push(row(addDays(DAY, -back), DHA, 10000));
    const out = computeSignals({ shopDay: shop, ecomDaily: [], asOf: ASOF });
    const retail = out.retail as { same_weekday_avg_net: number; vs_same_weekday_pct: number };
    expect(retail.same_weekday_avg_net).toBe(10000);
    expect(retail.vs_same_weekday_pct).toBe(20);
  });

  it("falls back to the latest earlier day when yesterday has no retail rows", () => {
    const out = computeSignals({ shopDay: [row("2026-12-01", DHA, 900)], ecomDaily: [], asOf: ASOF });
    expect(out.report_day).toBe("2026-12-01");
  });

  it("reports nothing when there is no retail data at all", () => {
    const out = computeSignals({ shopDay: [], ecomDaily: [], asOf: ASOF });
    expect(out.report_day).toBeNull();
    expect(out.note).toBeDefined();
  });

  it("names the best and worst shop against their own 14-day average, and flags zero sales", () => {
    const shop = [row(DAY, DHA, 20000), row(DAY, BADAR, 0)];
    for (let i = 1; i <= 14; i++) {
      shop.push(row(addDays(DAY, -i), DHA, 10000));
      shop.push(row(addDays(DAY, -i), BADAR, 4000));
    }
    const out = computeSignals({ shopDay: shop, ecomDaily: [], asOf: ASOF });
    const stores = out.stores as { best: { store: string }; worst: { store: string }; zero_sales_yesterday: string[] };
    expect(stores.best.store).toBe("DHA Cricket Stadium");
    expect(stores.worst.store).toBe("The Warehouse (Badar)");
    expect(stores.zero_sales_yesterday).toEqual(["The Warehouse (Badar)"]);
  });

  it("keeps e-com separate and labelled as orders placed", () => {
    const ecom: EcomDay[] = [{ d: DAY, orders: 4, revenue: 9000 }];
    const out = computeSignals({ shopDay: [row(DAY, DHA, 1000)], ecomDaily: ecom, asOf: ASOF });
    const e = out.ecom as { orders: number; revenue: number; note: string };
    expect(e.orders).toBe(4);
    expect(e.revenue).toBe(9000);
    expect(e.note).toContain("Not comparable");
  });
});

describe("buildUserPrompt", () => {
  it("carries the facts as JSON after the instruction", () => {
    const out = computeSignals({ shopDay: [row(DAY, DHA, 1000)], ecomDaily: [], asOf: ASOF });
    const prompt = buildUserPrompt(out);
    expect(prompt).toContain("FACTS:");
    expect(prompt).toContain('"report_day": "2026-12-03"');
  });
});

function addDays(day: string, n: number) {
  return new Date(Date.parse(day + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
}
