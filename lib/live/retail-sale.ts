import { sqlText } from "@/lib/services/sql";
import { CENTRAL_WAREHOUSE, ECOM, FRESH_MS_1_MIN, RETAIL_SALE_FALLBACK_KEY, RETAIL_SALE_GIFT, RETAIL_SALE_STOCK_FRESH_MS, SERVE_STALE, SHOPS } from "@/lib/constants";
import type { RetailSale, RetailSaleConfig, RetailSaleStore, RetailSaleTerritory, SaleDesign, SaleShop, Zone } from "@/lib/types";
import { getPool } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";
import { readAppConfig } from "@/lib/live/app-config";
import { readTargetsConfig } from "@/lib/live/targets-config";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";
import { onlineDaysSql } from "@/lib/live/online-days";
import { saleOn } from "@/lib/sale-campaign";
import { addDays, pktToday } from "@/lib/services/dates";
import { createHash } from "node:crypto";

function n(value: unknown) {
  const x = Number(value);
  return Number.isFinite(x) ? x : 0;
}

function monthDays(month: string) {
  const out: string[] = [];
  for (let day = month + "-01"; day.slice(0, 7) === month; day = addDays(day, 1)) out.push(day);
  return out;
}

function pct(part: number, whole: number | null) {
  if (whole == null || whole <= 0) return null;
  return Math.round((100 * part) / whole);
}

function zoneShares(zone: SaleShop["zoneSales"]): SaleShop["zones"] {
  const total = zone.R + zone.B + zone.F + zone.O + zone.G;
  return total > 0 ? { red: pct(zone.R, total) || 0, b2g1: pct(zone.B, total) || 0, full: pct(zone.F, total) || 0, other: pct(zone.O + zone.G, total) || 0 } : null;
}

/**
 * Every shop of a board added up as one "All shops" row (My Outlet's sale page). Today and month come from the
 * board's own shop totals (network), the rest is the sum of its shops. Pass a board built for the viewer's shops.
 */
export function combinedShop(board: RetailSale): SaleShop {
  const rows = board.shops;
  const add = (pick: (shop: SaleShop) => number) => rows.reduce((total, shop) => total + pick(shop), 0);
  const net = board.network;
  const yesterdayNet = add((shop) => shop.yesterday.net);
  const yesterdayTarget = rows.some((shop) => shop.yesterday.target != null) ? add((shop) => shop.yesterday.target || 0) : null;
  const zone = { R: 0, B: 0, F: 0, O: 0, G: 0 };
  for (const shop of rows) for (const key of ["R", "B", "F", "O", "G"] as const) zone[key] += shop.zoneSales?.[key] || 0;
  const redSold = add((shop) => shop.redSold);
  const redLeft = add((shop) => shop.redLeft);
  return {
    code: "all",
    name: `All shops (${rows.length})`,
    territory: null,
    rank: null,
    today: { net: net.todayNet, target: net.todayTarget, pct: net.todayPct, bills: net.bills, atv: net.atv, upt: net.upt },
    yesterday: { net: yesterdayNet, target: yesterdayTarget, pct: pct(yesterdayNet, yesterdayTarget), bills: add((shop) => shop.yesterday.bills) },
    month: { net: net.monthNet, target: net.monthTarget, pct: net.monthPct, pace: net.pace, need: net.need, bills: add((shop) => shop.month.bills), perDay: rows.some((shop) => shop.month.perDay != null) ? add((shop) => shop.month.perDay || 0) : null },
    zones: zoneShares(zone),
    zoneSales: zone,
    redSold,
    redLeft,
    sellThrough: pct(redSold, redSold + redLeft),
    // the board's day list is newest first; the chart reads oldest first
    series: [...board.days].reverse().map((day) => ({ day: day.day, net: day.net, target: day.target })),
  };
}

function isDay(value: unknown) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isCode(value: string) {
  return /^\d{11}$/.test(value);
}

function designOk(value: string) {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,40}$/.test(value);
}

