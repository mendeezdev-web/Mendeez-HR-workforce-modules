// The tie-out: the 12 checks of finance-dashboard/tools/tieout.mjs on this app's own live feeds. Two screens that show the
// same sales must show the same figure, for yesterday and for the month to date. Pure functions.
//
// Rules kept from the old tool:
//  - a difference counts above 0.3% or Rs 2,000, whichever is larger, for the total or for any one shop;
//  - shops are compared one by one where both feeds have them, and only the shops both feeds know;
//  - the retail feeds leave out bills paid with GiftKarte, finance and planning count them, so those bills are added back;
//  - red only when both feeds were read within 45 minutes. Otherwise GTech may have received bills in between: amber;
//  - a missing feed or figure is a skipped check, never a guess.
import { SHOPS, TIEOUT_LIMIT } from "@/lib/constants";
import type { CommissionFeed, DailySalesRow, FinanceSales, FinanceToday, GiftkarteFeed, RetailDaily, ShopCashFeed, TargetProgress, TieCheck, TieFeed, TieFigure, TieReport, TieValue } from "@/lib/types";
import { todayDates } from "@/lib/finance/today";

/** The feeds the checks read. Null when one could not be read. */
export type TieInputs = {
  /** stands for finance_bootstrap.json, and its online rows for ecom_summary.json */
  today: FinanceToday | null;
  /** planning_daily.json */
  planning: { generated: string; rows: DailySalesRow[] } | null;
  /** retail_daily.json */
  retail: RetailDaily | null;
  /** shop_cash.json */
  till: ShopCashFeed | null;
  /** target_progress.json */
  targets: TargetProgress | null;
  /** commission_v2.json */
  commission: CommissionFeed | null;
  /** finance_daily.json: the same screen, once for yesterday and once for the month */
  salesDay: FinanceSales | null;
  salesMonth: FinanceSales | null;
  /** giftkarte.json */
  gift: GiftkarteFeed | null;
};

type FeedId = Exclude<keyof TieInputs, "gift">;

const NAMES: Record<FeedId, string> = {
  today: "Finance today",
  planning: "Planning daily sales",
  retail: "Retail screens",
  till: "Shop tills",
  targets: "Targets",
  commission: "Commission",
  salesDay: "Finance, stores and categories",
  salesMonth: "Finance, stores and categories",
};

const CHECKS: { id: string; title: string; left: [FeedId, TieFigure]; right: [FeedId, TieFigure]; gift?: "day" | "month" }[] = [
  { id: "retail_y_rd_sc", title: "Shops yesterday: retail screens and shop tills", left: ["retail", "retailDay"], right: ["till", "retailDay"] },
  { id: "retail_m_rd_sc", title: "Shops this month: retail screens and shop tills", left: ["retail", "retailMonth"], right: ["till", "retailMonth"] },
  { id: "retail_m_rd_tp", title: "Shops this month: retail screens and targets", left: ["retail", "retailMonth"], right: ["targets", "retailMonth"] },
  { id: "retail_m_tp_cv", title: "Shops this month: targets and commission", left: ["targets", "retailMonth"], right: ["commission", "retailMonth"] },
  { id: "retail_y_pd_rd", title: "Shops yesterday: planning and retail screens", left: ["planning", "retailDay"], right: ["retail", "retailDay"], gift: "day" },
  { id: "retail_m_pd_rd", title: "Shops this month: planning and retail screens", left: ["planning", "retailMonth"], right: ["retail", "retailMonth"], gift: "month" },
  { id: "ecom_y_pd_ec", title: "Online yesterday: planning and finance", left: ["planning", "onlineDay"], right: ["today", "onlineDay"] },
  { id: "ecom_m_pd_tp", title: "Online this month: planning and targets", left: ["planning", "onlineMonth"], right: ["targets", "onlineMonth"] },
  { id: "all_y_fb_pd", title: "All sales yesterday: finance and planning", left: ["today", "allDay"], right: ["planning", "allDay"] },
  { id: "all_m_fb_pd", title: "All sales this month: finance and planning", left: ["today", "allMonth"], right: ["planning", "allMonth"] },
  { id: "all_y_fb_fd", title: "All sales yesterday: Finance today and stores and categories", left: ["today", "allDay"], right: ["salesDay", "allDay"] },
  { id: "retail_m_fd_rd", title: "Shops this month: stores and categories and retail screens", left: ["salesMonth", "retailMonth"], right: ["retail", "retailMonth"], gift: "month" },
];

const add = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
const shopName = (code: string) => SHOPS.find((s) => s.code === code)?.name ?? code;

/** Sales by shop between two days. Every shop in `known` is there, with 0 when it sold nothing. */
function byShop(rows: { d: string; shop: string; v: number }[], known: string[], from: string, to: string): TieValue {
  const by: Record<string, number> = Object.fromEntries(known.map((c) => [c, 0]));
  for (const r of rows) if (r.shop && r.d >= from && r.d <= to) by[r.shop] = (by[r.shop] ?? 0) + r.v;
  return { total: add(by), by };
}

