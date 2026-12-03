import { getAddonReports, type AddonFeed } from "@/lib/live/addon-reports-feed";
import { readAppConfig } from "@/lib/live/app-config";
import { readTargetsConfig } from "@/lib/live/targets-config";
import { shopByCode } from "@/lib/shops";

const FRESH_MS = 60_000;
const NEW_DAYS = 45;
const STATUS_NEW_DAYS = 28;
const SEGS = ["Fashion", "Basic", "Accessories", "Footwear & Personal Care"] as const;
const LETTER = ["XS", "S", "S/M", "M", "L", "L/XL", "XL", "XXL", "XXXL", "3XL"];
const FAMILIES = ["Clothing sizes", "Waist sizes", "Shoe sizes", "Ring / small sizes", "One size"];
const WIN_AT: Record<OutletStockWin, [number, number]> = { d28: [11, 12], d90: [13, 14], mtd: [15, 16], fy: [17, 18] };

export const OUTLET_STOCK_VIEWS = ["stock", "design", "top", "size", "options", "ageing", "segment", "newdisc", "season", "cover"] as const;
export const OUTLET_STOCK_WINS = ["d28", "d90", "mtd", "fy"] as const;
export type OutletStockView = (typeof OUTLET_STOCK_VIEWS)[number];
export type OutletStockWin = (typeof OUTLET_STOCK_WINS)[number];

export const OUTLET_STOCK_LABEL: Record<OutletStockView, string> = {
  stock: "Stock on hand",
  design: "Design performance",
  top: "Top and bottom",
  size: "Sizes",
  options: "Options",
  ageing: "Stock age",
  segment: "Segments",
  newdisc: "New vs discounted",
  season: "Seasons",
  cover: "Cover",
};

export const OUTLET_WIN_LABEL: Record<OutletStockWin, string> = {
  d28: "Last 28 days",
  d90: "Last 90 days",
  mtd: "Month to date",
  fy: "Financial year",
};

const STATUSES = ["Fast", "Normal", "Slow", "Dead", "New", "Sold out"] as const;

export type StockQuery = {
  shop: string;
  view: OutletStockView;
  win: OutletStockWin;
  cat: string;
  status: string;
  q: string;
  n: number;
  by: "cat" | "art";
};

type Design = [string, string, string, string, string, string, number, string, string, number];
type Item = [number, string, string, number, number];
type Feed = {
  generated: string;
  today: string;
  win: Record<OutletStockWin, string>;
  stock_as_of: string;
  clearance_name: string;
  clearance_designs: number;
  locs: [string, string, string][];
  designs: Design[];
  items: Item[];
  rows: (number | string)[][];
};

type SegTarget = { share: number; monthTarget: number; target: number };
type Pack = {
  at: number;
  feed: Feed | null;
  targets: Record<string, { month: string; lyMonth: string; basis: string; by: Record<string, SegTarget> } | null>;
};

export type DesignLine = {
  no: string;
  name: string;
  cat: string;
  discontinued: boolean;
  first: string;
  last: string;
  on: number;
  sold: number;
  life: number;
  u28: number;
  sales: number;
  value: number;
  ages: number[];
  status: string;
  tone: string;
  weekly: number;
  cover: number | null;
  sellThrough: number | null;
};

let cache: Pack | null = null;

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function text(value: unknown) {
  return value == null ? "" : String(value);
}

function daysBetween(from: string, to: string) {
  if (!from || !to) return null;
  return Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000);
}