function weekdayWeights(raw: Record<string, unknown>) {
  return Array.from({ length: 7 }, (_, index) => n((raw.weekday_weights as Record<string, unknown> | undefined)?.[String(index)]) || 1);
}

/**
 * How much each weekday sells against the others (Sunday first), as this board spreads a month's target over its days.
 * Today spreads it with the same weights, so both show the same day target. The sale's dates are not used. Null when the
 * setting could not be read.
 */
export async function readWeekdayWeights(): Promise<number[] | null> {
  const raw = await readAppConfig<Record<string, unknown>>("red_november");
  return raw ? weekdayWeights(raw) : null;
}

async function loadConfig(): Promise<RetailSaleConfig | null> {
  const raw = await readAppConfig<Record<string, unknown>>("red_november");
  if (!raw) return null;
  if (!isDay(raw.from) || !isDay(raw.launch) || !isDay(raw.to)) return null;
  const weights = weekdayWeights(raw);
  const months: RetailSaleConfig["months"] = {};
  for (const [month, row] of Object.entries((raw.months || {}) as Record<string, { shops?: unknown; online?: unknown }>)) {
    if (/^\d{4}-\d{2}$/.test(month)) months[month] = { shops: n(row?.shops), online: n(row?.online) };
  }
  const stores: RetailSaleStore[] = [];
  for (const [code, row] of Object.entries((raw.stores || {}) as Record<string, { name?: unknown; targets?: Record<string, unknown> }>)) {
    if (!isCode(code)) continue;
    const targets: Record<string, number> = {};
    for (const [month, value] of Object.entries(row?.targets || {})) if (/^\d{4}-\d{2}$/.test(month)) targets[month] = n(value);
    stores.push({ code, name: String(row?.name || SHOPS.find((shop) => shop.code === code)?.name || code), targets });
  }
  // The month targets come from the targets document (the one the targets screen and the CEO's approval write), so the
  // sale board always shows the approved month. The sale setup's own copy went stale once (December 2026: it still held
  // 26.5M for the shops after 28.25M was approved) and is now only used for a month the targets document does not hold.
  try {
    const doc = (await readTargetsConfig()) as { months?: Record<string, { ecom?: { target?: unknown }; retail?: { total?: unknown; stores?: { code?: unknown; target?: unknown }[] } }> } | null;
    for (const [month, row] of Object.entries(doc?.months || {})) {
      if (!/^\d{4}-\d{2}$/.test(month) || month < String(raw.from).slice(0, 7)) continue;
      const set = new Map((row?.retail?.stores || []).map((s) => [String(s?.code || ""), n(s?.target)] as const).filter(([, target]) => target > 0));
      if (!set.size) continue;
      let shops = 0;
      for (const store of stores) {
        const target = set.get(store.code);
        if (target) store.targets[month] = target;
        shops += store.targets[month] || 0;
      }
      months[month] = { shops, online: n(row?.ecom?.target) || months[month]?.online || 0 };
    }
  } catch (e) {
    console.warn("[retail-sale] targets document not read, using the sale setup's own targets:", e instanceof Error ? e.message.slice(0, 120) : e);
  }
  const territories: RetailSaleTerritory[] = [];
  for (const [key, row] of Object.entries((raw.territories || {}) as Record<string, { label?: unknown; shops?: unknown[] }>)) {
    const shops = (row?.shops || []).map(String).filter(isCode);
    if (shops.length) territories.push({ key, label: String(row?.label || key), shops });
  }
  const zones = new Map<string, Zone>();
  for (const [design, zone] of Object.entries((raw.zones || {}) as Record<string, unknown>)) {
    const code = String(zone || "");
    if (designOk(design) && (code === "R" || code === "B" || code === "F" || code === "O")) zones.set(design, code);
  }
  const names = new Map<string, string>();
  for (const [design, name] of Object.entries((raw.red_names || {}) as Record<string, unknown>)) {
    if (designOk(design)) names.set(design, String(name || ""));
  }
  const prices = new Map<string, number>();
  for (const [design, price] of Object.entries((raw.red_prices || {}) as Record<string, unknown>)) {
    if (designOk(design) && n(price) > 0) prices.set(design, n(price));
  }
  return {
    sale: saleOn(raw),
    from: String(raw.from),
    launch: String(raw.launch),
    factor: n(raw.pre_launch_factor) || 1,
    weights,
    months,
    stores,
    territories,
    zones,
    names,
    prices,
  };
}

