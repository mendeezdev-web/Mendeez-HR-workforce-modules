import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getSelfAuditCards } from "@/lib/live/self-audit-feed";
import { shopByCode } from "@/lib/shops";

/** authored state (config + saved counts) that lives in this repo, not a generated feed */
const ROOT = resolve(process.cwd(), "data");
const FRESH_MS = 60_000;

type Cfg = { start: string; cards: number; deadline: string; friday: string; unresolved: number; working: number[]; holidays: string[] };
type Card = { design: string; desc: string; colour: string; category: string; price: number };
type DayFile = Record<string, unknown>;

export type CountCard = {
  id: string;
  design: string;
  desc: string;
  colour: string;
  category: string;
  counted: number | null;
  expected: number | null;
  diff: number | null;
  status: string;
  sizes: string;
  tag: number | null;
};
export type CountDay = { date: string; status: string; planned: number; matched: number; submitted: string };

let cache: { at: number; cfg: Cfg } | null = null;

function read(file: string) {
  try {
    return JSON.parse(readFileSync(resolve(ROOT, file.replace(/^data[\\/]/, "")), "utf8").replace(/^\uFEFF/, "")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function pktToday() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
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

function config(): Cfg {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache.cfg;
  const file = read("data/app/self_audit_config.json") || {};
  const working = Array.isArray(file.working_days) ? file.working_days.map(Number).filter((day) => day >= 1 && day <= 7) : [];
  const cfg = {
    start: typeof file.start_date === "string" ? file.start_date : "2026-10-05",
    cards: Number(file.cards_per_day) || 25,
    deadline: typeof file.deadline === "string" ? file.deadline : "16:00",
    friday: typeof file.deadline_friday === "string" ? file.deadline_friday : "20:00",
    unresolved: Number(file.unresolved_after_days) || 7,
    working: working.length ? working : [1, 2, 3, 4, 5],
    holidays: Array.isArray(file.holidays) ? file.holidays.map(String) : [],
  };
  cache = { at: Date.now(), cfg };
  return cfg;
}

function workingDay(date: string, cfg: Cfg) {
  return date >= cfg.start && cfg.working.includes(weekday(date)) && !cfg.holidays.includes(date);
}

function dayStatus(day: DayFile | null, date: string, today: string) {
  if (!day) return date < today ? "missed" : "pending";
  if (day.status === "closed") return day.on_time ? "on_time" : "late";
  if (day.status === "explain") return "explain";
  if (day.status === "recount") return "recount";
  if (day.submitted_at) return date < today ? "incomplete" : "submitted";
  return date < today ? "missed" : day.started_at ? "counting" : "pending";
}

function revealed(final: string) {
  return final !== "pending_recount" && final !== "recount_off";
}

async function bookOf(code: string) {
  const file = await getSelfAuditCards(code);
  const list = Array.isArray(file?.cards) ? file.cards : [];
  const cards = new Map<string, Card>();
  for (const row of list) {
    const id = String(row.id || "");
    if (!id) continue;
    cards.set(id, {
      design: String(row.design || ""),
      desc: String(row.desc || ""),
      colour: String(row.colour || ""),
      category: String(row.category || ""),
      price: Number(row.price) || 0,
    });
  }
  return cards;
}

function cardsOf(day: DayFile, book: Map<string, Card>): CountCard[] {
  const plan = Array.isArray(day.plan) ? day.plan as Record<string, unknown>[] : [];
  const counts = (day.counts || {}) as Record<string, { n?: number }>;
  const results = (day.results || {}) as Record<string, Record<string, unknown>>;
  return plan.map((entry) => {
    const id = String(entry.id || "");
    const card = book.get(id);
    const [designId, colourId] = id.split("|");
    const result = results[id];
    const show = !!result && revealed(String(result.final || ""));
    const sizes = show && Array.isArray(result.sizes)
      ? (result.sizes as { size?: string; counted?: number; expected?: number }[])
          .filter((size) => size.counted !== size.expected)
          .map((size) => `${size.size}: counted ${size.counted}, book ${size.expected}`)
          .join(", ")
      : "";
    const diff = show ? Number(result.diff) || 0 : null;
    const price = card?.price || 0;
    return {
      id,
      design: card?.design || designId || id,
      desc: card?.desc || "",
      colour: card?.colour || colourId || "",
      category: card?.category || "",
      counted: counts[id] ? Number(counts[id].n) || 0 : null,
      expected: show ? Number(result.expected) || 0 : null,
      diff,
      status: result ? (show ? String(result.status || "") : "waiting") : counts[id] ? "counted" : "pending",
      sizes,
      tag: show && price && diff != null ? Math.round(diff * price) : null,
    };
  });
}

export async function getOutletAudit(code: string, rawDate?: string) {
  const shop = shopByCode(code);
  const today = pktToday();
  const cfg = config();
  const month = today.slice(0, 7);
  const file = read(`data/app/self_audit/${code}_${month}.json`);
  const days = (file?.days || {}) as Record<string, DayFile>;
  const saved = Object.keys(days).sort();
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(String(rawDate || "")) ? String(rawDate) : "";
  const date = asked && asked <= today && days[asked] ? asked : saved.filter((day) => day <= today).at(-1) || today;
  const day = days[date] || null;
  const book = day ? await bookOf(code) : new Map<string, Card>();
  const cards = day ? cardsOf(day, book) : [];
  const first = month + "-01" < cfg.start ? cfg.start : month + "-01";
  const monthDays: CountDay[] = [];
  for (let cursor = first; cursor <= today; cursor = addDays(cursor, 1)) {
    if (!workingDay(cursor, cfg)) continue;
    const row = days[cursor] || null;
    const results = row ? Object.values((row.results || {}) as Record<string, { status?: string }>) : [];
    const matched = results.filter((result) => ["match", "tolerance", "size_mix"].includes(String(result.status || ""))).length;
    monthDays.push({
      date: cursor,
      status: dayStatus(row, cursor, today),
      planned: row && Array.isArray(row.plan) ? row.plan.length : 0,
      matched,
      submitted: row?.submitted_at ? String(row.submitted_at).slice(11, 16) : "",
    });
  }
  const past = monthDays.filter((row) => row.date < today || row.status === "on_time" || row.status === "late");
  const onTime = past.filter((row) => row.status === "on_time").length;
  const closed = monthDays.filter((row) => row.status === "on_time" || row.status === "late");
  const counted = closed.reduce((sum, row) => sum + row.planned, 0);
  const matched = closed.reduce((sum, row) => sum + row.matched, 0);
  const roundFile = read(`data/app/self_audit/${code}.json`);
  const rounds = Array.isArray(roundFile?.rounds) ? roundFile.rounds as Record<string, unknown>[] : Object.values((roundFile?.rounds || {}) as Record<string, Record<string, unknown>>);
  const round = [...rounds].reverse().find((row) => !row.completed) || rounds.at(-1) || null;
  const order = Array.isArray(round?.order) ? round.order.map(String) : [];
  const done = order.filter((id) => (round?.counted as Record<string, unknown> | undefined)?.[id]).length;
  const areas = Array.isArray(round?.block_order) ? round.block_order.map(String) : [];
  const areasDone = areas.filter((key) => (round?.blocks_done as Record<string, unknown> | undefined)?.[key]).length;
  const hidden = cards.filter((card) => card.expected == null).length;
  return {
    code,
    name: shop?.name || code,
    today,
    date,
    workingToday: workingDay(today, cfg),
    deadline: weekday(today) === 5 ? cfg.friday : cfg.deadline,
    cardsPerDay: cfg.cards,
    unresolved: cfg.unresolved,
    error: file ? "" : "The saved counts are not on this server.",
    status: day ? dayStatus(day, date, today) : workingDay(date, cfg) ? (date < today ? "missed" : "pending") : "rest",
    cards,
    hidden,
    monthDays,
    onTime,
    late: past.filter((row) => row.status === "late").length,
    missed: past.filter((row) => row.status === "missed").length,
    explain: monthDays.filter((row) => row.status === "explain" || row.status === "recount").length,
    due: past.length,
    compliance: past.length ? Math.round((onTime / past.length) * 100) : null,
    accuracy: counted ? Math.round((matched / counted) * 100) : null,
    round: round ? { no: Number(round.no) || 0, pct: areas.length ? Math.round((areasDone / areas.length) * 100) : order.length ? Math.round((done / order.length) * 100) : 0, counted: done, of: order.length, done: !!round.completed } : null,
  };
}