async function segmentTargets(feed: Feed & { ly?: Record<string, Record<string, number>> }) {
  const month = feed.today.slice(0, 7);
  const year = Number(month.slice(0, 4));
  const monthNo = Number(month.slice(5, 7));
  const dim = new Date(Date.UTC(year, monthNo, 0)).getUTCDate();
  const elapsed = Math.min(dim, Number(feed.today.slice(8, 10))) / dim;
  const lyMonth = `${year - 1}-${month.slice(5, 7)}`;
  const targets = (await readTargetsConfig()) as { months?: Record<string, { retail?: { stores?: { code?: string; target?: number }[] } }> } | null;
  const stores = targets?.months?.[month]?.retail?.stores || [];
  const byCode = new Map<string, number>();
  for (const store of stores) {
    const code = text(store.code);
    const target = num(store.target);
    if (code && target > 0) byCode.set(code, target);
  }
  const catSeg: Record<string, string> = {};
  for (const design of feed.designs) catSeg[text(design[2]).toLowerCase()] = text(design[5]);
  /* last year's same-month category mix, straight off the live sales windows */
  const ly = new Map<string, Record<string, number>>();
  for (const [loc, cats] of Object.entries(feed.ly || {})) {
    if (!byCode.has(loc)) continue;
    const shop: Record<string, number> = {};
    for (const [cat, units] of Object.entries(cats)) {
      const seg = catSeg[cat.toLowerCase()];
      if (!SEGS.includes(seg as (typeof SEGS)[number])) continue;
      shop[seg] = (shop[seg] || 0) + num(units);
    }
    ly.set(loc, shop);
  }
  const override = await readAppConfig<{ override_share_pct?: Record<string, number> }>("segment_targets");
  const ov = override?.override_share_pct;
  const ovSum = SEGS.reduce((sum, seg) => sum + num(ov?.[seg]), 0);
  const useOverride = !!ov && SEGS.every((seg) => num(ov[seg]) >= 0) && Math.abs(ovSum - 100) < 0.5;
  const out: Pack["targets"] = {};
  for (const [code, monthTarget] of byCode) {
    const sales = ly.get(code) || {};
    const total = SEGS.reduce((sum, seg) => sum + (sales[seg] || 0), 0);
    if (!useOverride && total <= 0) {
      out[code] = null;
      continue;
    }
    const by: Record<string, SegTarget> = {};
    for (const seg of SEGS) {
      const share = useOverride ? num(ov?.[seg]) / 100 : (sales[seg] || 0) / total;
      by[seg] = { share: +(share * 100).toFixed(1), monthTarget: Math.round(monthTarget * share), target: Math.round(monthTarget * elapsed * share) };
    }
    out[code] = { month, lyMonth, basis: useOverride ? "override" : "last year", by };
  }
  return out;
}

async function load(): Promise<Pack> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  let raw: AddonFeed | null = null;
  try {
    raw = (await getAddonReports()) as unknown as AddonFeed;
  } catch {
    raw = null;
  }
  if (!raw?.rows || !raw.designs || !raw.items || !raw.locs) {
    cache = { at: Date.now(), feed: null, targets: {} };
    return cache;
  }
  for (const item of raw.items) item[4] = 0;
  cache = { at: Date.now(), feed: raw as unknown as Feed, targets: await segmentTargets(raw as unknown as Feed) };
  return cache;
}

export function readOutletStockQuery(code: string, raw: { view?: string; win?: string; cat?: string; status?: string; q?: string; n?: string; by?: string }): StockQuery {
  const view = (OUTLET_STOCK_VIEWS as readonly string[]).includes(raw.view || "") ? (raw.view as OutletStockView) : "stock";
  const win = (OUTLET_STOCK_WINS as readonly string[]).includes(raw.win || "") ? (raw.win as OutletStockWin) : "d28";
  const n = [10, 20, 50].includes(Number(raw.n)) ? Number(raw.n) : 10;
  const status = (STATUSES as readonly string[]).includes(raw.status || "") ? String(raw.status) : "";
  return { shop: code, view, win, cat: text(raw.cat), status, q: text(raw.q).trim().slice(0, 80), n, by: raw.by === "art" ? "art" : "cat" };
}