function weight(cfg: RetailSaleConfig, day: string) {
  const value = cfg.weights[new Date(day + "T00:00:00Z").getUTCDay()] || 1;
  return day < cfg.launch ? value * cfg.factor : value;
}

function shopDayTarget(cfg: RetailSaleConfig, store: RetailSaleStore, day: string) {
  const month = day.slice(0, 7);
  const target = store.targets[month];
  if (!target || day < cfg.from) return null;
  const total = monthDays(month).reduce((sum, item) => sum + weight(cfg, item), 0);
  return total ? (target * weight(cfg, day)) / total : null;
}

/**
 * The Red November sale board. With `codes`, every figure covers only those shops (a regional manager's territory).
 * The central warehouse, e-com stock and online orders are not per shop, so a scoped board leaves them out.
 */
export async function getRetailSale(codes?: string[]): Promise<RetailSale | null> {
  // The setup read is itself cached (app-config), so it runs per call: a missing setup is reported and never cached.
  const all = await loadConfig();
  if (!all || !all.stores.length) {
    markFallback(RETAIL_SALE_FALLBACK_KEY, "The sale setup is not available from the app store (or has no shops), so the sale numbers are not shown.");
    return null;
  }
  clearFallback(RETAIL_SALE_FALLBACK_KEY);
  // One cached board per shop scope ("all" for head office, or the sorted shop codes for a scoped board).
  const key = codes ? [...codes].sort().join(",") : "all";
  return cached(`retail-sale:v3:${key}:${pktToday()}`, FRESH_MS_1_MIN / 1000, () => build(all, codes), SERVE_STALE);
}

/**
 * Red November stock on hand by shop and design: the slowest read of the sale board (4 to 5 s against GTech), and a count
 * that changes more slowly than sales. It is a feed of its own with a 15-minute timer, so most rebuilds of the board skip it.
 * The key carries the shop scope and the design list, so a changed setup or a different scope never reads another's count.
 * A refresh of the board does not re-read it; it is read again once 15 minutes have passed.
 */
async function getRedStock(stockIn: string, redIn: string, scope: string): Promise<Record<string, unknown>[]> {
  if (redIn === "''") return [];
  const designs = createHash("sha1").update(redIn).digest("hex").slice(0, 10);
  return cached(
    `retail-sale-stock:v1:${scope}:${designs}:${pktToday()}`,
    RETAIL_SALE_STOCK_FRESH_MS / 1000,
    async () => {
      const db = await getPool();
      const request = db.request();
      request.timeout = 120000;
      const result = await request.query(`
    SELECT b.Location loc, LTRIM(RTRIM(m.design)) dn,
      CAST(SUM(b.OpQty+b.PurQty+b.StockIn+b.Adjustment-b.NetSales-b.StockOut-b.Hold) AS float) units
    FROM FinishGoodsStockBalance b
    JOIN (SELECT Barcode, MAX(NULLIF(LTRIM(RTRIM(DesignNo)),'')) design FROM MasterData GROUP BY Barcode) m ON m.Barcode=b.Barcode
    WHERE b.Location IN (${stockIn}) AND LTRIM(RTRIM(m.design)) IN (${redIn})
    GROUP BY b.Location, LTRIM(RTRIM(m.design))
    HAVING SUM(b.OpQty+b.PurQty+b.StockIn+b.Adjustment-b.NetSales-b.StockOut-b.Hold)>0;
  `);
      return ((result.recordset || []) as Record<string, unknown>[]).map((row) => ({ loc: row.loc, dn: row.dn, units: row.units }));
    },
    SERVE_STALE,
  );
}

