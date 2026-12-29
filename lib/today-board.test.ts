import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHOPS } from "@/lib/constants";
import { addDays } from "@/lib/services/dates";

// Today, the home page, against the pages it must agree with. The real feeds run on one made-up book of bills, held by a
// small stand-in for GTech that answers each statement by its own dates and shops. So "the same figure as Retail today and
// Retail month" is checked through the real code of both pages, not through a copy of their sums.

type Line = { day: string; hour: number; loc: string; bill: string; qty: number; net: number };
const CODES = SHOPS.map((shop) => shop.code as string);
/** a shop that has not opened its till all month */
const QUIET = CODES[8];
const lines: Line[] = [];
const online: { day: string; order: string; net: number }[] = [];
for (let day = "2026-10-01", i = 0; day <= "2027-01-01"; day = addDays(day, 1), i++) {
  CODES.forEach((loc, s) => {
    if (loc === QUIET) return;
    for (let hour = 10; hour < 23; hour++) {
      const net = 1000 + ((i * 37 + s * 911 + hour * 173) % 4001);
      lines.push({ day, hour, loc, bill: `${day}-${loc}-${hour}`, qty: 1 + (hour % 3), net });
      if ((i + s + hour) % 11 === 0) lines.push({ day, hour, loc, bill: `${day}-${loc}-${hour}-R`, qty: -1, net: -((net * 3) % 900) - 1 });
    }
  });
  if (i % 7 !== 3) for (let o = 0; o < 3; o++) online.push({ day, order: `${day}-${o}`, net: 2000 + ((i * 53 + o * 701) % 3000) });
}

const asked: string[] = [];
let broken: RegExp | null = null;
const pkt = () => new Date(Date.now() + 5 * 3600 * 1000);

/** One statement, answered from the book: its dates and its shops are read out of its own text. */
function answer(text: string): Record<string, unknown>[] {
  if (broken?.test(text)) throw new Error("GTech did not answer");
  const today = pkt().toISOString().slice(0, 10);
  if (text.includes("FROM LocationBI")) return SHOPS.map((shop) => ({ code: shop.code, name: shop.name }));
  if (!/FROM (SalesBI|tbl_oe_orders)/.test(text)) return /GETDATE/.test(text) ? [{ d: today }] : [];
  // a design, a pack size or a sales person: nothing on these pages is made of them
  if (/MasterData|SalesPerson/.test(text)) return [];
  const from = /(?:BillDate|BookingDate)>='(\d{4}-\d{2}-\d{2})'/.exec(text)?.[1];
  const end = /(?:BillDate|BookingDate)<'(\d{4}-\d{2}-\d{2})'/.exec(text)?.[1];
  const exact = /AS date\) IN \(([^)]*)\)/.exec(text)?.[1];
  const within = (day: string) => (/GETDATE/.test(text) ? day === today : exact ? exact.includes(day) : Boolean(from && end && day >= from && day < end));
  if (text.includes("tbl_oe_orders")) {
    if (text.includes("1=0")) return [];
    const byDay = new Map<string, { orders: number; net: number }>();
    for (const row of online.filter((o) => within(o.day))) byDay.set(row.day, { orders: (byDay.get(row.day)?.orders || 0) + 1, net: (byDay.get(row.day)?.net || 0) + row.net });
    return [...byDay].map(([d, row]) => ({ d, ...row }));
  }
  const only = /s\.Location IN \(([^)]*)\)/.exec(text)?.[1];
  const byHour = text.includes("DATEPART(hour");
  const byDate = /\) d,/.test(text);
  const returnsOnly = /-SUM\(s\.NetSale\)/.test(text);
  const groups = new Map<string, Line[]>();
  for (const line of lines) {
    if (!within(line.day) || (only && !only.includes(line.loc)) || (returnsOnly && line.qty >= 0)) continue;
    if (line.day === today && line.hour > pkt().getUTCHours()) continue; // not rung yet
    const key = [byDate ? line.day : "", line.loc, byHour ? line.hour : ""].join("|");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(line);
  }
  return [...groups].map(([key, rows]) => {
    const [d, loc, h] = key.split("|");
    const sum = (pick: (row: Line) => number) => rows.reduce((total, row) => total + pick(row), 0);
    const bills = new Set(rows.filter((row) => row.net > 0).map((row) => row.bill)).size;
    const units = sum((row) => row.qty);
    const net = sum((row) => row.net);
    return { d, loc, h: Number(h), b: bills, bills, u: units, units, net, sales: net, snet: sum((row) => Math.max(0, row.net)), ret: sum((row) => (row.qty < 0 ? -row.net : 0)), disc: 0, bcd: 0 };
  });
}