export function outletStockHref(q: StockQuery, next: Partial<StockQuery> = {}) {
  const view = next.view || q.view;
  const win = next.win || q.win;
  const cat = next.cat !== undefined ? next.cat : q.cat;
  const status = next.status !== undefined ? next.status : q.status;
  const search = next.q !== undefined ? next.q : q.q;
  const n = next.n || q.n;
  const by = next.by || q.by;
  const params = new URLSearchParams();
  params.set("shop", next.shop || q.shop);
  if (view !== "stock") params.set("view", view);
  if (win !== "d28") params.set("win", win);
  if (cat && (view === "design" || view === "top" || view === "size" || view === "ageing")) params.set("cat", cat);
  if (status && view === "design") params.set("status", status);
  if (search && (view === "design" || view === "ageing")) params.set("q", search);
  if (n !== 10 && view === "top") params.set("n", String(n));
  if (by !== "cat" && view === "size") params.set("by", by);
  return `/outlets/stock?${params.toString()}`;
}

function lineStatus(today: string, row: { on: number; first: string; last: string; u28: number }) {
  if (row.on <= 0) return { status: "Sold out", tone: "muted" };
  const arrived = daysBetween(row.first, today);
  if (row.first && arrived != null && arrived <= STATUS_NEW_DAYS) return { status: "New", tone: "up" };
  const quiet = daysBetween(row.last, today);
  if (!row.last || quiet == null || quiet > 60) return { status: "Dead", tone: "down" };
  const weekly = row.u28 / 4;
  if (weekly <= 0) return { status: "Slow", tone: "warn" };
  const cover = row.on / weekly;
  if (cover < 4) return { status: "Fast", tone: "up" };
  if (cover > 26) return { status: "Slow", tone: "warn" };
  return { status: "Normal", tone: "" };
}

function familyOf(size: string): [string, number, string] {
  const label = size.toUpperCase().trim();
  const rank = LETTER.indexOf(label);
  if (rank >= 0) return ["Clothing sizes", rank, label];
  if (/\(\d+\)/.test(label)) return ["Shoe sizes", parseFloat(label), label];
  if (/^\d+(\.\d+)?$/.test(label)) {
    const n = parseFloat(label);
    return n >= 26 ? ["Waist sizes", n, label] : ["Ring / small sizes", n, label];
  }
  return ["One size", 0, "One size"];
}

function blank() {
  return {
    stock: null as null | { on: number; value: number; ages: number[]; ageValue: number[]; older: number },
    designs: null as null | { rows: DesignLine[]; counts: Record<string, number>; categories: string[] },
    top: null as null | { top: DesignLine[]; bottom: DesignLine[]; totalSales: number; categories: string[] },
    sizes: null as null | { families: { name: string; columns: string[]; groups: { name: string; cells: { on: number; sold: number }[]; on: number; sold: number; best: string; shortOf: string; shortPts: number }[] }[]; categories: string[] },
    options: null as null | { rows: { cat: string; group: string; options: number; inStock: number; sold: number; zero: number }[] },
    ageing: null as null | { rows: DesignLine[]; totals: number[]; on: number; categories: string[] },
    segments: null as null | { rows: { segment: string; sold: number; sales: number; on: number; value: number; share: number | null; target: number | null }[]; basis: string; lyMonth: string },
    groups: null as null | { on: number; parts: { key: string; label: string; on: number; sold: number; sales: number }[] },
    seasons: null as null | { rows: { season: string; designs: number; sold: number; on: number; sales: number }[] },
    cover: null as null | { on: number; sold28: number },
  };
}

