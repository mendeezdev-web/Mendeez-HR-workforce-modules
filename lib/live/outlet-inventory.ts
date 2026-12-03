import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getSelfAuditCards } from "@/lib/live/self-audit-feed";
import { shopByCode } from "@/lib/shops";
import { getOutletInventoryFeed } from "@/lib/live/outlet-inventory-feed";

/** authored state (config + saved counts) that lives in this repo, not a generated feed */
const ROOT = resolve(process.cwd(), "data");
const FRESH_MS = 60_000;
const OFFERS = ["all", "b2g1", "sale", "full", "new"] as const;
const STAGES = ["all", "fast", "medium", "slow", "dead", "new"] as const;
const STAGE_RANK: Record<string, number> = { new: 0, fast: 1, medium: 2, slow: 3, dead: 4 };

export type InventoryOffer = (typeof OFFERS)[number];
export type InventoryStage = (typeof STAGES)[number];
export const INVENTORY_OFFERS = OFFERS;
export const INVENTORY_STAGES = STAGES;
export const OFFER_LABEL: Record<InventoryOffer, string> = {
  all: "All stock",
  b2g1: "Buy 2 Get 1",
  sale: "Sale",
  full: "Full price",
  new: "New arrival",
};
export const STAGE_LABEL: Record<string, string> = {
  all: "All",
  fast: "Fast seller",
  medium: "Medium",
  slow: "Slow seller",
  dead: "Dead · no sale in 90 days",
  new: "New arrival",
};

type Size = { s: string; q: number };
type Item = {
  design: string;
  name: string;
  cat: string;
  sku: string;
  price: number;
  now: number;
  off: number;
  disc: string;
  oh: number;
  s30: number;
  s90: number;
  arr: number | null;
  stage: string;
  sizes: Size[];
  colours: { c: string; sizes: Size[] }[];
};

type Pack = { at: number; saved: string; shops: Record<string, Item[]> };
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

function sizes(value: unknown): Size[] {
  if (!Array.isArray(value)) return [];
  return value.map((row) => {
    const item = row as { s?: string; q?: number };
    return { s: String(item.s || ""), q: Number(item.q) || 0 };
  }).filter((row) => row.s);
}

async function load(): Promise<Pack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  const feed = await getOutletInventoryFeed();
  const shops: Record<string, Item[]> = {};
  for (const [code, rows] of Object.entries(feed.items)) {
    if (!shopByCode(code)) continue;
    shops[code] = rows.map((row) => ({
      design: row.d,
      name: row.nm || row.d,
      cat: row.cat,
      sku: row.bc,
      price: row.price ?? 0,
      now: row.now ?? 0,
      off: row.off,
      disc: row.disc,
      oh: row.oh,
      s30: row.s30,
      s90: row.s90,
      arr: row.arr,
      stage: row.stage,
      sizes: row.sz,
      colours: row.csz.map((colour) => ({ c: colour.c, sizes: colour.sz })),
    }));
  }
  cache = { at: Date.now(), saved: feed.generated, shops };
  return cache;
}

