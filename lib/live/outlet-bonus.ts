import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readAppConfig } from "@/lib/live/app-config";
import { getSelfAuditCards } from "@/lib/live/self-audit-feed";

/** authored state (config + saved counts) that lives in this repo, not a generated feed */
const ROOT = resolve(process.cwd(), "data");
const FRESH_MS = 60_000;
const VIEWS = ["all", "wh", "mine"] as const;

export type BonusView = (typeof VIEWS)[number];
export const BONUS_VIEWS = VIEWS;
export const BONUS_LABEL: Record<BonusView, string> = {
  all: "All",
  wh: "At the warehouse",
  mine: "In my shop",
};

type Slot = { q?: number; sz?: Record<string, number>; locked?: boolean };
type Design = { d?: string; nm?: string; cat?: string; loc?: Record<string, Slot>; img?: string | null };
type Feed = {
  generated?: string;
  stock_as_of?: string;
  ended?: boolean;
  paying?: boolean;
  effective_from?: string | null;
  effective_to?: string | null;
  listed_designs?: number;
  designs_with_stock?: number;
  locations?: Record<string, { name?: string; type?: string }>;
  designs?: Design[];
};

export type BonusRow = {
  design: string;
  name: string;
  cat: string;
  img: string;
  mine: number;
  mineHidden: boolean;
  warehouse: number;
  ecom: number;
  other: number;
  total: number;
  warehouseSizes: { name: string; qty: number }[];
};

type Pack = { at: number; feed: Feed };
let cache: Pack | null = null;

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
  if (cache && Date.now() - cache.at < FRESH_MS) return cache.feed;
  const file = await readAppConfig<Feed>("bounty_stock");
  if (!file || !Array.isArray(file.designs)) return null;
  cache = { at: Date.now(), feed: file };
  return file;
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

function sizes(map: Record<string, number> | undefined) {
  return Object.entries(map || {})
    .map(([name, qty]) => ({ name, qty: Number(qty) || 0 }))
    .filter((row) => row.name && row.qty > 0)
    .sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
}

export function bonusHref(code: string, next: { view?: string; q?: string }) {
  const params = new URLSearchParams();
  params.set("shop", code);
  if (next.view && next.view !== "all") params.set("view", next.view);
  if (next.q) params.set("q", next.q);
  return `/outlets/bonus?${params.toString()}`;
}

export async function getOutletBonus(code: string, raw: { view?: string; q?: string; hideOwn?: boolean }) {
  const view = (VIEWS as readonly string[]).includes(raw.view || "") ? (raw.view as BonusView) : "all";
  const q = String(raw.q || "").trim().slice(0, 80);
  const empty = { code, view, q, saved: "", stockAsOf: "", ended: false, endedOn: "", listed: null as number | null, withStock: null as number | null, locked: false, error: "", mine: 0, warehouse: 0, ecom: 0, other: 0, rows: [] as BonusRow[] };
  const feed = await load();
  if (!feed) return { ...empty, error: "The bonus-stock list is not on this server." };
  const { today, hm } = pktNow();
  const hide = !!raw.hideOwn && (await hidden(code, today, hm));
  const locations = feed.locations || {};
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  const all: BonusRow[] = [];
  for (const design of feed.designs || []) {
    let mine = 0;
    let warehouse = 0;
    let ecom = 0;
    let other = 0;
    const warehouseSize = new Map<string, number>();
    let mineHidden = false;
    for (const [loc, slot] of Object.entries(design.loc || {})) {
      const qty = Number(slot.q) || 0;
      const type = locations[loc]?.type || "";
      if (loc === code) {
        if (hide) mineHidden = true;
        else mine += qty;
      } else if (type === "central") {
        warehouse += qty;
        for (const size of sizes(slot.sz)) warehouseSize.set(size.name, (warehouseSize.get(size.name) || 0) + size.qty);
      } else if (type === "ecom") ecom += qty;
      else other += qty;
    }
    const warehouseSizes = [...warehouseSize.entries()].map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
    all.push({
      design: String(design.d || ""),
      name: String(design.nm || design.d || ""),
      cat: String(design.cat || ""),
      img: typeof design.img === "string" && design.img.startsWith("https://") ? design.img : "",
      mine,
      mineHidden,
      warehouse,
      ecom,
      other,
      total: mine + warehouse + ecom + other,
      warehouseSizes,
    });
  }
  const sum = (key: "mine" | "warehouse" | "ecom" | "other") => all.reduce((total, row) => total + row[key], 0);
  const rows = all
    .filter((row) => {
      if (view === "wh" && row.warehouse <= 0) return false;
      if (view === "mine" && row.mine <= 0) return false;
      if (!tokens.length) return true;
      const hay = `${row.design} ${row.name} ${row.cat}`.toLowerCase();
      return tokens.every((token) => hay.includes(token));
    })
    .sort((a, b) => b.warehouse - a.warehouse || b.total - a.total);
  return {
    ...empty,
    saved: String(feed.generated || ""),
    stockAsOf: String(feed.stock_as_of || ""),
    ended: !!feed.ended,
    endedOn: String(feed.effective_to || ""),
    // null = the feed did not send the count. Do not substitute the design total (that claimed every design has stock).
    listed: feed.listed_designs == null ? null : Number(feed.listed_designs),
    withStock: feed.designs_with_stock == null ? null : Number(feed.designs_with_stock),
    locked: hide,
    mine: sum("mine"),
    warehouse: sum("warehouse"),
    ecom: sum("ecom"),
    other: sum("other"),
    rows,
  };
}
