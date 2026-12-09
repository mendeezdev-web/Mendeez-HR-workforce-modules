import { FRESH_MS_1_MIN } from "@/lib/constants";
import type { PlanningSlowPack, SlowFail, SlowPack } from "@/lib/types";
import { getSlowMovers as getSlowFeed } from "@/lib/live/planning-lists-feed";

let cache: PlanningSlowPack | null = null;

function text(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!raw || raw.includes("@")) return "";
  return raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

async function load(): Promise<PlanningSlowPack> {
  if (cache && Date.now() - cache.at < FRESH_MS_1_MIN) return cache;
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
  let pack: PlanningSlowPack;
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