/** The feed's shop figures for the day and the month; a period with no row at all is left out, as in the old tool. */
function shopFigures(rows: { d: string; shop: string; v: number }[], known: string[], first: string, day: string): TieFeed["figures"] {
  const out: TieFeed["figures"] = {};
  if (rows.some((r) => r.d === day)) out.retailDay = byShop(rows, known, day, day);
  if (rows.some((r) => r.d >= first && r.d <= day)) out.retailMonth = byShop(rows, known, first, day);
  return out;
}

/** Every feed's figures for `day` and for the month up to it. */
function readFeeds(j: TieInputs, first: string, day: string, today: string): Record<FeedId, TieFeed> {
  const shops = SHOPS.map((s) => s.code as string);
  const month = day.slice(0, 7);
  const inMonth = (d: string) => d >= first && d <= day;
  const feed = (id: FeedId, at: string | undefined, figures: () => TieFeed["figures"]): TieFeed => {
    const base = { name: NAMES[id], at: at ?? "", figures: {} };
    if (!j[id]) return { ...base, why: "could not be read" };
    // A feed read before midnight does not hold the whole of yesterday, so it is behind, not wrong.
    if (base.at.slice(0, 10) !== today) return { ...base, why: base.at ? `last read ${base.at}, before yesterday was over` : "does not say when it was read" };
    return { ...base, figures: figures() };
  };
  const stores = (f: FinanceSales) => f.stores.map((s) => ({ d: day, shop: s.location, v: s.sales, online: s.channel === "ecom" }));

  return {
    today: feed("today", j.today?.generated, () => {
      const out: TieFeed["figures"] = {};
      const rows = j.today!.daily.filter((r) => inMonth(r.d));
      const sum = (list: typeof rows) => ({ total: list.reduce((a, r) => a + r.sales, 0) });
      const online = rows.filter((r) => r.ch === "ecom");
      if (rows.some((r) => r.d === day)) out.allDay = sum(rows.filter((r) => r.d === day));
      if (rows.length) out.allMonth = sum(rows);
      if (online.some((r) => r.d === day)) out.onlineDay = sum(online.filter((r) => r.d === day));
      if (online.length) out.onlineMonth = sum(online);
      return out;
    }),
    planning: feed("planning", j.planning?.generated, () => {
      const rows = j.planning!.rows.filter((r) => inMonth(r.date));
      const one = rows.find((r) => r.date === day);
      const sum = (v: (r: DailySalesRow) => number, list: DailySalesRow[]) => ({ total: list.reduce((a, r) => a + v(r), 0) });
      const out: TieFeed["figures"] = {};
      if (one) out.allDay = sum((r) => r.net_sales, [one]);
      if (rows.length) out.allMonth = sum((r) => r.net_sales, rows);
      // a copy saved by an older version of the app does not split shops and online
      if (one?.net_ecom != null) {
        out.onlineDay = sum((r) => r.net_ecom!, [one]);
        out.retailDay = sum((r) => r.net_sales - r.net_ecom!, [one]);
      }
      if (rows.length && rows.every((r) => r.net_ecom != null)) {
        out.onlineMonth = sum((r) => r.net_ecom!, rows);
        out.retailMonth = sum((r) => r.net_sales - r.net_ecom!, rows);
      }
      return out;
    }),
    retail: feed("retail", j.retail?.generated, () => {
      const rows = j.retail!.shop_day.map((r) => ({ d: r.d, shop: r.loc, v: r.s - r.ret }));
      return shopFigures(rows, [...new Set([...shops, ...rows.map((r) => r.shop)])], first, day);
    }),
    till: feed("till", j.till?.generated, () => {
      const rows = j.till!.shops.flatMap((s) => s.days.map((d) => ({ d: d.d, shop: s.code, v: d.pos.net })));
      return shopFigures(rows, j.till!.shops.map((s) => s.code), first, day);
    }),
    targets: feed("targets", j.targets?.generated, () => {
      const t = j.targets!;
      if (t.month !== month) return {};
      return { retailMonth: { total: t.retail_mtd, by: Object.fromEntries(t.stores.map((s) => [s.code, s.mtd])) }, onlineMonth: { total: t.ecom.mtd } };
    }),
    commission: feed("commission", j.commission?.generated, () => {
      const c = j.commission!;
      const by = Object.fromEntries(c.managers.filter((m) => m.store_code).map((m) => [m.store_code, m.shop_net]));
      return c.month !== month || !Object.keys(by).length ? {} : { retailMonth: { total: add(by), by } };
    }),
    salesDay: feed("salesDay", j.salesDay?.generated, () => {
      const f = j.salesDay!;
      if (f.period.start !== day || f.period.end !== day || !f.stores.length) return {};
      return { allDay: { total: stores(f).reduce((a, r) => a + r.v, 0) } };
    }),
    salesMonth: feed("salesMonth", j.salesMonth?.generated, () => {
      const f = j.salesMonth!;
      if (f.period.start !== first || f.period.end !== day) return {};
      return shopFigures(stores(f).filter((r) => !r.online), [...new Set([...shops, ...stores(f).filter((r) => !r.online).map((r) => r.shop)])], first, day);
    }),
  };
}