async function build(all: RetailSaleConfig, codes?: string[]): Promise<RetailSale> {
  const cfg = codes ? scopedConfig(all, codes) : all;
  const today = pktToday();
  const preview = today < cfg.from;
  // The figures follow the calendar: they go on after the last day of a sale, with that month's approved targets.
  const month = (preview ? cfg.from : today).slice(0, 7);
  const start = preview ? addDays(today, -13) : month + "-01" < cfg.from ? cfg.from : month + "-01";
  const readFrom = start < addDays(today, -1) ? start : addDays(today, -1); // on the 1st, yesterday is in the month before
  const end = addDays(today, 1);
  const days: string[] = [];
  for (let day = start; day <= today; day = addDays(day, 1)) days.push(day);
  const left = preview ? null : monthDays(month).filter((day) => day > today).length;
  const shopIn = cfg.stores.map((store) => sqlText(store.code)).join(",");
  // Stock on hand: a scoped board counts only its shops, not the central warehouse or e-com.
  const stockIn = codes ? shopIn : `${shopIn},${sqlText(CENTRAL_WAREHOUSE)},${sqlText(ECOM)}`;
  const redIn = [...cfg.zones.entries()].filter(([, zone]) => zone === "R").map(([design]) => sqlText(design)).join(",") || "''";
  const db = await getPool();
  const request = db.request();
  request.timeout = 120000;
  // The stock count runs beside the sales statements (its own connection) and is kept on its own, slower timer.
  const stockRows = getRedStock(stockIn, redIn, codes ? [...codes].sort().join(",") : "all");
  const batch = await request.query(`
    SELECT CONVERT(char(10), s.BillDate, 126) d, s.Location loc,
      COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) bills,
      CAST(SUM(s.Qty) AS float) units,
      CAST(SUM(s.NetSale) AS bigint) net
    FROM SalesBI s
    WHERE s.BillDate>=${sqlText(readFrom)} AND s.BillDate<${sqlText(end)} AND s.Location IN (${shopIn}) ${RETAIL_SALE_GIFT}
    GROUP BY CONVERT(char(10), s.BillDate, 126), s.Location;

    SELECT CONVERT(char(10), s.BillDate, 126) d, s.Location loc, LTRIM(RTRIM(m.design)) dn,
      CAST(SUM(s.NetSale) AS bigint) net, CAST(SUM(s.Qty) AS float) units
    FROM SalesBI s
    JOIN (SELECT Barcode, MAX(NULLIF(LTRIM(RTRIM(DesignNo)),'')) design FROM MasterData GROUP BY Barcode) m ON m.Barcode=s.Barcode
    WHERE s.BillDate>=${sqlText(readFrom)} AND s.BillDate<${sqlText(end)} AND s.Location IN (${shopIn}) ${RETAIL_SALE_GIFT}
    GROUP BY CONVERT(char(10), s.BillDate, 126), s.Location, LTRIM(RTRIM(m.design));

    ${onlineDaysSql(readFrom, end, codes ? "AND 1=0" : "")};
  `);
  // assemble() reads the sets in the order sales per day, sales per design, stock, online orders.
  const got = (batch.recordsets || []) as Record<string, unknown>[][];
  const sets: Record<string, unknown>[][] = [got[0] || [], got[1] || [], await stockRows, got[2] || []];
  const stamp = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
  const data: RetailSale = {
    ...assemble(cfg, today, preview, month, days, left, sets),
    scoped: Boolean(codes),
    generated: `${stamp.slice(0, 10)} ${stamp.slice(11, 16)}`,
  };
  return data;
}

