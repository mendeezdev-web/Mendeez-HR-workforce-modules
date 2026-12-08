import { getPool } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { readAppConfig } from "@/lib/live/app-config";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";
import { SHOPS } from "@/lib/shops";
import { addDays, pktToday } from "@/lib/services/dates";

const FALLBACK_KEY = "retail-sale";
const FRESH_MS = 60_000;
const CENTRAL = "00100020001";
const ECOM = "00100010019";
const GIFT = "AND s.BillNo NOT IN (SELECT BillNo FROM tblPosMst WHERE Description LIKE 'Sales From GiftKarte%')";

type Zone = "R" | "B" | "F" | "O";
type Store = { code: string; name: string; targets: Record<string, number> };
type Territory = { key: string; label: string; shops: string[] };
type Config = {
  name: string;
  from: string;
  launch: string;
  to: string;
  factor: number;
  weights: number[];
  months: Record<string, { shops: number; online: number }>;
  stores: Store[];
  territories: Territory[];
  zones: Map<string, Zone>;
  names: Map<string, string>;
  /** the red-table price of each design (red_prices in the setup), Rs incl. GST */
  prices: Map<string, number>;
};

export type SaleDay = { day: string; net: number; target: number | null; bills: number };
export type SaleZones = { red: number; b2g1: number; full: number; other: number } | null;
export type SaleShop = {
  code: string;
  name: string;
  territory: string | null;
  rank: number | null;
  today: { net: number; target: number | null; pct: number | null; bills: number; atv: number | null; upt: number | null };
  yesterday: { net: number; target: number | null; pct: number | null; bills: number };
  month: { net: number; target: number | null; pct: number | null; pace: number | null; need: number | null; bills: number };
  zones: SaleZones;
  redSold: number;
  redLeft: number;
  sellThrough: number | null;
};
export type SaleDesign = { design: string; name: string; price: number | null; sold: number; onhand: number };
export type SaleVisit = { area: string; days: string[] };
export type RetailSale = {
  name: string;
  today: string;
  from: string;
  launch: string;
  to: string;
  preview: boolean;
  closed: boolean;
  daysToLaunch: number;
  daysLeft: number | null;
  network: {
    todayNet: number;
    todayTarget: number | null;
    todayPct: number | null;
    bills: number;
    atv: number | null;
    upt: number | null;
    monthNet: number;
    monthTarget: number | null;
    monthPct: number | null;
    pace: number | null;
    need: number | null;
    onlineNet: number;
    onlineOrders: number;
    onlineTarget: number | null;
    onlinePace: number | null;
    totalNet: number;
    totalTarget: number | null;
  };
  territories: { key: string; label: string; shops: number; monthNet: number; monthTarget: number | null; pace: number | null }[];
  shops: SaleShop[];
  days: SaleDay[];
  top: SaleDesign[];
  slow: SaleDesign[];
  redCentral: number;
  redEcom: number;
  visits: SaleVisit[];
  /** True when the board covers only the shops this person may see (see getRetailSale). */
  scoped: boolean;
};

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

function isDay(value: unknown) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isCode(value: string) {
  return /^\d{11}$/.test(value);
}

function designOk(value: string) {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,40}$/.test(value);
}

async function loadConfig(): Promise<Config | null> {
  const raw = await readAppConfig<Record<string, unknown>>("red_november");
  if (!raw) return null;
  if (!isDay(raw.from) || !isDay(raw.launch) || !isDay(raw.to)) return null;
  const weights = Array.from({ length: 7 }, (_, index) => n((raw.weekday_weights as Record<string, unknown> | undefined)?.[String(index)]) || 1);
  const months: Config["months"] = {};
  for (const [month, row] of Object.entries((raw.months || {}) as Record<string, { shops?: unknown; online?: unknown }>)) {
    if (/^\d{4}-\d{2}$/.test(month)) months[month] = { shops: n(row?.shops), online: n(row?.online) };
  }
  const stores: Store[] = [];
  for (const [code, row] of Object.entries((raw.stores || {}) as Record<string, { name?: unknown; targets?: Record<string, unknown> }>)) {
    if (!isCode(code)) continue;
    const targets: Record<string, number> = {};
    for (const [month, value] of Object.entries(row?.targets || {})) if (/^\d{4}-\d{2}$/.test(month)) targets[month] = n(value);
    stores.push({ code, name: String(row?.name || SHOPS.find((shop) => shop.code === code)?.name || code), targets });
  }
  const territories: Territory[] = [];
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
    name: String(raw.name || "Red November"),
    from: String(raw.from),
    launch: String(raw.launch),
    to: String(raw.to),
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

function weight(cfg: Config, day: string) {
  const value = cfg.weights[new Date(day + "T00:00:00Z").getUTCDay()] || 1;
  return day < cfg.launch ? value * cfg.factor : value;
}

function shopDayTarget(cfg: Config, store: Store, day: string) {
  const month = day.slice(0, 7);
  const target = store.targets[month];
  if (!target || day < cfg.from || day > cfg.to) return null;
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
    markFallback(FALLBACK_KEY, "The Red November sale setup is not available from the app store (or has no shops), so the sale numbers are not shown.");
    return null;
  }
  clearFallback(FALLBACK_KEY);
  // One cached board per shop scope ("all" for head office, or the sorted shop codes for a scoped board).
  const key = codes ? [...codes].sort().join(",") : "all";
  return cached(`retail-sale:${key}:${pktToday()}`, FRESH_MS / 1000, () => build(all, codes), SERVE_STALE);
}

