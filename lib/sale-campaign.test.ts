import fs from "node:fs";
import path from "node:path";
import { createElement, Suspense, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RetailSale } from "@/lib/types";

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
let rows31 = false;
let asked = "";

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
          : ((asked = text), rows31)
            ? { recordsets: [[{ d: "2026-12-31", loc: SHOP, bills: 9, units: 18, net: 70_000 }], [], []] }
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
vi.mock("@/lib/access", () => ({ requireModule: async () => "someone@example.com", shopLock: () => null }));
vi.mock("@/lib/access-shops", () => {
  const shops = [{ code: SHOP, name: "Test shop" }];
  return { scopedShopsOrLeave: async () => shops, scopedCodes: async () => undefined, pickShop: () => shops[0] };
});
vi.mock("@/components/shell", () => ({ Shell: (p: { title: string; children: unknown }) => createElement("main", null, createElement("h1", null, p.title), p.children as ReactElement) }));
vi.mock("@/components/link-tabs", () => ({ LinkTabs: () => null }));

const { campaignLive, campaignName, readSaleForm, saleOn, withoutPastSale } = await import("@/lib/sale-campaign");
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

async function screens() {
  const data = await board();
  const page = (await OutletTodayPage({ searchParams: Promise.resolve({}) })) as ReactElement<{ children: ReactElement[] }>;
  // The last child is the red-tables section, an async component inside Suspense: called by hand, because static markup cannot wait.
  const children = page.props.children as unknown as ReactElement[];
  const end = children[children.length - 1] as ReactElement<{ children?: ReactElement }> | null;
  const last = (end?.type === Suspense ? end.props.children : end) as ReactElement<Record<string, unknown>> | null;
  const tables = last && typeof last.type === "function" ? await (last.type as (p: unknown) => Promise<ReactElement>)(last.props) : null;
  const shell = createElement("main", null, createElement("h1", null, (page.props as unknown as { title: string }).title), ...children.slice(0, -1));
  return {
    outlet: renderToStaticMarkup(shell) + (tables ? renderToStaticMarkup(tables) : ""),
    sale: renderToStaticMarkup(createElement(SaleBoard, { data, area: "", href: () => "/retail/sale" })),
    retail: renderToStaticMarkup(createElement(RetailTodayBoard, { sale: data, error: "" })),
  };
}

beforeEach(() => {
  stored = setup;
  tablesRead = 0;
  rows31 = false;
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

  it("the day after it ends: the three parts are gone and the figures go on with the new day", async () => {
    vi.setSystemTime(new Date(DAY_AFTER));
    const s = await screens();
    expect(tablesRead).toBe(0);
    for (const html of Object.values(s)) {
      expect(html).not.toMatch(CAMPAIGN_PARTS);
      expect(html).not.toContain("End of Year Sale");
      expect(html).not.toMatch(/\bended\b/i);
    }
    expect(s.outlet).toContain("Month so far");
    expect(s.sale).toContain("By shop");
  });

  it("no setting at all: the page still opens and shows no campaign", async () => {
    vi.setSystemTime(new Date(LIVE));
    stored = null;
    const page = (await OutletTodayPage({ searchParams: Promise.resolve({}) })) as ReactElement;
    const html = renderToStaticMarkup(page);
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
    expect(before.sale.name).toBe("");
    expect({ ...before, sale: null }).toEqual({ ...now, sale: null });
    expect(now.network.todayNet).toBe(50_000);
    expect(now.shops[0].redLeft).toBe(7);
  });
});

describe("the sale list", () => {
  const sales = [{ name: "End of Year Sale", first: "2026-12-10", last: "2026-12-30" }, { name: "Eid Sale", first: "2027-03-01", last: "2027-03-10" }];
  const on = (day: string, extra: object = { sales }) => saleOn({ ...setup, ...extra }, day);

  it("changes the name by itself, day by day", () => {
    expect(["2026-12-09", "2026-12-10", "2026-12-30", "2026-12-31", "2027-03-01", "2027-03-10", "2027-03-11"].map((d) => on(d).name)).toEqual(["", "End of Year Sale", "End of Year Sale", "", "Eid Sale", "Eid Sale", ""]);
  });
  it("a new sale shows its name but never the red tables of the one before", () => {
    expect(on("2026-12-20")).toEqual({ name: "End of Year Sale", live: true, tables: true });
    expect(on("2027-03-05")).toEqual({ name: "Eid Sale", live: true, tables: false });
  });
  it("without a list the setup's own sale is used, and an empty list means no sale", () => {
    expect(on("2026-12-20", {}).name).toBe("End of Year Sale");
    expect(on("2026-12-20", { sales: [] })).toEqual({ name: "", live: false, tables: false });
  });
  it("a name that is typed in the list is shown as typed", () => {
    expect(on("2027-12-05", { sales: [{ name: "Winter Sale", first: "2027-12-01", last: "2027-12-31" }] }).name).toBe("Winter Sale");
  });

  const form = (...rows: string[][]) => readSaleForm(Object.fromEntries(rows.flatMap(([n, f, l], i) => [[`name-${i}`, n], [`first-${i}`, f], [`last-${i}`, l]])));
  it("reads the form, leaves empty rows out and puts the list in order", () => {
    expect(form(["Eid  Sale ", "2027-03-01", "2027-03-10"], ["", "", ""], ["New Year Sale", "2027-01-01", "2027-01-05"])).toEqual({
      ok: true,
      rows: [{ name: "New Year Sale", first: "2027-01-01", last: "2027-01-05" }, { name: "Eid Sale", first: "2027-03-01", last: "2027-03-10" }],
    });
  });
  it.each([
    [[["", "2027-01-01", "2027-01-02"]], "no name"],
    [[["A", "2027-02-30", "2027-03-02"]], "needs a first day"],
    [[["A", "2027-01-05", "2027-01-01"]], "ends before it starts"],
    [[["A", "2027-01-01", "2027-01-05"], ["B", "2027-01-05", "2027-01-09"]], "share a day"],
  ])("refuses %j", (rows, why) => {
    expect(form(...rows)).toEqual({ ok: false, error: expect.stringContaining(why) });
  });
});

describe("the figures follow the calendar", () => {
  it("the day after the sale is a new day with its own target, in the same month", async () => {
    vi.setSystemTime(new Date(DAY_AFTER));
    const b = await board();
    expect([b.today, b.network.todayNet, b.shops[0].yesterday.net, b.network.monthNet]).toEqual(["2026-12-31", 0, 60_000, 110_000]);
    expect(b.shops[0].today.target).toBeGreaterThan(0);
    // every day of the month has a target, and together they make the month's target
    expect(Math.abs(b.days.reduce((t, d) => t + (d.target || 0), 0) - 3_100_000)).toBeLessThan(31);
  });
  it("a new month with no approved target: no target is shown, not a target of zero, and yesterday is still there", async () => {
    vi.setSystemTime(new Date("2026-12-31T19:00:00Z"));
    rows31 = true;
    const b = await board();
    expect([b.today, b.network.todayTarget, b.network.monthTarget, b.shops[0].month.target, b.days[0].target, b.territories[0].monthTarget]).toEqual(["2027-01-01", null, null, null, null, null]);
    expect([b.shops[0].yesterday.net, b.network.monthNet]).toEqual([70_000, 0]);
    expect(asked).toContain("BillDate>='2026-12-31'");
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
