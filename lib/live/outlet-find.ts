import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getSelfAuditCards } from "@/lib/live/self-audit-feed";
import { getStockLookup } from "@/lib/live/stock-lookup-feed";

/** authored state (config + saved counts) that lives in this repo, not a generated feed */
const ROOT = resolve(process.cwd(), "data");
const MIN_Q = 3;
const MAX_HITS = 60;

type Slot = { q?: number; sz?: Record<string, number>; col?: Record<string, number>; locked?: boolean };
type Design = { d?: string; nm?: string; cat?: string; bcs?: string[]; loc?: Record<string, Slot> };
type Feed = { refreshed_at?: string; note?: string; locations?: Record<string, string>; designs?: Design[] };

function read(file: string) {
  try {
    return JSON.parse(readFileSync(resolve(ROOT, file.replace(/^data[\\/]/, "")), "utf8").replace(/^\uFEFF/, "")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function pktNow() {
  const stamp = new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace("T", " ");
  return { today: stamp.slice(0, 10), hm: stamp.slice(11, 16) };
}

async function load(): Promise<Feed | null> {
  const feed = await getStockLookup();
  return feed.designs.length ? feed : null;
}

async function hidden(code: string, today: string, hm: string) {
  const cfg = read("data/app/self_audit_config.json") || {};
  if (!cfg.lock_quantities) return false;
  const start = typeof cfg.start_date === "string" ? cfg.start_date : "2026-10-05";
  const working = Array.isArray(cfg.working_days) ? cfg.working_days.map(Number) : [1, 2, 3, 4, 5];
  const holidays = Array.isArray(cfg.holidays) ? cfg.holidays.map(String) : [];
  const day = new Date(today + "T00:00:00Z").getUTCDay();
  const weekday = day === 0 ? 7 : day;
  if (today < start || !working.includes(weekday) || holidays.includes(today)) return false;
  const from = typeof cfg.lock_from === "string" ? cfg.lock_from : "06:00";
  if (hm < from) return false;
  const cards = await getSelfAuditCards(code);
  if (!cards || !cards.cards.length) return false;
  const month = read(`data/app/self_audit/${code}_${today.slice(0, 7)}.json`);
  const audit = ((month?.days || {}) as Record<string, { status?: string }>)[today];
  return !audit || audit.status !== "closed";
}

function pairs(map: Record<string, number> | undefined) {
  return Object.entries(map || {})
    .map(([name, qty]) => ({ name, qty: Number(qty) || 0 }))
    .filter((row) => row.name)
    .sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
}

export async function getOutletFind(code: string, raw: { q?: string; hideOwn?: boolean }) {
  const q = String(raw.q || "").trim().slice(0, 80);
  const base = { q, short: q.length < MIN_Q, saved: "", note: "", error: "", locked: false, truncated: false, hits: [] as FindHit[] };
  if (base.short && q.length > 0) return base;
  if (!q) return base;
  const feed = await load();
  if (!feed) return { ...base, short: false, error: "Stock lookup is not on this server. This is not “no stock”." };
  const { today, hm } = pktNow();
  const hide = !!raw.hideOwn && (await hidden(code, today, hm));
  const names = feed.locations || {};
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits: FindHit[] = [];
  for (const design of feed.designs || []) {
    let hay = `${design.d || ""} ${design.nm || ""} ${design.cat || ""} ${(design.bcs || []).join(" ")}`;
    for (const slot of Object.values(design.loc || {})) hay += " " + Object.keys(slot.col || {}).join(" ");
    const text = hay.toLowerCase();
    if (!tokens.every((token) => text.includes(token))) continue;
    const places = Object.entries(design.loc || {}).map(([loc, slot]) => {
      const mine = loc === code;
      const conceal = hide && mine;
      return {
        code: loc,
        name: names[loc] || loc,
        mine,
        hidden: conceal,
        pieces: conceal ? 0 : Number(slot.q) || 0,
        sizes: conceal ? [] : pairs(slot.sz),
        colours: conceal ? [] : pairs(slot.col),
      };
    }).sort((a, b) => (b.hidden ? 0 : b.pieces) - (a.hidden ? 0 : a.pieces));
    const total = places.reduce((sum, place) => sum + (place.hidden ? 0 : place.pieces), 0);
    hits.push({
      design: String(design.d || ""),
      name: String(design.nm || design.d || ""),
      cat: String(design.cat || ""),
      barcodes: (design.bcs || []).slice(0, 3).map(String),
      total,
      places,
    });
    if (hits.length >= MAX_HITS) break;
  }
  return {
    ...base,
    short: false,
    saved: String(feed.refreshed_at || ""),
    note: "Stock moves during the day. Confirm with the holding location before promising a transfer.",
    locked: hide,
    truncated: hits.length >= MAX_HITS,
    hits,
  };
}

export type FindHit = {
  design: string;
  name: string;
  cat: string;
  barcodes: string[];
  total: number;
  places: { code: string; name: string; mine: boolean; hidden: boolean; pieces: number; sizes: { name: string; qty: number }[]; colours: { name: string; qty: number }[] }[];
};