const target = (s: number) => 1_000_000 + s * 137_000;
const december = {
  approved: true,
  ecom: { target: 400_000 },
  retail: { stores: CODES.map((code, s) => ({ code, target: target(s) })) },
};
let targets: { months: Record<string, unknown> } | null;
let sale: Record<string, unknown> | null;
let shopifyUp = true;

const held = new Map<string, Promise<unknown>>();
vi.mock("@/lib/services/cache", () => ({
  cached: (key: string, _ttl: number, fn: () => Promise<unknown>) => {
    if (!held.has(key)) held.set(key, fn());
    return held.get(key);
  },
}));
vi.mock("@/lib/services/history", async (original) => ({ ...(await original<object>()), pastDays: (_key: string, _today: string, read: () => Promise<unknown>) => read() }));
vi.mock("@/lib/live/app-config", () => ({ readAppConfig: async () => sale }));
vi.mock("@/lib/live/targets-config", () => ({ readTargetsConfig: async () => targets }));
vi.mock("@/lib/live/fallback-state", () => ({ markFallback: () => {}, clearFallback: () => {}, fallbackFor: () => null }));
vi.mock("@/lib/live/commission-feed", () => ({ getCommissionV2: async () => ({ managers: [], month: "" }) }));
vi.mock("@/lib/api/db", () => ({ dbSelect: async () => [] }));
vi.mock("@/lib/api/gtech", () => ({
  dbConfigured: () => true,
  gtechRows: async () => [],
  getPool: async () => ({
    request: () => ({
      timeout: 0,
      query: async (text: string) => {
        asked.push(text);
        const recordsets = text.split(";").filter((part) => part.trim()).map(answer);
        return { recordsets, recordset: recordsets[0] || [] };
      },
    }),
  }),
}));
vi.mock("@/lib/api/shopify", () => ({
  shopifyGraph: async (_query: string, vars: { q: string }) => {
    if (!shopifyUp) throw new Error("Shopify did not answer");
    const day = /created_at:>=(\S+)/.exec(vars.q)![1];
    // 3 am and 9 pm in Pakistan, and one cancelled order that must not count
    const order = (at: string, amount: number, cancelledAt: string | null = null) => ({ createdAt: new Date(`${day}T${at}:00+05:00`).toISOString(), cancelledAt, totalPriceSet: { shopMoney: { amount: String(amount) } } });
    const nodes = [order("03:10", 1500), order("12:40", 2500), order("21:15", 4000), order("12:50", 9999, "x")].filter((o) => Date.parse(o.createdAt) <= Date.now());
    return { orders: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } };
  },
}));

const { getTodayBoard } = await import("@/lib/live/today");
const { getRetailToday } = await import("@/lib/live/retail-today");
const { getRetailPeriod } = await import("@/lib/live/retail-period");
const { getRetailSale } = await import("@/lib/live/retail-sale");
const { getRetailReport, readReportQuery } = await import("@/lib/live/retail-reports");
const { buildToday, hourPattern, upTo } = await import("@/lib/today-board");
const { OfficeToday, ShopToday } = await import("@/components/today");

const NOON = "2026-12-29T09:30:00Z"; // 2:30 pm in Pakistan
const total = <T,>(rows: T[], pick: (row: T) => number) => rows.reduce((sum, row) => sum + pick(row), 0);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const office = (board: Awaited<ReturnType<typeof getTodayBoard>>) => text(renderToStaticMarkup(createElement(OfficeToday, { board, waiting: createElement("section", null, "WAITING BLOCK") })));