async function locked(code: string, today: string, hm: string) {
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

export function inventoryHref(code: string, next: { offer?: string; stage?: string; cat?: string; q?: string; sort?: string }) {
  const params = new URLSearchParams();
  params.set("shop", code);
  if (next.offer && next.offer !== "all") params.set("offer", next.offer);
  if (next.stage && next.stage !== "all") params.set("stage", next.stage);
  if (next.cat) params.set("cat", next.cat);
  if (next.q) params.set("q", next.q);
  if (next.sort && next.sort !== "oh") params.set("sort", next.sort);
  return `/outlets/inventory?${params.toString()}`;
}

export async function getOutletInventory(code: string, raw: { offer?: string; stage?: string; cat?: string; q?: string; sort?: string }) {
  const shop = shopByCode(code);
  const { today, hm } = pktNow();
  const offer = (OFFERS as readonly string[]).includes(raw.offer || "") ? (raw.offer as InventoryOffer) : "all";
  const stage = (STAGES as readonly string[]).includes(raw.stage || "") ? (raw.stage as InventoryStage) : "all";
  const sort = ["oh", "s30", "s90", "price", "stage"].includes(raw.sort || "") ? String(raw.sort) : "oh";
  const q = String(raw.q || "").trim().slice(0, 80);
  const base = { code, name: shop?.name || code, saved: "", locked: false, error: "", offer, stage, cat: "", q, sort, pieces: 0, designs: 0, offers: {} as Record<string, { designs: number; pieces: number }>, stages: {} as Record<string, { designs: number; pieces: number }>, categories: [] as { name: string; n: number }[], rows: [] as Item[] };
  const pack = await load();
  if (!pack) return { ...base, error: "The saved shelf is not on this server." };
  const hide = await locked(code, today, hm);
  const stock = (pack.shops[code] || []).filter((row) => (hide ? true : row.oh > 0));
  const fresh = (row: Item) => row.arr != null && row.arr <= 30;
  const offerOf = (row: Item) => {
    if (offer === "b2g1") return row.disc === "b2g1";
    if (offer === "sale") return row.disc === "sale";
    if (offer === "full") return row.disc !== "b2g1" && row.disc !== "sale";
    if (offer === "new") return fresh(row);
    return true;
  };
  const offers: Record<string, { designs: number; pieces: number }> = {};
  for (const key of OFFERS) offers[key] = { designs: 0, pieces: 0 };
  for (const row of stock) {
    offers.all.designs += 1;
    offers.all.pieces += hide ? 0 : row.oh;
    if (row.disc === "b2g1") { offers.b2g1.designs += 1; offers.b2g1.pieces += hide ? 0 : row.oh; }
    else if (row.disc === "sale") { offers.sale.designs += 1; offers.sale.pieces += hide ? 0 : row.oh; }
    else { offers.full.designs += 1; offers.full.pieces += hide ? 0 : row.oh; }
    if (fresh(row)) { offers.new.designs += 1; offers.new.pieces += hide ? 0 : row.oh; }
  }
  const offered = stock.filter(offerOf);
  const cats = new Map<string, number>();
  for (const row of offered) if (row.cat) cats.set(row.cat, (cats.get(row.cat) || 0) + 1);
  const cat = raw.cat && cats.has(raw.cat) ? raw.cat : "";
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  const narrowed = offered.filter((row) => {
    if (cat && row.cat !== cat) return false;
    if (!tokens.length) return true;
    const hay = [row.name, row.design, row.sku, row.cat, ...row.colours.map((colour) => colour.c), ...row.sizes.map((size) => size.s)].join(" ").toLowerCase();
    return tokens.every((token) => hay.includes(token));
  });
  const stages: Record<string, { designs: number; pieces: number }> = { all: { designs: narrowed.length, pieces: narrowed.reduce((sum, row) => sum + (hide ? 0 : row.oh), 0) } };
  for (const row of narrowed) {
    const bucket = stages[row.stage] || { designs: 0, pieces: 0 };
    bucket.designs += 1;
    bucket.pieces += hide ? 0 : row.oh;
    stages[row.stage] = bucket;
  }
  const rows = narrowed
    .filter((row) => stage === "all" || row.stage === stage)
    .sort((a, b) => {
      const value = (row: Item) => sort === "s30" ? row.s30 : sort === "s90" ? row.s90 : sort === "price" ? row.price : sort === "stage" ? (STAGE_RANK[row.stage] ?? 9) : row.oh;
      const diff = value(b) - value(a);
      return diff || b.s30 - a.s30 || b.oh - a.oh;
    })
    .map((row) => (hide ? { ...row, oh: 0, sizes: [], colours: [] } : row));
  return {
    ...base,
    saved: pack.saved,
    locked: hide,
    pieces: offers.all.pieces,
    designs: offers.all.designs,
    offers,
    stages,
    categories: [...cats.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => a.name.localeCompare(b.name)),
    rows,
    cat,
  };
}