/** "2026-12-28 18:10", Pakistan time, in milliseconds. */
export const stampMs = (at: string) => Date.parse(`${at.slice(0, 10)}T${at.slice(11, 16)}:00+05:00`);

export const overLimit = (a: number, b: number) => Math.abs(a - b) > Math.max(TIEOUT_LIMIT.rupees, (Math.abs(a) * TIEOUT_LIMIT.pct) / 100);

function check(c: (typeof CHECKS)[number], feeds: Record<FeedId, TieFeed>, gift: TieValue | null): TieCheck {
  const l = feeds[c.left[0]];
  const r = feeds[c.right[0]];
  const lv = l.figures[c.left[1]];
  const rv = r.figures[c.right[1]];
  const base = { id: c.id, title: c.title, left: { name: l.name, at: l.at, value: null }, right: { name: r.name, at: r.at, value: null }, gift: 0, diff: null, shops: [] };
  const skip = (note: string): TieCheck => ({ ...base, status: "skipped", note });
  for (const [f, v] of [[l, lv], [r, rv]] as const) if (!v || !Number.isFinite(v.total)) return skip(`${f.name}: ${f.why ?? "no figure for this period"}.`);
  // Without the GiftKarte bills the two sides follow different rules, so their difference would mean nothing.
  if (c.gift && !gift) return skip("GiftKarte bills could not be read today, and this check needs them.");

  let left = lv!.total;
  let right = rv!.total + (gift?.total ?? 0);
  let added = gift?.total ?? 0;
  let shops: TieCheck["shops"] = [];
  if (lv!.by && rv!.by) {
    const codes = Object.keys(lv!.by).filter((code) => code in rv!.by!);
    if (!codes.length) return skip("The two feeds have no shop in common.");
    const rows = codes.map((code) => ({ code, left: lv!.by![code], right: rv!.by![code] + (gift?.by?.[code] ?? 0) }));
    left = rows.reduce((a, x) => a + x.left, 0);
    right = rows.reduce((a, x) => a + x.right, 0);
    added = codes.reduce((a, code) => a + (gift?.by?.[code] ?? 0), 0);
    // one shop too high and another too low can cancel out in the total, so each shop is held to the limit as well
    shops = rows
      .filter((x) => overLimit(x.left, x.right))
      .map((x) => ({ name: shopName(x.code), left: Math.round(x.left), right: Math.round(x.right), diff: Math.round(x.left - x.right) }))
      .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  }
  const out = {
    ...base,
    left: { ...base.left, value: Math.round(left) },
    right: { ...base.right, value: Math.round(right) },
    gift: Math.round(added),
    diff: Math.round(left - right),
    shops,
  };
  if (!overLimit(left, right) && !shops.length) return { ...out, status: "ok", note: "" };
  const sameRun = Math.abs(stampMs(l.at) - stampMs(r.at)) <= TIEOUT_LIMIT.sameRunMinutes * 60_000;
  return { ...out, status: sameRun ? "red" : "amber", note: sameRun ? "" : `Read at different times (${l.at.slice(11)} and ${r.at.slice(11)}), so GTech may have received bills in between.` };
}

/** The 12 checks for yesterday and the month up to yesterday. `today` is the date in Pakistan. */
export function runChecks(j: TieInputs, today: string): TieReport {
  // On the 1st the window is the whole of last month. Targets and commission are on the new month then, so they are skipped.
  const { yesterday, first } = todayDates(today);
  const feeds = readFeeds(j, first, yesterday, today);
  const lines = j.gift?.generated.slice(0, 10) === today ? j.gift.lines?.map((b) => ({ d: b.d, shop: b.shop, v: b.net })) : undefined;
  const gift = lines ? { day: byShop(lines, [], yesterday, yesterday), month: byShop(lines, [], first, yesterday) } : null;
  return { yesterday, checks: CHECKS.map((c) => check(c, feeds, c.gift ? (gift?.[c.gift] ?? null) : null)) };
}

const rs = (n: number | null) => `${(n ?? 0) < 0 ? "-" : ""}Rs ${Math.abs(n ?? 0).toLocaleString("en-US")}`;

/** One check in plain words, with both figures and the shop that differs most. */
export function checkLine(c: TieCheck): string {
  const shop = c.shops[0];
  return `${c.title}. ${c.left.name} ${rs(c.left.value)}, ${c.right.name} ${rs(c.right.value)}${c.gift ? " with GiftKarte bills" : ""}: ${rs(Math.abs(c.diff ?? 0))} apart.${shop ? ` Largest gap: ${shop.name}, ${rs(shop.left)} against ${rs(shop.right)}.` : ""}`;
}