beforeEach(() => {
  held.clear();
  asked.length = 0;
  broken = null;
  shopifyUp = true;
  targets = { months: { "2026-12": december } };
  sale = {
    name: "End of Year Sale",
    from: "2026-11-01",
    launch: "2026-11-15",
    to: "2026-12-31",
    pre_launch_factor: 0.8,
    weekday_weights: { 0: 1.4, 1: 0.8, 2: 0.8, 3: 0.9, 4: 0.9, 5: 1.1, 6: 1.3 },
    months: {},
    stores: Object.fromEntries(SHOPS.map((shop) => [shop.code, { name: shop.name, targets: {} }])),
    territories: {},
    zones: {},
  };
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOON));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Today shows the same figures as the pages it replaces or links to", () => {
  it("today: equal to Retail today, in total and shop by shop", async () => {
    const [board, page] = [await getTodayBoard(), await getRetailToday()];
    expect(page.net).toBeGreaterThan(0);
    expect(page.returns).toBeGreaterThan(0);
    expect(board.today.shops).toMatchObject({ net: page.net, bills: page.bills, units: page.units, returns: page.returns });
    for (const row of page.shops) expect(board.shops!.find((shop) => shop.code === row.loc)!.today).toMatchObject({ net: row.net, bills: row.bills });
  });

  it("the month: equal to Retail month, in total and shop by shop", async () => {
    const [board, page] = [await getTodayBoard(), await getRetailPeriod("mtd")];
    expect(board.month.shops!.net).toBe(page.net);
    expect(board.shops!.map((shop) => [shop.code, shop.month.net]).sort()).toEqual(page.shops.map((row) => [row.loc, row.net]).sort());
  });

  // the first days, a day in the middle, Sunday and the last day of the month
  it.each(["2026-12-01", "2026-12-02", "2026-12-16", "2026-12-27", "2026-12-29", "2026-12-31"])("targets, pace, need a day and online: equal to the board on Retail month on %s", async (day) => {
    vi.setSystemTime(new Date(`${day}T09:30:00Z`));
    const board = await getTodayBoard();
    const page = (await getRetailSale())!;
    const net = page.network;
    expect(board.today.shops).toMatchObject({ net: net.todayNet, target: net.todayTarget, pct: net.todayPct, bills: net.bills });
    expect(board.month.shops).toMatchObject({ net: net.monthNet, target: net.monthTarget, pct: net.monthPct, pace: net.pace, need: net.need });
    expect(board.month.online).toMatchObject({ net: net.onlineNet, orders: net.onlineOrders, target: net.onlineTarget, pace: net.onlinePace });
    expect(board.month.total).toMatchObject({ net: net.totalNet, target: net.totalTarget });
    expect(board.left).toBe(page.daysLeft);
    for (const shop of page.shops) {
      const mine = board.shops!.find((row) => row.code === shop.code)!;
      expect(mine.today, shop.name).toMatchObject({ net: shop.today.net, target: shop.today.target, pct: shop.today.pct });
      expect(mine.month, shop.name).toEqual({ net: shop.month.net, target: shop.month.target, pct: shop.month.pct, pace: shop.month.pace, need: shop.month.need });
      expect(mine.rank, shop.name).toBe(shop.rank);
    }
    expect(board.days!.map(({ day: d, net: n, target: t, bills }) => ({ d, n, t, bills }))).toEqual([...page.days].reverse().map((row) => ({ d: row.day, n: row.net, t: row.target, bills: row.bills })));
  });

  it("the hours: equal to the hourly report, and GTech is asked for them once", async () => {
    const board = await getTodayBoard();
    const report = await getRetailReport(readReportQuery({ view: "hourly", period: "today" }));
    // the report's first slot is "by 2 pm"
    const byTwo = (report as { hourly: { total: { slots: { slot: number; actual: number }[] } } }).hourly.total.slots[0];
    expect(byTwo.slot).toBe(14);
    expect(byTwo.actual).toBeGreaterThan(0);
    expect(total(board.hours!.rows.filter((row) => row.hour < 14), (row) => row.shops)).toBe(byTwo.actual);
    expect(total(board.hours!.rows, (row) => row.shops)).toBe(board.today.shops!.net);
    expect(asked.filter((sql) => sql.includes("DATEPART(hour"))).toHaveLength(1);
  });

  it("asks GTech nothing that Retail today, Retail month and the reports do not already ask, but the online month", async () => {
    await getRetailToday();
    await getRetailPeriod("mtd");
    await getRetailReport(readReportQuery({ view: "hourly", period: "today" }));
    const before = asked.length;
    await getTodayBoard();
    expect(asked.slice(before)).toHaveLength(1);
    expect(asked[before]).toContain("tbl_oe_orders");
  });
});

