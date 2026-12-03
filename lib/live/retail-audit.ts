import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getSelfAuditCards } from "@/lib/live/self-audit-feed";
import { SHOPS } from "@/lib/shops";

/** authored state (config + saved counts + variances) that lives in this repo, not a generated feed */
const ROOT = resolve(process.cwd(), "data");

type Cfg = {
  start: string;
  cards: number;
  deadline: string;
  friday: string;
  unresolved: number;
  working: number[];
  holidays: string[];
  tolerance: { min: number; pieces: number };
};
type Size = { bc: string; adj: number };
type Card = { id: string; design: string; price: number; sizes: Size[] };
type Feed = { generated: string; cards: number; units: number };
type RoundView = { no: number; pct: number; counted: number; of: number; areas: number | null; areasDone: number | null };
export type AuditShop = {
  code: string;
  name: string;
  feed: Feed | null;
  today: string;
  onTime: number;
  late: number;
  missed: number;
  incomplete: number;
  due: number;
  compliance: number | null;
  accuracy: number | null;
  cardsCounted: number;
  minutes: number | null;
  round: RoundView | null;
  open: number;
  unresolved: number;
  short: number;
  over: number;
  net: number;
  tag: number | null;
};
export type AuditDay = { date: string; status: string; submitted: string; planned: number; matched: number; variances: number; name: string };
export type AuditVariance = {
  id: string;
  design: string;
  desc: string;
  colour: string;
  category: string;
  image: string;
  kind: string;
  date: string;
  opened: string;
  name: string;
  expected: number;
  counted: number;
  diff: number;
  recountDate: string;
  recountDiff: number | null;
  sizes: string;
  reason: string;
  note: string;
  status: string;
  unresolved: boolean;
  age: number;
  closedHow: string;
  tag: number | null;
  repeat: boolean;
  sold: number;
  photo: "none" | "seen" | "missing" | "unchecked";
};
export type AuditCategory = { category: string; count: number; net: number; tag: number | null };
export type AuditRepeat = { desc: string; colour: string; times: number; found: number; dates: string[] };
export type AuditMix = { date: string; card: string; sizes: string };
export type AuditDetail = {
  code: string;
  name: string;
  feed: Feed | null;
  days: AuditDay[];
  onTime: number;
  late: number;
  missed: number;
  incomplete: number;
  due: number;
  compliance: number | null;
  accuracy: number | null;
  cardsCounted: number;
  minutes: number | null;
  round: RoundView | null;
  short: number;
  over: number;
  net: number;
  tag: number | null;
  unpriced: number;
  spots: string[];
  variances: AuditVariance[];
  categories: AuditCategory[];
  repeats: AuditRepeat[];
  mixes: AuditMix[];
};
export type RetailAudit = {
  today: string;
  month: string;
  workingToday: boolean;
  config: { start: string; cards: number; deadline: string; friday: string; unresolved: number };
  shops: AuditShop[];
};