function assemble(
  cfg: RetailSaleConfig,
  today: string,
  preview: boolean,
  month: string,
  days: string[],
  left: number | null,
  sets: Record<string, unknown>[][],
): Omit<RetailSale, "scoped"> {
  const shopDay = new Map<string, { net: number; bills: number; units: number }>();
  for (const row of sets[0] || []) shopDay.set(`${String(row.d).slice(0, 10)}|${row.loc}`, { net: n(row.net), bills: n(row.bills), units: n(row.units) });
  const zones = new Map<string, Record<Zone | "G", number>>();
  const redSold = new Map<string, number>();
  const redSoldShop = new Map<string, number>();
  for (const row of sets[1] || []) {
    const day = String(row.d).slice(0, 10);
    const loc = String(row.loc || "");
    const design = String(row.dn || "");
    const zone = cfg.zones.get(design) || "O";
    const key = `${day}|${loc}`;
    const bag = zones.get(key) || { R: 0, B: 0, F: 0, O: 0, G: 0 };
    bag[zone] += n(row.net);
    zones.set(key, bag);
    if (zone === "R" && day >= cfg.launch && day >= days[0]) {
      redSold.set(design, (redSold.get(design) || 0) + n(row.units));
      redSoldShop.set(loc, (redSoldShop.get(loc) || 0) + n(row.units));
    }
  }
  const onhand = new Map<string, number>();
  const onDesign = new Map<string, number>();
  let redCentral = 0;
  let redEcom = 0;
  for (const row of sets[2] || []) {
    const loc = String(row.loc || "");
    const design = String(row.dn || "");
    const units = n(row.units);
    onDesign.set(design, (onDesign.get(design) || 0) + units);
    if (loc === CENTRAL_WAREHOUSE) redCentral += units;
    else if (loc === ECOM) redEcom += units;
    else onhand.set(loc, (onhand.get(loc) || 0) + units);
  }
  const online = new Map<string, { net: number; orders: number }>();
  for (const row of sets[3] || []) online.set(String(row.d).slice(0, 10), { net: n(row.net), orders: n(row.orders) });

  const yesterday = addDays(today, -1);
  const beforeToday = days.filter((day) => day < today);
  const fact = (code: string, day: string) => shopDay.get(`${day}|${code}`) || { net: 0, bills: 0, units: 0 };
  const sum = (code: string, list: string[]) => list.reduce((total, day) => {
    const row = fact(code, day);
    total.net += row.net;
    total.bills += row.bills;
    total.units += row.units;
    return total;
  }, { net: 0, bills: 0, units: 0 });
  const targetOf = (store: RetailSaleStore, list: string[]) => (preview ? null : list.reduce((total, day) => total + (shopDayTarget(cfg, store, day) || 0), 0));

  const shops: SaleShop[] = cfg.stores.map((store) => {
    const now = fact(store.code, today);
    const prior = fact(store.code, yesterday);
    const monthSales = sum(store.code, days);
    const toYesterday = sum(store.code, beforeToday);
    const todayTarget = preview ? null : shopDayTarget(cfg, store, today);
    const yesterdayTarget = preview ? null : shopDayTarget(cfg, store, yesterday);
    const monthTarget = preview ? null : store.targets[month] || null;
    const zone = { R: 0, B: 0, F: 0, O: 0, G: 0 };
    for (const day of days) {
      const row = zones.get(`${day}|${store.code}`);
      if (!row) continue;
      zone.R += row.R;
      zone.B += row.B;
      zone.F += row.F;
      zone.O += row.O;
      zone.G += row.G;
    }
    const sold = Math.round(redSoldShop.get(store.code) || 0);
    const leftUnits = Math.round(onhand.get(store.code) || 0);
    return {
      code: store.code,
      name: store.name,
      territory: cfg.territories.find((area) => area.shops.includes(store.code))?.key || null,
      rank: null,
      today: {
        net: Math.round(now.net),
        target: todayTarget == null ? null : Math.round(todayTarget),
        pct: pct(now.net, todayTarget),
        bills: now.bills,
        atv: now.bills ? Math.round(now.net / now.bills) : null,
        upt: now.bills ? Math.round((10 * now.units) / now.bills) / 10 : null,
      },
      yesterday: {
        net: Math.round(prior.net),
        target: yesterdayTarget == null ? null : Math.round(yesterdayTarget),
        pct: pct(prior.net, yesterdayTarget),
        bills: prior.bills,
      },
      month: {
        net: Math.round(monthSales.net),
        target: monthTarget,
        pct: pct(monthSales.net, monthTarget),
        pace: pct(toYesterday.net, targetOf(store, beforeToday)),
        need: monthTarget && left ? Math.round(Math.max(0, monthTarget - monthSales.net) / left) : null,
        bills: monthSales.bills,
        // full days only: today is still trading
        perDay: beforeToday.length ? Math.round(toYesterday.net / beforeToday.length) : null,
      },
      zones: zoneShares(zone),
      zoneSales: zone,
      redSold: sold,
      redLeft: leftUnits,
      sellThrough: pct(sold, sold + leftUnits),
      series: days.map((day) => {
        const target = preview ? null : shopDayTarget(cfg, store, day);
        return { day, net: Math.round(fact(store.code, day).net), target: target == null ? null : Math.round(target) };
      }),
    };
  });
  shops.filter((shop) => shop.month.pace != null).sort((a, b) => (b.month.pace || 0) - (a.month.pace || 0)).forEach((shop, index) => {
    shop.rank = index + 1;
  });

  const add = (pick: (shop: SaleShop) => number) => shops.reduce((total, shop) => total + pick(shop), 0);
  const todayNet = add((shop) => shop.today.net);
  const monthNet = add((shop) => shop.month.net);
  const monthTarget = preview ? null : cfg.months[month]?.shops || null;
  // a month with no approved target has none for the day either: not a target of zero
  const todayTarget = monthTarget ? add((shop) => shop.today.target || 0) : null;
  const toYesterdayNet = monthNet - todayNet;
  const paceTarget = preview ? null : cfg.stores.reduce((total, store) => total + (targetOf(store, beforeToday) || 0), 0);
  const todayBills = add((shop) => shop.today.bills);
  const todayUnits = cfg.stores.reduce((total, store) => total + fact(store.code, today).units, 0);
  const onlineNet = days.reduce((total, day) => total + (online.get(day)?.net || 0), 0);
  const onlineOrders = days.reduce((total, day) => total + (online.get(day)?.orders || 0), 0);
  const onlineMonth = preview ? null : cfg.months[month]?.online || null;
  const onlineToDate = preview ? null : days.reduce((total, day) => {
    if (day < cfg.from || !onlineMonth) return total;
    return total + onlineMonth / monthDays(day.slice(0, 7)).length;
  }, 0);
  const series = days.map((day) => ({
    day,
    net: Math.round(cfg.stores.reduce((total, store) => total + fact(store.code, day).net, 0)),
    target: !monthTarget ? null : Math.round(cfg.stores.reduce((total, store) => total + (shopDayTarget(cfg, store, day) || 0), 0)),
    bills: cfg.stores.reduce((total, store) => total + fact(store.code, day).bills, 0),
  }));
  const designs: SaleDesign[] = [];
  for (const [design, zone] of cfg.zones) {
    if (zone !== "R") continue;
    const sold = Math.round(redSold.get(design) || 0);
    const held = Math.round(onDesign.get(design) || 0);
    if (sold > 0 || held > 0) designs.push({ design, name: cfg.names.get(design) || "", price: cfg.prices.get(design) ?? null, sold, onhand: held });
  }
  const visits = cfg.territories.map((area) => ({ area: area.label, days: visitDays(area, shops, preview) }));
  return {
    sale: cfg.sale,
    today,
    from: cfg.from,
    launch: cfg.launch,
    preview,
    daysToLaunch: today < cfg.launch ? Math.round((Date.parse(cfg.launch) - Date.parse(today)) / 86400000) : 0,
    daysLeft: left,
    network: {
      todayNet,
      todayTarget,
      todayPct: pct(todayNet, todayTarget),
      bills: todayBills,
      atv: todayBills ? Math.round(todayNet / todayBills) : null,
      upt: todayBills ? Math.round((10 * todayUnits) / todayBills) / 10 : null,
      monthNet,
      monthTarget,
      monthPct: pct(monthNet, monthTarget),
      pace: pct(toYesterdayNet, paceTarget),
      need: monthTarget && left ? Math.round(Math.max(0, monthTarget - monthNet) / left) : null,
      onlineNet: Math.round(onlineNet),
      onlineOrders,
      onlineTarget: onlineMonth,
      onlinePace: pct(onlineNet, onlineToDate),
      totalNet: Math.round(monthNet + onlineNet),
      totalTarget: monthTarget && onlineMonth ? monthTarget + onlineMonth : null,
    },
    territories: cfg.territories.map((area) => {
      const rows = shops.filter((shop) => shop.territory === area.key);
      const net = rows.reduce((total, shop) => total + shop.month.net, 0);
      const target = preview ? null : rows.reduce((total, shop) => total + (shop.month.target || 0), 0) || null;
      const prior = rows.reduce((total, shop) => total + shop.month.net - shop.today.net, 0);
      const priorTarget = preview ? null : cfg.stores.filter((store) => area.shops.includes(store.code)).reduce((total, store) => total + (targetOf(store, beforeToday) || 0), 0);
      return { key: area.key, label: area.label, shops: rows.length, monthNet: net, monthTarget: target, pace: pct(prior, priorTarget) };
    }),
    shops: shops.sort((a, b) => (b.month.pace ?? -1) - (a.month.pace ?? -1) || b.month.net - a.month.net),
    days: series.reverse(),
    top: designs.filter((row) => row.sold > 0).sort((a, b) => b.sold - a.sold).slice(0, 10),
    slow: designs.filter((row) => row.onhand >= 30).sort((a, b) => a.sold / (a.sold + a.onhand) - b.sold / (b.sold + b.onhand) || b.onhand - a.onhand).slice(0, 10),
    redCentral: Math.round(redCentral),
    redEcom: Math.round(redEcom),
    visits,
  };
}