describe("the page does not hang on a sale", () => {
  it("shows the same figures whatever the sale's dates are", async () => {
    const during = await getTodayBoard();
    held.clear();
    sale = { ...sale, from: "2026-03-01", launch: "2026-03-02", to: "2026-03-20" };
    expect(await getTodayBoard()).toEqual(during);
  });

  it("1 January, no target yet: says so, with the sales and without a per cent, a pace or a broken number", async () => {
    vi.setSystemTime(new Date("2027-01-01T09:30:00Z"));
    const board = await getTodayBoard();
    expect(board.targetState).toBe("none");
    expect(board.today.shops!.net).toBeGreaterThan(0);
    expect(board.today.shops).toMatchObject({ target: null, pct: null });
    expect(board.month.shops).toMatchObject({ target: null, pct: null, pace: null, need: null });
    expect(board.yesterday!.net).toBeGreaterThan(0);
    expect(board.hours!.targetNow).toBeNull();
    const html = office(board);
    expect(html).toContain("No approved target for January 2027");
    expect(html).toContain("Needs a target");
    expect(html).not.toMatch(/\d%|NaN|Infinity|undefined|null/);
  });

  it("a proposed target is not a target", async () => {
    targets = { months: { "2026-12": { ...december, approved: false } } };
    expect((await getTodayBoard()).targetState).toBe("none");
  });

  it("the last day: what is left to sell, not a division by no days", async () => {
    vi.setSystemTime(new Date("2026-12-31T09:30:00Z"));
    const html = office(await getTodayBoard());
    expect(html).toContain("Left to sell");
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it("the 1st with a target: no pace until a full day is in", async () => {
    vi.setSystemTime(new Date("2026-12-01T09:30:00Z"));
    expect(office(await getTodayBoard())).toContain("Starts after one full day");
  });
});

describe("a shop with no sales", () => {
  it("is listed with 0 and still counts in the target", async () => {
    const board = await getTodayBoard();
    expect(board.shops).toHaveLength(SHOPS.length);
    const quiet = board.shops!.find((shop) => shop.code === QUIET)!;
    expect(quiet.today).toMatchObject({ net: 0, bills: 0, pct: 0 });
    expect(quiet.today.target).toBeGreaterThan(0);
    expect(office(board)).toContain(`${quiet.name} Rs 0`);
  });

  it("is on Retail month with 0 too", async () => {
    expect((await getRetailPeriod("today")).shops.find((row) => row.loc === QUIET)).toMatchObject({ net: 0, bills: 0, name: "Dolmen Mall Tariq Road" });
  });
});

describe("the target pace by the hour", () => {
  it("is the day's target spread by the last eight same weekdays, and adds up to it", async () => {
    const { hours, today } = await getTodayBoard();
    const day = today.shops!.target! + today.online!.target!;
    expect(Math.abs(total(hours!.rows, (row) => row.target!) - day)).toBeLessThanOrEqual(hours!.rows.length);
    expect(hours!.lastWeekDay).toBe("2026-12-22");
    expect(hours!.targetNow!).toBeGreaterThan(0);
    expect(hours!.targetNow!).toBeLessThan(day);
  });

  it("averages the shares of the weeks, and leaves out a week with no sales", () => {
    const hours = (at: Record<number, number>) => Array.from({ length: 24 }, (_, h) => at[h] || 0);
    const book: Record<string, number[]> = { "2026-12-22": hours({ 12: 100, 18: 300 }), "2026-12-15": hours({ 12: 50, 18: 50 }) };
    const pattern = hourPattern((day) => book[day] || hours({}), "2026-12-29")!;
    expect([pattern[12], pattern[18]]).toEqual([0.375, 0.625]);
    expect(hourPattern(() => hours({}), "2026-12-29")).toBeNull();
    expect(upTo(hours({ 12: 60, 13: 40 }), 12.5)).toBe(30);
  });

  it("puts an online order in the hour it was placed in Pakistan, and leaves a cancelled one out", async () => {
    const { hours, today } = await getTodayBoard();
    const at = (hour: number) => hours!.rows.find((row) => row.hour === hour)!.online;
    expect([at(0), at(12), at(21)]).toEqual([1500, 2500, 0]);
    expect(today.online).toMatchObject({ net: 4000, orders: 2 });
  });
});

describe("a login that sees only some shops", () => {
  it("gets those shops, their place among all, and nothing of online or the company", async () => {
    const all = await getTodayBoard();
    const mine = await getTodayBoard([CODES[2]]);
    expect(mine.shops!.map((shop) => shop.code)).toEqual([CODES[2]]);
    expect(mine.shops![0]).toEqual(all.shops!.find((shop) => shop.code === CODES[2]));
    expect(mine.today).toMatchObject({ online: null, total: null });
    expect(mine.month).toMatchObject({ online: null, total: null });
    expect(mine.today.shops!.net).toBe(mine.shops![0].today.net);
    expect(total(mine.hours!.rows, (row) => row.online)).toBe(0);
    expect(mine.unread).toEqual([]);
    expect(asked.some((sql) => sql.includes("FROM tbl_oe_orders"))).toBe(true); // the whole board above asked it; the shop's did not show it
    const html = text(renderToStaticMarkup(createElement(ShopToday, { board: mine, name: "Ocean Mall", checklist: null, shopHref: (code) => code })));
    expect(html).toContain("of all shops");
    expect(html).not.toMatch(/online/i);
  });
});

describe("something could not be read", () => {
  it("says which, and shows no figure for it", async () => {
    shopifyUp = false;
    broken = /DATEPART\(hour/;
    targets = null;
    const board = await getTodayBoard();
    expect(board.unread).toEqual(["today's online orders", "the targets", "the sales by the hour"]);
    expect(board.today.online).toBeNull();
    expect(board.today.total).toBeNull(); // the shops alone would read as the whole company
    expect(board.hours).toBeNull();
    const html = office(board);
    expect(html).toContain("Could not read just now: today's online orders, the targets, the sales by the hour.");
    expect(html).toContain("Target not read");
    expect(html).not.toContain("No approved target");
  });

  it("no sales feed at all: no figures, never a row of zeros", async () => {
    broken = /SalesBI/;
    const board = await getTodayBoard();
    expect(board).toMatchObject({ shops: null, days: null, hours: null, today: { shops: null }, month: { shops: null } });
    expect(office(board)).not.toContain("Rs 0 ");
  });
});

describe("a location that is not in the shop list", () => {
  it("counts in the total and is listed, as on Retail today", async () => {
    const row = { loc: "00100010099", name: "Pop-up", bills: 1, units: 1, gross: 700, returns: 0, net: 700 };
    const board = buildToday({ today: "2026-12-29", now: 14, codes: null, retail: { shops: [row] } as never, month: null, targets: { state: "none" }, weights: null, online: null, onlineHours: null, bills: null, days: null });
    expect(board.today.shops!.net).toBe(700);
    expect(board.shops![0]).toMatchObject({ code: "00100010099", name: "Pop-up" });
  });
});

describe("head office's page", () => {
  it("is in the order asked for: figures, hours, what waits, days, shops", async () => {
    const html = office(await getTodayBoard());
    const order = ["Sales so far", "Shops today", "Online today", "month so far", "Pace, shops", "Shops need a day", "Sales by the hour", "WAITING BLOCK", "day by day"].map((part) => html.indexOf(part));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html.lastIndexOf("Shops today")).toBeGreaterThan(html.indexOf("day by day"));
  });
});