async function build(all: Config, codes?: string[]): Promise<RetailSale> {
  const cfg = codes ? scopedConfig(all, codes) : all;
  const today = pktToday();
  const preview = today < cfg.from;
  const closed = today > cfg.to;
  const asOf = closed ? cfg.to : today;
  const month = (preview ? cfg.from : asOf).slice(0, 7);
  const start = preview ? addDays(today, -13) : month + "-01" < cfg.from ? cfg.from : month + "-01";
  const end = addDays(asOf, 1);
  const days: string[] = [];
  for (let day = start; day <= asOf; day = addDays(day, 1)) days.push(day);
  const left = preview || closed ? null : monthDays(month).filter((day) => day > today && day <= cfg.to).length;
  const shopIn = cfg.stores.map((store) => `'${store.code}'`).join(",");
  // Stock on hand: a scoped board counts only its shops, not the central warehouse or e-com.
  const stockIn = codes ? shopIn : `${shopIn},'${CENTRAL}','${ECOM}'`;
  const redIn = [...cfg.zones.entries()].filter(([, zone]) => zone === "R").map(([design]) => `'${design}'`).join(",") || "''";
  const db = await getPool();
  const request = db.request();
  request.timeout = 120000;
  const batch = await request.query(`
    SELECT CONVERT(char(10), s.BillDate, 126) d, s.Location loc,
      COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) bills,
      CAST(SUM(s.Qty) AS float) units,
      CAST(SUM(s.NetSale) AS bigint) net
    FROM SalesBI s
    WHERE s.BillDate>='${start}' AND s.BillDate<'${end}' AND s.Location IN (${shopIn}) ${GIFT}
    GROUP BY CONVERT(char(10), s.BillDate, 126), s.Location;

    SELECT CONVERT(char(10), s.BillDate, 126) d, s.Location loc, LTRIM(RTRIM(m.design)) dn,
      CAST(SUM(s.NetSale) AS bigint) net, CAST(SUM(s.Qty) AS float) units
    FROM SalesBI s
    JOIN (SELECT Barcode, MAX(NULLIF(LTRIM(RTRIM(DesignNo)),'')) design FROM MasterData GROUP BY Barcode) m ON m.Barcode=s.Barcode
    WHERE s.BillDate>='${start}' AND s.BillDate<'${end}' AND s.Location IN (${shopIn}) ${GIFT}
    GROUP BY CONVERT(char(10), s.BillDate, 126), s.Location, LTRIM(RTRIM(m.design));

    SELECT b.Location loc, LTRIM(RTRIM(m.design)) dn,
      CAST(SUM(b.OpQty+b.PurQty+b.StockIn+b.Adjustment-b.NetSales-b.StockOut-b.Hold) AS float) units
    FROM FinishGoodsStockBalance b
    JOIN (SELECT Barcode, MAX(NULLIF(LTRIM(RTRIM(DesignNo)),'')) design FROM MasterData GROUP BY Barcode) m ON m.Barcode=b.Barcode
    WHERE b.Location IN (${stockIn}) AND LTRIM(RTRIM(m.design)) IN (${redIn})
    GROUP BY b.Location, LTRIM(RTRIM(m.design))
    HAVING SUM(b.OpQty+b.PurQty+b.StockIn+b.Adjustment-b.NetSales-b.StockOut-b.Hold)>0;

    SELECT CONVERT(char(10), BookingDate, 126) d, COUNT(DISTINCT order_id) orders, CAST(SUM(ISNULL(ItemNetSale,0)) AS bigint) net
    FROM tbl_oe_orders
    WHERE BookingDate>='${start}' AND BookingDate<'${end}' ${codes ? "AND 1=0" : ""}
    GROUP BY CONVERT(char(10), BookingDate, 126);
  `);
  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const data: RetailSale = { ...assemble(cfg, today, asOf, preview, closed, month, days, left, sets), scoped: Boolean(codes) };
  return data;
}

