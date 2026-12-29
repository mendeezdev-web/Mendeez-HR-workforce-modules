import fs from "node:fs";
import path from "node:path";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { prerender } from "react-dom/static";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RetailSale, RetailToday } from "@/lib/types";
import { pktToday } from "@/lib/services/dates";
import { buildToday } from "@/lib/today-board";

// The sale campaign on the screens: its name and dates come from the `red_november` setting, the end date is never
// shown, and with no campaign live the banner, the red tables and the zone split are gone while the figures stay.
// Real board code on a made-up setting and made-up GTech rows, with a clock we control.

const SHOP = "00100010003";
const setup = {
  name: "End of Year Sale",
  from: "2026-11-01",
  launch: "2026-12-10",
  to: "2026-12-30",
  pre_launch_factor: 0.75,
  weekday_weights: {},
  months: { "2026-12": { shops: 3_100_000, online: 310_000 } },
  stores: { [SHOP]: { name: "Test shop", targets: { "2026-12": 3_100_000 } } },
  territories: { south: { label: "South", shops: [SHOP] } },
  zones: { D1: "R" },
  red_prices: { D1: 990 },
  red_names: { D1: "Test polo" },
};
let stored: Record<string, unknown> | null = setup;
let tablesRead = 0;

vi.mock("@/lib/services/cache", () => ({ cached: async (_key: string, _ttl: number, fn: () => Promise<unknown>) => fn() }));
vi.mock("@/lib/live/app-config", () => ({ readAppConfig: async () => stored }));
vi.mock("@/lib/live/targets-config", () => ({ readTargetsConfig: async () => null }));
vi.mock("@/lib/live/fallback-state", () => ({ markFallback: () => {}, clearFallback: () => {}, fallbackFor: () => null }));
vi.mock("@/lib/live/red-november-tables", () => ({
  getShopTables: async () => {
    tablesRead += 1;
    return { generated: "", launch: "", groups: [], designs: 0, coming: 0 };
  },
}));
vi.mock("@/lib/api/gtech", () => ({
  dbConfigured: () => true,
  getPool: async () => ({
    request: () => ({
      timeout: 0,
      query: async (text: string) =>
        text.includes("FinishGoodsStockBalance")
          ? { recordset: [{ loc: SHOP, dn: "D1", units: 7 }] }
          : {
              recordsets: [
                [{ d: "2026-12-29", loc: SHOP, bills: 10, units: 20, net: 50_000 }, { d: "2026-12-30", loc: SHOP, bills: 12, units: 24, net: 60_000 }],
                [{ d: "2026-12-29", loc: SHOP, dn: "D1", net: 20_000, units: 5 }],
                [],
              ],
            },
    }),
  }),
}));
// Today's own feeds are tested in today-board.test.ts; here they are all unread, so only the sale's parts can speak.
vi.mock("@/lib/live/today", () => ({
  getTodayBoard: async (codes: string[]) =>
    buildToday({ today: pktToday(), now: 13, codes, retail: { shops: [] } as unknown as RetailToday, month: { shops: [], net: 0 }, targets: { state: "none" }, weights: null, online: null, onlineHours: null, bills: [], days: [] }),
  getShopChecklist: async () => [],
}));
vi.mock("@/lib/access", () => ({ requireModule: async () => "someone@example.com", shopLock: () => null }));
vi.mock("@/lib/access-shops", () => {
  const shops = [{ code: SHOP, name: "Test shop" }];
  return { scopedShopsOrLeave: async () => shops, scopedCodes: async () => undefined, pickShop: () => shops[0], canSeeShop: async () => true };
});
vi.mock("@/components/shell", () => ({ Shell: (p: { title: string; children: unknown }) => createElement("main", null, createElement("h1", null, p.title), p.children as ReactElement) }));
vi.mock("@/components/link-tabs", () => ({ LinkTabs: () => null }));

const { campaignLive, campaignName, withoutPastSale } = await import("@/lib/sale-campaign");
const { getRetailSale } = await import("@/lib/live/retail-sale");
const { SaleBoard } = await import("@/components/sale-board");
const { RetailTodayBoard } = await import("@/components/retail-today");
const { default: OutletTodayPage } = await import("@/app/outlets/today/page");

const OLD_NAME = /red\s*november|winter\s*sale/i;
/** 30 December, as a person or a page could write it. */
const END_DATE = /2026-12-30|30 Dec|Dec(?:ember)? 30/i;
const CAMPAIGN_PARTS = /red table|zone split|Red sold|Buy 2 Get 1/i;

// 23:59 on 30 December in Pakistan is still the campaign's last day; a minute later it is not.
const LIVE = "2026-12-29T08:00:00Z";
const LAST_MINUTE = "2026-12-30T18:59:00Z";
const DAY_AFTER = "2026-12-30T19:00:00Z";
const BEFORE = "2026-12-05T08:00:00Z";

async function board(): Promise<RetailSale> {
  const data = await getRetailSale();
  if (!data) throw new Error("no board");
  return data;
}

/** The shop's page with every part that loads later waited for. */
async function outletPage() {
  const { prelude } = await prerender((await OutletTodayPage({ searchParams: Promise.resolve({}) })) as ReactElement);
  return (await new Response(prelude).text()).replaceAll("<!-- -->", "");
}

async function screens() {
  const data = await board();
  return {
    outlet: await outletPage(),
    sale: renderToStaticMarkup(createElement(SaleBoard, { data, area: "", href: () => "/retail/sale" })),
    retail: renderToStaticMarkup(createElement(RetailTodayBoard, { sale: data, error: "" })),
  };
}

