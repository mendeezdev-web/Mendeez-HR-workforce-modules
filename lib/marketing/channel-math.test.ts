import { describe, expect, it } from "vitest";
import golden from "@/lib/parity/fixtures/channel-golden.json";
import { AD_PLATFORMS, channelTotal, compareRange, lastClickGroup, LAST_CLICK_GROUPS, MAX_RANGE_DAYS, overview, rangeDays, readRange, type CompareMode, type DailyBook } from "@/lib/marketing/channel-math";
import { breakEvenRoas, ceilingStatus, deliveredPoas, deliveredRoas, newCustomerCeiling, profitAfterAds, targetPoas } from "@/lib/marketing/ad-figures";

type OldTotal = { spend: number; orders: number; revenue: number; known: number; days: number; full: boolean; none: boolean; cpa: number | null; roas: number | null };
type Day = Partial<Record<"meta" | "google" | "tiktok" | "snapchat", number[]>> & { shop?: number[]; lc?: number[] };

/** The old report's day rows as the new app's book. The old file has no figure without delivery, so products = revenue here. */
function bookOf(days: Record<string, Day>): DailyBook {
  const book: DailyBook = { platforms: { meta: {}, google: {}, tiktok: {}, snapchat: {} }, shop: {}, lastClick: {} };
  for (const [d, o] of Object.entries(days)) {
    for (const p of AD_PLATFORMS) {
      const r = o[p.key];
      if (r) book.platforms[p.key][d] = { spend: r[0], orders: r[1], revenue: r[2] };
    }
    if (o.shop) book.shop[d] = { orders: o.shop[0], revenue: o.shop[1], products: o.shop[1] };
    if (o.lc) book.lastClick[d] = Object.fromEntries(LAST_CLICK_GROUPS.map((k, i) => [k, o.lc![i]]));
  }
  return book;
}
const book = bookOf(golden.days as unknown as Record<string, Day>);

function same(now: OldTotal, was: OldTotal) {
  for (const k of ["known", "days", "full", "none"] as const) expect(now[k], k).toBe(was[k]);
  for (const k of ["spend", "orders", "revenue"] as const) expect(now[k], k).toBeCloseTo(was[k], 4);
  for (const k of ["cpa", "roas"] as const) {
    if (was[k] == null) expect(now[k], k).toBeNull();
    else expect(now[k], k).toBeCloseTo(was[k]!, 8);
  }
}

describe("the Overview gives the old report's figures for closed periods", () => {
  for (const c of golden.cases) {
    it(`${c.from} to ${c.to}, compare ${c.compare}`, () => {
      const r = readRange("custom", "2026-11-28", c.from, c.to);
      const o = overview(book, r, c.compare as CompareMode);
      expect(o.compare).toEqual(c.old.compare);
      for (const row of o.rows) {
        const was = c.old.channels[row.key] as { now: OldTotal; before: OldTotal };
        same(row, was.now);
        same(row.before!, was.before);
        expect(row.like).toBe(was.now.full && was.before.full);
        expect(row.lastClick).toBeCloseTo(c.old.shop.lc[row.key], 4);
      }
      expect(o.shop.revenue).toBe(c.old.shop.revenue);
      expect(o.shop.orders).toBe(c.old.shop.orders);
      expect(o.shop.aov!).toBeCloseTo(c.old.shop.aov!, 8);
      expect(o.shop.lastClickTotal).toBe(c.old.shop.lcTotal);
      expect(o.shopBefore!.revenue).toBe(c.old.shopBefore!.revenue);
    });
  }
});

