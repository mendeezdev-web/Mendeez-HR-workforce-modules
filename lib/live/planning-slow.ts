import { getSlowMovers as getSlowFeed } from "@/lib/live/planning-lists-feed";

const FRESH_MS = 60_000;

type Row = { barcode: string; design: string; name: string; category: string; stock: number; sold: number; places: number };
type Pack = { at: number; refreshed: string; rows: Row[] };
export type SlowPack = {
  error: "";
  refreshed: string;
  q: string;
  rows: Row[];
  count: number;
  stock: number;
  sold: number;
};
export type SlowFail = { error: string };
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

async function load(): Promise<Pack> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  const feed = await getSlowFeed();
  const rows = feed.rows.map((row) => ({
    barcode: text(row.barcode, 20),
    design: text(row.design_no, 40),
    name: text(row.design_desc, 80),
    category: text(row.category, 40),
    stock: num(row.network_stock),
    sold: num(row.network_units_30d),
    places: num(row.shop_count),
  }));
  rows.sort((a, b) => b.stock - a.stock || a.design.localeCompare(b.design));
  cache = { at: Date.now(), refreshed: text(feed.generated, 20), rows };
  return cache;
}

export async function getSlowMovers(raw: { q?: string }): Promise<SlowPack | SlowFail> {
  let pack: Pack;
  try {
    pack = await load();
  } catch {
    return { error: "The slow list could not be read." };
  }
  const q = text(raw.q, 40).toLowerCase();
  const rows = q ? pack.rows.filter((row) => `${row.design} ${row.name} ${row.category} ${row.barcode}`.toLowerCase().includes(q)) : pack.rows;
  return {
    error: "",
    refreshed: pack.refreshed,
    q,
    rows,
    count: pack.rows.length,
    stock: pack.rows.reduce((sum, row) => sum + row.stock, 0),
    sold: pack.rows.reduce((sum, row) => sum + row.sold, 0),
  };
}
