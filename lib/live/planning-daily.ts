import { getDailySalesFeed } from "@/lib/live/planning-reports-feed";

const FRESH_MS = 60_000;
const WINDOWS = ["7", "15", "30", "60"] as const;

export const DAILY_WINDOWS = WINDOWS;
export const DAILY_WINDOW_LABEL: Record<(typeof WINDOWS)[number], string> = {
  "7": "Last 7 days",
  "15": "Last 15 days",
  "30": "Last 30 days",
  "60": "All 60 days",
};
const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

type Row = { date: string; weekday: string; units: number; lastWeek: number | null; change: number | null };
type Pack = { at: number; refreshed: string; rows: Row[] };
export type DailyPack = {
  error: "";
  refreshed: string;
  win: string;
  rows: Row[];
  days: number;
  count: number;
  units: number;
  average: number;
  latest: Row;
  best: Row;
  quiet: Row;
  change: number | null;
  first: string;
};
export type DailyFail = { error: string };
let cache: Pack | null = null;

function text(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!raw || raw.includes("@")) return "";
  return raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function only(value: unknown) {
  const raw = String(value ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : "";
}

function shift(date: string, days: number) {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

function weekdayOf(date: string) {
  const at = new Date(`${date}T00:00:00Z`);
  return WEEKDAY[at.getUTCDay()] || "";
}

function pct(now: number, then: number | null) {
  if (then === null || then <= 0) return null;
  return Math.round(1000 * (now - then) / then) / 10;
}

async function load(): Promise<Pack> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  const feed = await getDailySalesFeed();
  const kept = feed.rows
    .map((row) => ({ date: only(row.date), units: num(row.units) }))
    .filter((row) => row.date);
  const byDate = new Map(kept.map((row) => [row.date, row.units]));
  const rows: Row[] = kept
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((row) => {
      const lastWeek = byDate.has(shift(row.date, -7)) ? byDate.get(shift(row.date, -7)) as number : null;
      return { date: row.date, weekday: weekdayOf(row.date), units: row.units, lastWeek, change: pct(row.units, lastWeek) };
    });
  cache = { at: Date.now(), refreshed: text(feed.generated, 20), rows };
  return cache;
}

export function dailyHref(next: { win?: string }) {
  const params = new URLSearchParams();
  params.set("view", "daily");
  if (next.win) params.set("win", next.win);
  return `/planning?${params.toString()}`;
}

export async function getDailySales(raw: { win?: string }): Promise<DailyPack | DailyFail> {
  let pack: Pack;
  try {
    pack = await load();
  } catch {
    return { error: "The daily sales list could not be read." };
  }
  if (!pack.rows.length) return { error: "The daily sales list has no days in it yet." };
  const win = (WINDOWS as readonly string[]).includes(raw.win || "") ? String(raw.win) : "30";
  const rows = pack.rows.slice(0, Number(win));
  const units = rows.reduce((sum, row) => sum + row.units, 0);
  const best = rows.reduce((top, row) => (row.units > top.units ? row : top), rows[0]);
  const quiet = rows.reduce((low, row) => (row.units < low.units ? row : low), rows[0]);
  const latest = rows[0];
  const scored = pack.rows.filter((row) => row.change !== null);
  return {
    error: "",
    refreshed: pack.refreshed,
    win,
    rows,
    days: rows.length,
    count: pack.rows.length,
    units,
    average: Math.round(units / rows.length),
    latest,
    best,
    quiet,
    change: scored.length ? pct(scored[0].units, scored[0].lastWeek) : null,
    first: pack.rows[pack.rows.length - 1].date,
  };
}