function assemble(
  cfg: Config,
  today: string,
  asOf: string,
  preview: boolean,
  closed: boolean,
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
    if (zone === "R" && day >= cfg.launch) {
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
    if (loc === CENTRAL) redCentral += units;
    else if (loc === ECOM) redEcom += units;
    else onhand.set(loc, (onhand.get(loc) || 0) + units);
  }
  const online = new Map<string, { net: number; orders: number }>();
  for (const row of sets[3] || []) online.set(String(row.d).slice(0, 10), { net: n(row.net), orders: n(row.orders) });

  const yesterday = addDays(asOf, -1);
  const beforeToday = days.filter((day) => day < asOf);
  const fact = (code: string, day: string) => shopDay.get(`${day}|${code}`) || { net: 0, bills: 0, units: 0 };
  const sum = (code: string, list: string[]) => list.reduce((total, day) => {
    const row = fact(code, day);
    total.net += row.net;
    total.bills += row.bills;
    total.units += row.units;
    return total;
  }, { net: 0, bills: 0, units: 0 });
  const targetOf = (store: Store, list: string[]) => (preview ? null : list.reduce((total, day) => total + (shopDayTarget(cfg, store, day) || 0), 0));

  const shops: SaleShop[] = cfg.stores.map((store) => {
    const now = fact(store.code, asOf);
    const prior = fact(store.code, yesterday);
    const monthSales = sum(store.code, days);
    const toYesterday = sum(store.code, beforeToday);
    const todayTarget = preview ? null : shopDayTarget(cfg, store, asOf);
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
    const zoneTotal = zone.R + zone.B + zone.F + zone.O + zone.G;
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
      },
      zones: zoneTotal > 0 ? { red: pct(zone.R, zoneTotal) || 0, b2g1: pct(zone.B, zoneTotal) || 0, full: pct(zone.F, zoneTotal) || 0, other: pct(zone.O + zone.G, zoneTotal) || 0 } : null,
      redSold: sold,
      redLeft: leftUnits,
      sellThrough: pct(sold, sold + leftUnits),
    };
  });
  shops.filter((shop) => shop.month.pace != null).sort((a, b) => (b.month.pace || 0) - (a.month.pace || 0)).forEach((shop, index) => {
    shop.rank = index + 1;
  });

  const add = (pick: (shop: SaleShop) => number) => shops.reduce((total, shop) => total + pick(shop), 0);
  const todayNet = add((shop) => shop.today.net);
  const todayTarget = preview ? null : add((shop) => shop.today.target || 0);
  const monthNet = add((shop) => shop.month.net);
  const monthTarget = preview ? null : cfg.months[month]?.shops || null;
  const toYesterdayNet = monthNet - todayNet;
  const paceTarget = preview ? null : cfg.stores.reduce((total, store) => total + (targetOf(store, beforeToday) || 0), 0);
  const todayBills = add((shop) => shop.today.bills);
  const todayUnits = cfg.stores.reduce((total, store) => total + fact(store.code, asOf).units, 0);
  const onlineNet = days.reduce((total, day) => total + (online.get(day)?.net || 0), 0);
  const onlineOrders = days.reduce((total, day) => total + (online.get(day)?.orders || 0), 0);
  const onlineMonth = preview ? null : cfg.months[month]?.online || null;
  const onlineToDate = preview ? null : days.reduce((total, day) => {
    if (day < cfg.from || day > cfg.to || !onlineMonth) return total;
    return total + onlineMonth / monthDays(day.slice(0, 7)).length;
  }, 0);
  const series = days.map((day) => ({
    day,
    net: Math.round(cfg.stores.reduce((total, store) => total + fact(store.code, day).net, 0)),
    target: preview ? null : Math.round(cfg.stores.reduce((total, store) => total + (shopDayTarget(cfg, store, day) || 0), 0)),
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
    name: cfg.name,
    today: asOf,
    from: cfg.from,
    launch: cfg.launch,
    to: cfg.to,
    preview,
    closed,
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
      const target = preview ? null : rows.reduce((total, shop) => total + (shop.month.target || 0), 0);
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

function visitDays(area: Territory, shops: SaleShop[], preview: boolean) {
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
function scopedConfig(all: Config, codes: string[]): Config {
  const stores = all.stores.filter((store) => codes.includes(store.code));
  const months: Config["months"] = {};
  for (const month of Object.keys(all.months)) {
    months[month] = { shops: stores.reduce((total, store) => total + (store.targets[month] || 0), 0), online: 0 };
  }
  const territories = all.territories.filter((area) => area.shops.some((code) => codes.includes(code)));
  return { ...all, stores, months, territories };
}