function visitDays(area: RetailSaleTerritory, shops: SaleShop[], preview: boolean) {
  const mine = shops.filter((shop) => area.shops.includes(shop.code));
  const order = mine.slice().sort((a, b) => {
    if (!preview && a.month.pace != null && b.month.pace != null) return a.month.pace - b.month.pace;
    return (b.month.target || 0) - (a.month.target || 0);
  });
  const slots = order.concat(order.slice(0, Math.max(0, 6 - order.length)));
  const plan: (SaleShop | null)[] = [null, null, null, null, null, null];
  const queue = slots.slice();
  let guard = 0;
  while (queue.length && guard < 60) {
    const shop = queue.shift()!;
    let placed = false;
    for (let day = 0; day < 6; day += 1) {
      if (plan[day]) continue;
      if ((day > 0 && plan[day - 1] === shop) || (day < 5 && plan[day + 1] === shop)) continue;
      plan[day] = shop;
      placed = true;
      break;
    }
    if (!placed) {
      const open = plan.findIndex((item) => !item);
      if (open >= 0) plan[open] = shop;
    }
    guard += 1;
  }
  return plan.map((shop) => shop?.name || "—");
}

/**
 * The configuration narrowed to some shops. The month targets are rebuilt from those shops only, and the online
 * target is dropped, because online orders are not recorded per shop.
 */
function scopedConfig(all: RetailSaleConfig, codes: string[]): RetailSaleConfig {
  const stores = all.stores.filter((store) => codes.includes(store.code));
  const months: RetailSaleConfig["months"] = {};
  for (const month of Object.keys(all.months)) {
    months[month] = { shops: stores.reduce((total, store) => total + (store.targets[month] || 0), 0), online: 0 };
  }
  const territories = all.territories.filter((area) => area.shops.some((code) => codes.includes(code)));
  return { ...all, stores, months, territories };
}
