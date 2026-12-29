import { describe, expect, it } from "vitest";
import { AD_PLATFORMS, addDays, daysOf, type AdPlatform, type DailyBook } from "@/lib/marketing/channel-math";
import { buildCockpit, buildScoreboard, buildTrend, goalsFor, planForDay } from "@/lib/marketing/cockpit-rules";

const TODAY = "2026-12-21";
const DAYS = daysOf({ from: addDays(TODAY, -31), to: addDays(TODAY, -1) });
const DOC = {
  month: "2026-12",
  sales_target_booked_pkr: 31_000_000,
  spend_target_pkr: 3_100_000,
  booked_mer_target: 8,
  buffer_pct_over_breakeven: 30,
  channel_split_pct: { meta: 40, google: 30, tiktok: 20, snapchat: 10 },
};
const goals = goalsFor(DOC, "2026-12");
const input = { marginPct: 50, deliveredShare: 0.8 };
const BARS = { floor: 2, gate: 3, scale: 5 };
const NO_RETURNS = { blendedPct: null, byChannel: {} };

/** Each channel spends `spend` a day at `roas`; the shop sells `products` a day. A channel in `without` has no rows. */
function book(products: number, opts: { spend?: number; roas?: number; without?: AdPlatform[] } = {}): DailyBook {
  const { spend = 25_000, roas = 4, without = [] } = opts;
  const platforms = Object.fromEntries(
    AD_PLATFORMS.map((p) => [p.key, without.includes(p.key) ? {} : Object.fromEntries(DAYS.map((d) => [d, { spend, orders: 10, revenue: spend * roas }]))]),
  ) as DailyBook["platforms"];
  const shop = Object.fromEntries(DAYS.map((d) => [d, { orders: 100, revenue: products, products }])) as unknown as DailyBook["shop"];
  return { platforms, shop, lastClick: {} } as DailyBook;
}

describe("the month's targets", () => {
  it("are never taken from another month", () => {
    expect(goalsFor(DOC, "2027-01")).toBeNull();
    expect(goalsFor(null, "2026-12")).toBeNull();
  });
  it("switch to the next month's block when that month starts", () => {
    const doc = { ...DOC, next_month: { month: "2027-01", sales_target_booked_pkr: 5 } };
    expect(goalsFor(doc, "2026-12")?.salesTarget).toBe(31_000_000);
    expect(goalsFor(doc, "2027-01")?.salesTarget).toBe(5);
  });
  it("plan a day from the week that covers it, else from the month", () => {
    expect(planForDay(goals!, TODAY)).toBe(100_000);
    const weekly = goalsFor({ ...DOC, weekly_spend_plan_pkr: { "2026-12-15": 700_000, "2026-12-22": 900_000 } }, "2026-12")!;
    expect(planForDay(weekly, TODAY)).toBe(100_000);
    expect(planForDay(weekly, "2026-12-31")).toBe(90_000);
  });
});

describe("the cockpit", () => {
  // a day: 1,000,000 of products × 0.8 delivered × 50% margin = 400,000 of profit on 100,000 of ads
  it("works out profit after ads, and profit per rupee against a target per rupee", () => {
    const c = buildCockpit(book(1_000_000), TODAY, goals, input);
    expect(c.profit.deliveredPoas).toBeCloseTo(4);
    expect(c.profit.deliveredRoas).toBeCloseTo(8);
    expect(c.profit.breakEvenRoas).toBeCloseTo(2);
    expect(c.profit.targetPoas).toBeCloseTo(1.3);
    expect(c.profit.afterAds).toBeCloseTo(30 * 300_000);
    expect(c.pace.pacePct).toBeCloseTo(100);
    expect(c.mode).toBe("STEADY");
  });
  it("does not hold profit to the ROAS target: 1.6 of profit per rupee is over 1.3, though under 2 × 1.3", () => {
    expect(buildCockpit(book(400_000), TODAY, goals, input)).toMatchObject({ mode: "GROWTH" });
  });
  it("protects profit when it is under target", () => {
    expect(buildCockpit(book(300_000), TODAY, goals, input).mode).toBe("PROFIT");
  });
  it("makes no growth call while a channel's spend is unknown, but still warns of low profit", () => {
    const part = buildCockpit(book(1_000_000, { without: ["tiktok"] }), TODAY, goals, input);
    expect(part.mode).toBe("UNKNOWN");
    expect(part.gaps).toEqual(["TikTok"]);
    expect(buildCockpit(book(100_000, { without: ["tiktok"] }), TODAY, goals, input).mode).toBe("PROFIT");
  });
  it("leaves profit blank, not zero, without a margin", () => {
    const c = buildCockpit(book(1_000_000), TODAY, goals, { marginPct: null, deliveredShare: 0.8 });
    expect(c.profit).toMatchObject({ afterAds: null, deliveredPoas: null, breakEvenRoas: null });
    expect(c.mode).toBe("UNKNOWN");
  });
  it("shows no pace on the 1st, when no day is full", () => {
    expect(buildCockpit(book(1_000_000), "2026-12-01", goals, input).pace).toMatchObject({ booked: null, pacePct: null, daysLeft: 31 });
  });
});