describe("profit per rupee", () => {
  it("gives the old trend's delivered figures from the same inputs", () => {
    const t = golden.trend;
    for (const [day, spend, net, mer, poas] of t.rows as [string, number, number, number, number][]) {
      expect(deliveredRoas(net, spend, t.delivered_factor)!, day).toBeCloseTo(mer, 1);
      expect(deliveredPoas(net, spend, t.delivered_factor, t.margin_pct)!, day).toBeCloseTo(poas, 1);
    }
  });
  it("breaks even at exactly 1, in the same place as break-even ROAS", () => {
    const margin = 55;
    const spend = 100_000;
    const sales = (breakEvenRoas(margin)! * spend) / 0.85; // delivered ROAS = break-even
    expect(deliveredPoas(sales, spend, 0.85, margin)!).toBeCloseTo(1, 10);
    expect(profitAfterAds(sales, spend, 0.85, margin)!).toBeCloseTo(0, 5);
  });
  it("sets the target in profit units: 1 + buffer, not break-even ROAS + buffer", () => {
    expect(targetPoas(30)).toBeCloseTo(1.3, 10);
    const old = golden.trend.old_target; // break-even ROAS x 1.3: a sales figure used as a profit target
    expect(old).toBeGreaterThan(2);
    // the same target said in sales units
    expect(targetPoas(30)! * breakEvenRoas(golden.trend.margin_pct)!).toBeCloseTo(old, 1);
  });
  it("is blank, not zero, when an input is missing", () => {
    expect(deliveredPoas(1000, 0, 0.85, 55)).toBeNull();
    expect(deliveredPoas(1000, 100, null, 55)).toBeNull();
    expect(profitAfterAds(1000, null, 0.85, 55)).toBeNull();
    expect(breakEvenRoas(0)).toBeNull();
    expect(targetPoas(undefined)).toBeNull();
  });
  it("judges the cost of a new customer against the ceiling", () => {
    expect(newCustomerCeiling(4000, 50)).toBe(2000);
    expect(ceilingStatus(2000, 50, 2000)).toBe("good");
    expect(ceilingStatus(2900, 50, 2000)).toBe("watch");
    expect(ceilingStatus(3100, 50, 2000)).toBe("over");
    expect(ceilingStatus(100, 3, 2000)).toBe("low_n");
    expect(ceilingStatus(null, 50, 2000)).toBeNull();
  });
});

describe("ranges and unknown days", () => {
  const today = "2026-12-29";
  it("reads the presets as the old report did", () => {
    expect(readRange("7d", today)).toMatchObject({ from: "2026-12-22", to: "2026-12-28" });
    expect(readRange("30d", today)).toMatchObject({ from: "2026-11-29", to: "2026-12-28" });
    expect(readRange("mtd", today)).toMatchObject({ from: "2026-12-01", to: "2026-12-28" });
    expect(readRange("mtd", "2027-01-01")).toMatchObject({ from: "2027-01-01", to: "2027-01-01" });
    expect(readRange("yest", today)).toMatchObject({ from: "2026-12-28", to: "2026-12-28" });
    expect(readRange("nonsense", today).preset).toBe("7d");
  });
  it("keeps a custom range real, in order, short enough and not in the future", () => {
    expect(readRange("custom", today, "2026-12-01", "2027-02-01").to).toBe(today);
    expect(readRange("custom", today, "2026-12-20", "2026-12-10")).toMatchObject({ from: "2026-12-10", to: "2026-12-10" });
    expect(readRange("custom", today, "2026-02-31", "2026-12-10")).toMatchObject({ from: "2026-12-22", to: "2026-12-28" });
    expect(rangeDays(readRange("custom", today, "2020-01-01", today))).toBe(MAX_RANGE_DAYS);
  });
  it("compares with the days just before, or the same dates last year", () => {
    expect(compareRange({ from: "2026-12-08", to: "2026-12-14" }, "prev")).toEqual({ from: "2026-12-01", to: "2026-12-07" });
    expect(compareRange({ from: "2028-02-29", to: "2028-02-29" }, "ly")).toEqual({ from: "2027-02-28", to: "2027-02-28" });
    expect(compareRange({ from: "2026-12-08", to: "2026-12-14" }, "none")).toBeNull();
  });
  it("counts a missing day as unknown, never zero", () => {
    const t = channelTotal({ "2026-12-01": { spend: 10, orders: 1, revenue: 50 } }, { from: "2026-12-01", to: "2026-12-02" });
    expect(t).toMatchObject({ spend: 10, known: 1, days: 2, full: false, none: false });
    expect(channelTotal({}, { from: "2026-12-01", to: "2026-12-02" }).none).toBe(true);
  });
  it("leaves the blended ROAS blank when a Shopify day is missing", () => {
    const b: DailyBook = { platforms: { meta: { "2026-12-01": { spend: 10, orders: 1, revenue: 50 } }, google: {}, tiktok: {}, snapchat: {} }, shop: {}, lastClick: {} };
    const o = overview(b, { from: "2026-12-01", to: "2026-12-01" }, "none");
    expect(o.blendedRoas).toBeNull();
    expect(o.complete).toBe(false);
  });
  it("groups Shopify's referring channels", () => {
    expect([null, "facebook", "120211234567890", "youtube", "TikTok", "snapchat", "mergn_sms", "bing.com"].map(lastClickGroup)).toEqual(["direct", "meta", "meta", "google", "tiktok", "snapchat", "crm", "other"]);
  });
});