beforeEach(() => {
  stored = setup;
  tablesRead = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => vi.useRealTimers());

describe("campaign name and dates", () => {
  it("is live from the launch day to the last day, both included", () => {
    const sale = { launch: "2026-12-10", to: "2026-12-30" };
    expect(["2026-12-09", "2026-12-10", "2026-12-30", "2026-12-31"].map((day) => campaignLive(sale, day))).toEqual([false, true, true, false]);
    expect(campaignLive({ launch: "", to: "" }, "2026-12-29")).toBe(false);
  });

  it("changes over at midnight in Pakistan, not in UTC", () => {
    vi.setSystemTime(new Date(LAST_MINUTE));
    expect(campaignLive(setup)).toBe(true);
    vi.setSystemTime(new Date(DAY_AFTER));
    expect(campaignLive(setup)).toBe(false);
  });

  it("never passes on a past sale's name", () => {
    expect(["Red November Clearance", "RED NOV", "Winter Sale 2026", "", null].map(campaignName)).toEqual(["", "", "", "", ""]);
    expect(campaignName(" End of Year Sale ")).toBe("End of Year Sale");
    expect(withoutPastSale("Red November-26 Special Price")).toBe("Special Price");
    expect(withoutPastSale("Buy 2 Get 1 Free")).toBe("Buy 2 Get 1 Free");
  });
});

describe("the screens", () => {
  it("a live campaign: the name, the red tables and the zone split, and no end date", async () => {
    vi.setSystemTime(new Date(LIVE));
    const s = await screens();
    expect(s.outlet).toContain("<h1>Today</h1>");
    expect(s.outlet).toContain("Your red tables");
    for (const html of [s.outlet, s.sale]) expect(html).toContain("End of Year Sale");
    for (const html of Object.values(s)) {
      expect(html).toMatch(CAMPAIGN_PARTS);
      expect(html).not.toMatch(END_DATE);
      expect(html).not.toMatch(OLD_NAME);
      expect(html).not.toContain("not today");
    }
  });

  it("a live campaign whose stored name is still the old one: the old name is not shown", async () => {
    vi.setSystemTime(new Date(LIVE));
    stored = { ...setup, name: "Red November Clearance" };
    const s = await screens();
    expect(s.outlet).toContain("The sale</b>");
    for (const html of Object.values(s)) expect(html).not.toMatch(OLD_NAME);
  });

  it("no campaign live yet: the three parts are gone, the figures stay, no date is given away", async () => {
    vi.setSystemTime(new Date(BEFORE));
    const s = await screens();
    expect(tablesRead).toBe(0);
    for (const html of Object.values(s)) {
      expect(html).not.toMatch(CAMPAIGN_PARTS);
      expect(html).not.toContain("End of Year Sale");
      expect(html).not.toMatch(END_DATE);
    }
    expect(s.outlet).toContain("Month so far");
    expect(s.sale).toContain("By shop");
    expect(s.retail).toContain("Each shop today");
  });

  it("the day after it ends: the three parts are gone, the rest stays, and it says the figures are not today's", async () => {
    vi.setSystemTime(new Date(DAY_AFTER));
    const s = await screens();
    expect(tablesRead).toBe(0);
    for (const html of Object.values(s)) {
      expect(html).not.toMatch(CAMPAIGN_PARTS);
      expect(html).not.toContain("End of Year Sale");
      expect(html).not.toMatch(/\bended\b/i);
    }
    // the sale's own board stops with the sale and says so; the shop's page runs on the calendar and carries on
    for (const html of [s.sale, s.retail]) expect(html).toContain("These are not today");
    expect(s.outlet).not.toContain("These are not today");
    expect(s.outlet).toContain("Month so far");
    expect(s.sale).toContain("By shop");
  });

  it("no setting at all: the page still opens and shows no campaign", async () => {
    vi.setSystemTime(new Date(LIVE));
    stored = null;
    const html = await outletPage();
    expect(html).toContain("Month so far");
    expect(html).toContain("The sale setup is not available.");
    expect(html).not.toMatch(CAMPAIGN_PARTS);
  });
});

describe("the figures do not depend on the name", () => {
  it("the board is the same under the old name and the new one", async () => {
    vi.setSystemTime(new Date(LIVE));
    const now = await board();
    stored = { ...setup, name: "Red November Clearance" };
    const before = await board();
    expect({ ...before, name: "" }).toEqual({ ...now, name: "" });
    expect(now.network.todayNet).toBe(50_000);
    expect(now.shops[0].redLeft).toBe(7);
  });
});

describe("the old name and address", () => {
  it("the old address goes to the new page", async () => {
    const { default: config } = await import("../next.config");
    expect(await config.redirects?.()).toContainEqual({ source: "/outlets/red-november", destination: "/outlets/today", permanent: false });
    const { pageLabel } = await import("@/lib/services/user-activity");
    expect(pageLabel("/outlets/red-november?shop=all")).toBe("My Outlet › Today");
  });

  it("no text in the app says the old name", () => {
    const root = path.resolve(__dirname, "..");
    const files = ["app", "components", "lib"].flatMap((dir) =>
      fs.readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" }).map((f) => path.join(root, dir, f)),
    );
    const bad: string[] = [];
    for (const file of files) {
      if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file)) continue;
      const code = fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
      if (/red november|winter sale/i.test(code)) bad.push(path.relative(root, file));
    }
    expect(bad).toEqual([]);
  }, 30_000); // reads every source file, which is slow on a busy computer
});