function pktToday() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function read(file: string) {
  try {
    return JSON.parse(readFileSync(resolve(ROOT, file.replace(/^data[\\/]/, "")), "utf8").replace(/^\uFEFF/, "")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function weekday(date: string) {
  const day = new Date(date + "T00:00:00Z").getUTCDay();
  return day === 0 ? 7 : day;
}

function addDays(iso: string, days: number) {
  const date = new Date(iso + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function dayDiff(from: string, to: string) {
  return Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000);
}

function monthEnd(month: string) {
  return new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).toISOString().slice(0, 10);
}

function config(): Cfg {
  const file = read("data/app/self_audit_config.json") || {};
  const tolerance = (file.tolerance || {}) as { min_system?: number; pieces?: number };
  const working = Array.isArray(file.working_days) ? file.working_days.map(Number).filter((day) => day >= 1 && day <= 7) : [];
  return {
    start: typeof file.start_date === "string" ? file.start_date : "2026-10-05",
    cards: Number(file.cards_per_day) || 25,
    deadline: typeof file.deadline === "string" ? file.deadline : "16:00",
    friday: typeof file.deadline_friday === "string" ? file.deadline_friday : "20:00",
    unresolved: Number(file.unresolved_after_days) || 7,
    working: working.length ? working : [1, 2, 3, 4, 5],
    holidays: Array.isArray(file.holidays) ? file.holidays.map(String) : [],
    tolerance: { min: Number(tolerance.min_system) || 20, pieces: Number(tolerance.pieces) || 1 },
  };
}

function workingDay(date: string, cfg: Cfg) {
  return date >= cfg.start && cfg.working.includes(weekday(date)) && !cfg.holidays.includes(date);
}

function workingDays(from: string, to: string, cfg: Cfg) {
  const out: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) if (workingDay(day, cfg)) out.push(day);
  return out;
}

function dayStatus(day: Record<string, unknown> | null, date: string, today: string) {
  if (!day) return date < today ? "missed" : "pending";
  if (day.status === "closed") return day.on_time ? "on_time" : "late";
  if (day.submitted_at) return date < today ? "incomplete" : day.on_time === false ? "late" : "submitted";
  return date < today ? "missed" : day.started_at ? "counting" : "pending";
}

async function cardsOf(code: string) {
  const feed = await getSelfAuditCards(code);
  const list = feed && Array.isArray(feed.cards) ? feed.cards as unknown as Record<string, unknown>[] : null;
  if (!feed || !list) return null;
  const cards = new Map<string, Card>();
  const byDesign = new Map<string, number>();
  for (const row of list) {
    const id = String(row.id || "");
    const design = String(row.design || "");
    const price = Number(row.price) || 0;
    const sizes = (Array.isArray(row.sizes) ? row.sizes : []).map((size) => {
      const item = size as Record<string, unknown>;
      return { bc: String(item.bc || ""), adj: Number(item.adj) || 0 };
    });
    if (id) cards.set(id, { id, design, price, sizes });
    if (design && price > 0 && !byDesign.has(design)) byDesign.set(design, price);
  }
  const totals = { units: feed.totals.units };
  return {
    cards,
    byDesign,
    feed: { generated: String(feed.generated || "").slice(0, 16), cards: list.length, units: Number(totals.units) || 0 } satisfies Feed,
  };
}

type Book = Awaited<ReturnType<typeof cardsOf>>;

function priceOf(row: Record<string, unknown>, book: Book) {
  const stored = Number(row.price_each) || 0;
  if (stored > 0) return stored;
  const card = book?.cards.get(String(row.card || ""));
  if (card && card.price > 0) return card.price;
  return book?.byDesign.get(String(row.design || "")) || 0;
}

function settle(rows: Record<string, unknown>[], book: Book, today: string) {
  if (!book) return rows;
  return rows.map((row) => {
    if (row.status !== "open" || !row.adj_base || typeof row.adj_base !== "object") return row;
    const card = book.cards.get(String(row.card || ""));
    if (!card) return row;
    const base = row.adj_base as Record<string, unknown>;
    const moves: string[] = [];
    for (const size of card.sizes) {
      if (base[size.bc] === undefined) continue;
      const delta = size.adj - (Number(base[size.bc]) || 0);
      if (delta) moves.push((delta > 0 ? "+" : "") + delta);
    }
    if (!moves.length) return row;
    return { ...row, status: "adjusted", closed_at: today, closed_how: "A stock adjustment has landed" };
  });
}

function roundOf(file: Record<string, unknown> | null, ids: Set<string>): RoundView | null {
  const rounds = Array.isArray(file?.rounds) ? file.rounds as Record<string, unknown>[] : [];
  const round = [...rounds].reverse().find((row) => !row.completed);
  if (!round) return null;
  const order = Array.isArray(round.order) ? round.order.map(String) : [];
  const counted = (round.counted || {}) as Record<string, unknown>;
  const present = order.filter((id) => ids.has(id));
  const done = present.filter((id) => counted[id]).length;
  if (round.blocks) {
    const areas = Array.isArray(round.block_order) ? round.block_order.map(String) : [];
    const finished = (round.blocks_done || {}) as Record<string, unknown>;
    const areasDone = areas.filter((key) => finished[key]).length;
    return { no: Number(round.no) || 0, pct: areas.length ? Math.round((areasDone / areas.length) * 100) : 0, counted: done, of: present.length, areas: areas.length, areasDone };
  }
  return { no: Number(round.no) || 0, pct: present.length ? Math.round((done / present.length) * 100) : 0, counted: done, of: present.length, areas: null, areasDone: null };
}

function compliance(file: Record<string, unknown> | null, month: string, cfg: Cfg, today: string) {
  const last = today.slice(0, 7) === month ? today : monthEnd(month);
  const first = month + "-01" < cfg.start ? cfg.start : month + "-01";
  const days = (file?.days || {}) as Record<string, Record<string, unknown>>;
  const rows = workingDays(first, last, cfg).map((date) => {
    const day = days[date] || null;
    const status = dayStatus(day, date, today);
    const results = day ? Object.values((day.results || {}) as Record<string, { status?: string; var_id?: string }>) : [];
    const matched = (statusName: string) => statusName === "match" || statusName === "tolerance" || statusName === "size_mix";
    return {
      date,
      status,
      submitted: day && day.submitted_at ? String(day.submitted_at).slice(11, 16) : "",
      planned: day && Array.isArray(day.plan) ? day.plan.length : 0,
      matched: results.filter((result) => matched(String(result.status || ""))).length,
      variances: results.filter((result) => result.var_id).length,
      name: day && day.by_name ? String(day.by_name) : "",
      minutes: day && day.time_min != null ? Number(day.time_min) : null,
    };
  });
  const past = rows.filter((row) => row.date < today || row.status === "on_time" || row.status === "late");
  const count = (status: string) => past.filter((row) => row.status === status).length;
  const closed = rows.filter((row) => row.status === "on_time" || row.status === "late");
  const cardsCounted = closed.reduce((sum, row) => sum + row.planned, 0);
  const firstOk = closed.reduce((sum, row) => sum + row.matched, 0);
  const times = closed.map((row) => row.minutes).filter((value): value is number => value != null).sort((a, b) => a - b);
  return {
    days: rows.map(({ minutes: _minutes, ...row }) => row),
    onTime: count("on_time"),
    late: count("late"),
    missed: count("missed"),
    incomplete: count("incomplete"),
    due: past.length,
    compliance: past.length ? Math.round((count("on_time") / past.length) * 100) : null,
    accuracy: cardsCounted ? Math.round((firstOk / cardsCounted) * 100) : null,
    cardsCounted,
    minutes: times.length ? times[Math.floor(times.length / 2)] : null,
  };
}

function diffNow(row: Record<string, unknown>) {
  const recount = row.recount as { diff?: number } | null;
  return recount ? Number(recount.diff) || 0 : Number(row.diff) || 0;
}

function shrinkage(rows: Record<string, unknown>[], book: Book) {
  const counted = rows.filter((row) => row.status === "open" || row.status === "adjusted");
  let short = 0;
  let over = 0;
  let tag = 0;
  let priced = 0;
  const cats = new Map<string, AuditCategory>();
  for (const row of counted) {
    const diff = diffNow(row);
    if (diff < 0) short += -diff;
    else over += diff;
    const price = priceOf(row, book);
    const category = String(row.category || "?");
    const current = cats.get(category) || { category, count: 0, net: 0, tag: 0 };
    current.count += 1;
    current.net += diff;
    if (price) {
      tag += diff * price;
      priced += 1;
      current.tag = (current.tag || 0) + diff * price;
    }
    cats.set(category, current);
  }
  return {
    short,
    over,
    net: over - short,
    tag: priced ? Math.round(tag) : null,
    unpriced: counted.length - priced,
    categories: [...cats.values()].map((row) => ({ ...row, tag: row.tag ? Math.round(row.tag) : null })).sort((a, b) => a.net - b.net),
  };
}

function photoOf(row: Record<string, unknown>): AuditVariance["photo"] {
  if (!row.photo) return "none";
  const check = row.photo_check as { ok?: boolean | null } | null;
  if (check && check.ok === true) return "seen";
  if (check && check.ok === false) return "missing";
  return "unchecked";
}

function imageOf(value: unknown) {
  const url = String(value || "");
  return url.startsWith("https://cdn.shopify.com/") ? url : "";
}

function sizesOf(row: Record<string, unknown>) {
  const sizes = Array.isArray(row.sizes) ? row.sizes as { size?: string; counted?: number; expected?: number }[] : [];
  return sizes.filter((size) => size.counted !== size.expected).map((size) => `${size.size} ${size.counted}/${size.expected}`).join(", ");
}

function varianceOf(row: Record<string, unknown>, book: Book, today: string, unresolved: number): AuditVariance {
  const recount = (row.recount || null) as { date?: string; diff?: number } | null;
  const price = priceOf(row, book);
  const opened = String(row.opened_at || row.date || "").slice(0, 10);
  const age = Math.max(0, dayDiff(opened || today, today));
  return {
    id: String(row.id || ""),
    design: String(row.design || ""),
    desc: String(row.desc || ""),
    colour: String(row.colour || ""),
    category: String(row.category || ""),
    image: imageOf(row.img),
    kind: String(row.kind || ""),
    date: String(row.date || ""),
    opened: String(row.opened_at || "").slice(11, 16),
    name: String(row.by_name || ""),
    expected: Number(row.expected) || 0,
    counted: Number(row.counted) || 0,
    diff: Number(row.diff) || 0,
    recountDate: recount?.date || "",
    recountDiff: recount ? Number(recount.diff) || 0 : null,
    sizes: sizesOf(row),
    reason: String(row.reason_label || row.reason || ""),
    note: String(row.note || "").slice(0, 180),
    status: String(row.status || "open"),
    unresolved: row.status === "open" && age >= unresolved,
    age,
    closedHow: String(row.closed_how || "").slice(0, 180),
    tag: price ? Math.round(diffNow(row) * price) : null,
    repeat: !!row.repeat_found,
    sold: Number(row.sold_today) || 0,
    photo: photoOf(row),
  };
}

type Bundle = RetailAudit & { details: Map<string, AuditDetail> };

async function load(month: string): Promise<Bundle> {
  const today = pktToday();
  const cfg = config();
  const details = new Map<string, AuditDetail>();
  // one live GTech batch builds every shop's card book; the per-shop call is a map lookup
  const books = new Map<string, Book>();
  for (const shop of SHOPS) books.set(shop.code, await cardsOf(shop.code));
  const shops: AuditShop[] = SHOPS.map((shop) => {
    const book = books.get(shop.code) || null;
    const roundFile = read(`data/app/self_audit/${shop.code}.json`);
    const monthFile = read(`data/app/self_audit/${shop.code}_${month}.json`);
    const todayFile = month === today.slice(0, 7) ? monthFile : read(`data/app/self_audit/${shop.code}_${today.slice(0, 7)}.json`);
    const raw = Array.isArray(roundFile?.variances) ? roundFile.variances as Record<string, unknown>[] : [];
    const rows = settle(raw, book, today).filter((row) => String(row.date || "").slice(0, 7) === month || row.status === "open");
    const score = compliance(monthFile, month, cfg, today);
    const loss = shrinkage(rows, book);
    const round = roundOf(roundFile, new Set(book ? [...book.cards.keys()] : []));
    const todayStatus = dayStatus(((todayFile?.days || {}) as Record<string, Record<string, unknown>>)[today] || null, today, today);
    const repeats = new Map<string, AuditRepeat>();
    for (const row of rows) {
      const key = String(row.design || "") + "|" + String(row.colour || "");
      const current = repeats.get(key) || { desc: String(row.desc || row.design || ""), colour: String(row.colour || ""), times: 0, found: 0, dates: [] };
      current.times += 1;
      if (row.status === "found") current.found += 1;
      current.dates.push(String(row.date || ""));
      repeats.set(key, current);
    }
    const days = ((monthFile?.days || {}) as Record<string, { results?: Record<string, { status?: string; sizes?: { size?: string; counted?: number; expected?: number }[] }> }>);
    const mixes: AuditMix[] = [];
    for (const [date, day] of Object.entries(days)) {
      for (const [card, result] of Object.entries(day.results || {})) {
        if (result.status !== "size_mix") continue;
        const sizes = (result.sizes || []).filter((size) => size.counted !== size.expected).map((size) => `${size.size} ${size.counted}/${size.expected}`).join(", ");
        mixes.push({ date, card: card.replace("|", " · "), sizes });
      }
    }
    const variances = rows
      .map((row) => varianceOf(row, book, today, cfg.unresolved))
      .sort((a, b) => Number(a.status !== "open") - Number(b.status !== "open") || b.date.localeCompare(a.date));
    const spots = [...new Set(rows.filter((row) => row.repeat_found || (row.status === "open" && dayDiff(String(row.opened_at || row.date || "").slice(0, 10), today) >= cfg.unresolved)).map((row) => String(row.card || "").replace("|", " · ")))].filter(Boolean).slice(0, 6);
    details.set(shop.code, {
      code: shop.code,
      name: shop.name,
      feed: book?.feed || null,
      days: score.days,
      onTime: score.onTime,
      late: score.late,
      missed: score.missed,
      incomplete: score.incomplete,
      due: score.due,
      compliance: score.compliance,
      accuracy: score.accuracy,
      cardsCounted: score.cardsCounted,
      minutes: score.minutes,
      round,
      short: loss.short,
      over: loss.over,
      net: loss.net,
      tag: loss.tag,
      unpriced: loss.unpriced,
      spots,
      variances,
      categories: loss.categories,
      repeats: [...repeats.values()].filter((row) => row.times > 1).sort((a, b) => b.times - a.times).slice(0, 20),
      mixes,
    });
    return {
      code: shop.code,
      name: shop.name,
      feed: book?.feed || null,
      today: todayStatus,
      onTime: score.onTime,
      late: score.late,
      missed: score.missed,
      incomplete: score.incomplete,
      due: score.due,
      compliance: score.compliance,
      accuracy: score.accuracy,
      cardsCounted: score.cardsCounted,
      minutes: score.minutes,
      round,
      open: rows.filter((row) => row.status === "open").length,
      unresolved: rows.filter((row) => row.status === "open" && dayDiff(String(row.opened_at || row.date || "").slice(0, 10), today) >= cfg.unresolved).length,
      short: loss.short,
      over: loss.over,
      net: loss.net,
      tag: loss.tag,
    };
  });
  return {
    today,
    month,
    workingToday: workingDay(today, cfg),
    config: { start: cfg.start, cards: cfg.cards, deadline: cfg.deadline, friday: cfg.friday, unresolved: cfg.unresolved },
    shops,
    details,
  };
}

let held: { key: string; at: number; data: Bundle } | null = null;

async function bundle(month: string) {
  const today = pktToday();
  const cfg = config();
  const current = today.slice(0, 7);
  const asked = /^\d{4}-\d{2}$/.test(month) && month <= current && month >= cfg.start.slice(0, 7) ? month : current;
  if (held && held.key === asked && Date.now() - held.at < 60_000) return held.data;
  const data = await load(asked);
  held = { key: asked, at: Date.now(), data };
  return data;
}

export function auditMonths(today = pktToday()) {
  const cfg = config();
  const out: string[] = [];
  let month = today.slice(0, 7);
  const floor = cfg.start.slice(0, 7);
  for (let i = 0; i < 6 && month >= floor; i += 1) {
    out.push(month);
    const date = new Date(month + "-01T00:00:00Z");
    date.setUTCMonth(date.getUTCMonth() - 1);
    month = date.toISOString().slice(0, 7);
  }
  return out;
}

export function monthLabel(month: string) {
  const date = new Date(month + "-01T00:00:00Z");
  return date.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

export async function getRetailAudit(month = ""): Promise<RetailAudit> {
  const data = await bundle(month);
  return { today: data.today, month: data.month, workingToday: data.workingToday, config: data.config, shops: data.shops };
}

export async function getRetailAuditShop(month: string, code: string) {
  if (!SHOPS.some((shop) => shop.code === code)) return null;
  return (await bundle(month)).details.get(code) || null;
}