export async function getOutletStock(code: string, raw: { view?: string; win?: string; cat?: string; status?: string; q?: string; n?: string; by?: string }) {
  const shop = shopByCode(code);
  const query = readOutletStockQuery(code, raw);
  const pack = await load();
  const base = {
    code,
    name: shop?.name || code,
    query,
    saved: "",
    asOf: "",
    today: "",
    winFrom: "",
    winLabel: OUTLET_WIN_LABEL[query.win],
    clearanceName: "",
    clearanceCount: 0,
    newDays: NEW_DAYS,
    error: "",
    ...blank(),
  };
  if (!pack.feed) return { ...base, error: "The saved stock balance is not on this server." };
  const feed = pack.feed;
  const loc = feed.locs.findIndex((row) => row[0] === code);
  if (loc < 0) return { ...base, error: "This shop has no saved stock balance." };
  const [unitAt, salesAt] = WIN_AT[query.win];
  const designs = new Map<number, { on: number; ages: number[]; life: number; sold: number; sales: number; u28: number; last: string; value: number }>();
  const cards = new Map<string, { cat: string; on: number; sold: number }>();
  const sizes = new Map<string, { on: number; sold: number }>();
  const seasons = new Map<string, { designs: Set<number>; sold: number; on: number; sales: number }>();
  const cats = new Map<string, { group: string; on: number; sold: number; sales: number }>();
  const segs = new Map<string, { sold: number; sales: number; on: number; value: number }>();
  const stock = { on: 0, value: 0, ages: [0, 0, 0, 0, 0, 0], ageValue: [0, 0, 0, 0, 0, 0] };
  const parts = { new: { on: 0, sold: 0, sales: 0 }, clr: { on: 0, sold: 0, sales: 0 }, reg: { on: 0, sold: 0, sales: 0 } };
  let sold28 = 0;

  for (const row of feed.rows) {
    if (num(row[0]) !== loc) continue;
    const item = feed.items[num(row[1])];
    const design = item ? feed.designs[item[0]] : undefined;
    if (!item || !design) continue;
    const on = num(row[2]);
    const price = num(item[3]);
    const sold = num(row[unitAt]);
    const sales = num(row[salesAt]);
    const ages = [0, 1, 2, 3, 4, 5].map((i) => num(row[3 + i]));
    const first = text(design[8]);
    const fresh = first && (daysBetween(first, feed.today) ?? 999) <= NEW_DAYS;
    const key = design[9] ? "clr" : fresh ? "new" : "reg";
    stock.on += on;
    stock.value += on * price;
    sold28 += num(row[11]);
    for (let i = 0; i < 6; i++) {
      stock.ages[i] += ages[i];
      stock.ageValue[i] += ages[i] * price;
    }
    parts[key].on += on;
    parts[key].sold += sold;
    parts[key].sales += sales;
    const held = designs.get(item[0]) || { on: 0, ages: [0, 0, 0, 0, 0, 0], life: 0, sold: 0, sales: 0, u28: 0, last: "", value: 0 };
    held.on += on;
    held.life += num(row[9]);
    held.sold += sold;
    held.sales += sales;
    held.u28 += num(row[11]);
    held.value += on * price;
    const last = text(row[19]);
    if (last > held.last) held.last = last;
    for (let i = 0; i < 6; i++) held.ages[i] += ages[i];
    designs.set(item[0], held);
    const colour = text(item[1]);
    const card = cards.get(`${item[0]}|${colour}`) || { cat: text(design[2]), on: 0, sold: 0 };
    card.on += on;
    card.sold += sold;
    cards.set(`${item[0]}|${colour}`, card);
    const sizeKey = `${text(design[2])}\t${text(design[4]) || text(design[1])}\t${text(item[2]) || "PCS"}`;
    const size = sizes.get(sizeKey) || { on: 0, sold: 0 };
    size.on += on;
    size.sold += sold;
    sizes.set(sizeKey, size);
    const season = seasons.get(text(design[7])) || { designs: new Set<number>(), sold: 0, on: 0, sales: 0 };
    season.designs.add(item[0]);
    season.sold += num(row[9]);
    season.on += on;
    season.sales += num(row[10]);
    seasons.set(text(design[7]), season);
    const cat = cats.get(text(design[2])) || { group: text(design[3]), on: 0, sold: 0, sales: 0 };
    cat.on += on;
    cat.sold += sold;
    cat.sales += sales;
    cats.set(text(design[2]), cat);
    const seg = segs.get(text(design[5]) || "Other") || { sold: 0, sales: 0, on: 0, value: 0 };
    seg.sold += sold;
    seg.sales += sales;
    seg.on += on;
    seg.value += on * price;
    segs.set(text(design[5]) || "Other", seg);
  }

  const lines: DesignLine[] = [];
  for (const [index, held] of designs) {
    if (held.on <= 0 && held.sold === 0 && held.u28 === 0) continue;
    const design = feed.designs[index];
    const mark = lineStatus(feed.today, { on: held.on, first: text(design[8]), last: held.last, u28: held.u28 });
    const weekly = held.u28 / 4;
    const base = held.life + held.on;
    lines.push({
      no: text(design[0]),
      name: text(design[1]),
      cat: text(design[2]),
      discontinued: design[6] === 1,
      first: text(design[8]),
      last: held.last,
      on: held.on,
      sold: held.sold,
      life: held.life,
      u28: held.u28,
      sales: held.sales,
      value: held.value,
      ages: held.ages,
      status: mark.status,
      tone: mark.tone,
      weekly,
      cover: weekly > 0 ? held.on / weekly : null,
      sellThrough: base > 0 ? (Math.max(0, held.life) / base) * 100 : null,
    });
  }

  const needle = query.q.toLowerCase();
  const matches = (row: DesignLine) => {
    if (query.cat && row.cat !== query.cat) return false;
    if (needle && `${row.no} ${row.name}`.toLowerCase().indexOf(needle) < 0) return false;
    return true;
  };
  const pool = lines.filter((row) => !query.cat || row.cat === query.cat);
  const found = lines.filter(matches);
  const categories = [...new Set(lines.map((row) => row.cat))].filter(Boolean).sort();
  const view = query.view;
  const out = blank();

  if (view === "stock") {
    out.stock = { ...stock, older: stock.ages[2] + stock.ages[3] + stock.ages[4] };
  }
  if (view === "design") {
    const rows = (query.status ? found.filter((row) => row.status === query.status) : found).sort((a, b) => b.sold - a.sold || b.on - a.on);
    const counts: Record<string, number> = {};
    for (const row of found) counts[row.status] = (counts[row.status] || 0) + 1;
    out.designs = { rows, counts, categories };
  }
  if (view === "top") {
    const totalSales = lines.reduce((sum, row) => sum + row.sales, 0);
    const top = [...pool].filter((row) => row.sales > 0).sort((a, b) => b.sales - a.sales).slice(0, query.n);
    const aged = pool.filter((row) => row.on > 0 && !((daysBetween(row.first, feed.today) ?? 999) <= STATUS_NEW_DAYS));
    aged.sort((a, b) => a.u28 - b.u28 || b.value - a.value);
    const quiet = aged.filter((row) => row.u28 <= 0).sort((a, b) => b.value - a.value);
    out.top = { top, bottom: (quiet.length >= query.n ? quiet : aged).slice(0, query.n), totalSales, categories };
  }
  if (view === "size") {
    const fam = new Map<string, { columns: Map<string, number>; groups: Map<string, Map<string, { on: number; sold: number }>> }>();
    const sizeCats = new Set<string>();
    for (const [key, cell] of sizes) {
      if (cell.on <= 0 && cell.sold <= 0) continue;
      const [cat, article, size] = key.split("\t");
      sizeCats.add(cat);
      if (query.cat && cat !== query.cat) continue;
      const [family, rank, label] = familyOf(size);
      const bucket = fam.get(family) || { columns: new Map<string, number>(), groups: new Map<string, Map<string, { on: number; sold: number }>>() };
      bucket.columns.set(label, rank);
      const groupName = query.by === "art" ? article : cat;
      const group = bucket.groups.get(groupName) || new Map<string, { on: number; sold: number }>();
      const held = group.get(label) || { on: 0, sold: 0 };
      held.on += cell.on;
      held.sold += cell.sold;
      group.set(label, held);
      bucket.groups.set(groupName, group);
      fam.set(family, bucket);
    }
    out.sizes = {
      categories: [...sizeCats].sort(),
      families: FAMILIES.filter((name) => fam.has(name)).map((name) => {
        const bucket = fam.get(name)!;
        const columns = [...bucket.columns.entries()].sort((a, b) => a[1] - b[1]).map(([label]) => label);
        const groups = [...bucket.groups.entries()]
          .map(([group, cells]) => {
            let on = 0;
            let sold = 0;
            let best = "";
            let bestSold = 0;
            let shortOf = "";
            let shortPts = 0;
            const ordered = columns.map((column) => cells.get(column) || { on: 0, sold: 0 });
            for (const cell of ordered) {
              on += cell.on;
              sold += cell.sold;
            }
            ordered.forEach((cell, index) => {
              if (cell.sold > bestSold) {
                bestSold = cell.sold;
                best = columns[index];
              }
              if (sold > 0 && on > 0) {
                const gap = cell.sold / sold - cell.on / on;
                if (gap > 0.05 && gap > shortPts) {
                  shortPts = gap;
                  shortOf = columns[index];
                }
              }
            });
            return { name: group, cells: ordered, on, sold, best, shortOf, shortPts };
          })
          .sort((a, b) => b.sold - a.sold);
        return { name, columns, groups };
      }),
    };
  }
  if (view === "options") {
    const tally = new Map<string, { options: number; inStock: number; sold: number }>();
    for (const card of cards.values()) {
      if (card.on <= 0 && card.sold <= 0) continue;
      const row = tally.get(card.cat) || { options: 0, inStock: 0, sold: 0 };
      row.options += 1;
      if (card.on > 0) row.inStock += 1;
      if (card.sold > 0) row.sold += 1;
      tally.set(card.cat, row);
    }
    out.options = {
      rows: [...cats.entries()]
        .map(([cat, row]) => {
          const count = tally.get(cat) || { options: 0, inStock: 0, sold: 0 };
          return { cat, group: row.group, options: count.options, inStock: count.inStock, sold: count.sold, zero: count.options - count.sold };
        })
        .filter((row) => row.options > 0)
        .sort((a, b) => b.options - a.options),
    };
  }
  if (view === "ageing") {
    const rows = found.filter((row) => row.on > 0).sort((a, b) => b.ages[2] + b.ages[3] + b.ages[4] - (a.ages[2] + a.ages[3] + a.ages[4]) || b.on - a.on);
    const totals = [0, 0, 0, 0, 0, 0];
    let on = 0;
    for (const row of rows) {
      on += row.on;
      row.ages.forEach((qty, index) => {
        totals[index] += qty;
      });
    }
    out.ageing = { rows, totals, on, categories };
  }
  if (view === "segment") {
    const plan = pack.targets[code] || null;
    const order = [...SEGS, "Other"];
    const rows = order
      .filter((segment) => segs.has(segment) || plan?.by[segment])
      .map((segment) => {
        const row = segs.get(segment) || { sold: 0, sales: 0, on: 0, value: 0 };
        const goal = plan?.by[segment];
        return { segment, ...row, share: goal ? goal.share : null, target: goal ? goal.target : null };
      });
    out.segments = { rows, basis: plan?.basis || "", lyMonth: plan?.lyMonth || "" };
  }
  if (view === "newdisc") {
    out.groups = {
      on: stock.on,
      parts: [
        { key: "new", label: "New arrivals", ...parts.new },
        { key: "clr", label: "Discounted", ...parts.clr },
        { key: "reg", label: "Regular", ...parts.reg },
      ],
    };
  }
  if (view === "season") {
    const rank = (season: string) => {
      const match = /^(SS|AW)(\d\d)$/.exec(season);
      if (match) return Number(match[2]) * 2 + (match[1] === "AW" ? 1 : 0);
      return season === "All-year lines" ? -1 : -2;
    };
    out.seasons = {
      rows: [...seasons.entries()]
        .map(([season, row]) => ({ season, designs: row.designs.size, sold: row.sold, on: row.on, sales: row.sales }))
        .sort((a, b) => rank(b.season) - rank(a.season)),
    };
  }
  if (view === "cover") out.cover = { on: stock.on, sold28 };

  return {
    ...base,
    saved: feed.generated,
    asOf: feed.stock_as_of,
    today: feed.today,
    winFrom: feed.win[query.win],
    clearanceName: feed.clearance_name || "",
    clearanceCount: num(feed.clearance_designs),
    ...out,
  };
}