describe("the scoreboard", () => {
  const call = (b: DailyBook, mode: "STEADY" | "PROFIT" | "UNKNOWN", key: AdPlatform = "google", r: Parameters<typeof buildScoreboard>[4] = NO_RETURNS) => buildScoreboard(b, TODAY, goals, mode, r, BARS).rows.find((x) => x.key === key)!;
  it("cuts, trims, holds and scales by the bars", () => {
    // google plans 30,000 a day, so 30,000 spent is 100% of plan
    const at = (roas: number) => call(book(1, { spend: 30_000, roas }), "STEADY").call;
    expect([at(1.5), at(2.5), at(4), at(6)]).toEqual(["Cut", "Trim", "Hold", "Scale"]);
    expect(call(book(1, { spend: 30_000, roas: 6 }), "STEADY").nextPerDay).toBeCloseTo(33_000);
  });
  it("steps nothing up while profit is under target or unknown", () => {
    for (const mode of ["PROFIT", "UNKNOWN"] as const) expect(call(book(1, { spend: 30_000, roas: 6 }), mode).call).toBe("Hold");
  });
  it("asks for the plan to be spent before a step up", () => {
    expect(call(book(1, { spend: 20_000, roas: 6 }), "STEADY").call).toBe("Deploy");
  });
  it("only tests a channel with too little spend to judge", () => {
    expect(call(book(1, { spend: 1_000, roas: 1 }), "STEADY").call).toBe("Test");
  });
  it("makes no call, and shows no zero, for a channel that is not connected", () => {
    const row = call(book(1, { without: ["google"] }), "STEADY");
    expect(row).toMatchObject({ call: "No figures", spendPerDay7: null, spendMtd: null, nextPerDay: null });
    expect(buildScoreboard(book(1, { without: ["google"] }), TODAY, goals, "STEADY", NO_RETURNS, BARS).gaps).toEqual(["Google"]);
  });
  it("lowers a channel that couriers bring back more of", () => {
    const b = book(1, { spend: 30_000, roas: 3.2 });
    expect(call(b, "STEADY", "google", { blendedPct: 20, byChannel: {} }).call).toBe("Hold");
    expect(call(b, "STEADY", "google", { blendedPct: 20, byChannel: { google: 40 } }).call).toBe("Trim");
  });
});

describe("the profit trend", () => {
  it("draws 14 days on the per-rupee scale, with break-even at 1", () => {
    const t = buildTrend(book(1_000_000), TODAY, 30, input);
    expect(t.series).toHaveLength(14);
    expect(t.latest7).toBeCloseTo(4);
    expect(t).toMatchObject({ breakEven: 1, belowTarget: false, decaying: false, left_out: [] });
  });
  it("leaves a channel with a missing day out of every day, and names it", () => {
    const b = book(1_000_000);
    delete b.platforms.snapchat[addDays(TODAY, -3)];
    expect(buildTrend(b, TODAY, 30, input).left_out).toEqual(["Snapchat"]);
  });
});
