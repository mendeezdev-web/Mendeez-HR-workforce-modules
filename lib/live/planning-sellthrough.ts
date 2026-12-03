import { getSellThroughFeed } from "@/lib/live/planning-reports-feed";

const FRESH_MS = 60_000;
const BANDS = ["", "high", "mid", "low"] as const;

export const THROUGH_BANDS = BANDS;
export const THROUGH_BAND_LABEL: Record<(typeof BANDS)[number], string> = {
  "": "All",
  high: "50% or more",
  mid: "20 to 50%",
  low: "Under 20%",
};

type Row = { brand: string; category: string; sold: number; onHand: number; through: number };
type Pack = { at: number; refreshed: string; rows: Row[] };
export type ThroughPack = {
  error: "";
  refreshed: string;
  band: string;
  q: string;
  rows: Row[];
  count: number;
  sold: number;
  onHand: number;
  through: number;
};
export type ThroughFail = { error: string };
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

function rate(sold: number, onHand: number) {
  const total = sold + onHand;
  return total > 0 ? Math.round(1000 * sold / total) / 10 : 0;
}

async function load(): Promise<Pack> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  const feed = await getSellThroughFeed();
  const rows = feed.rows.map((row) => {
    const sold = num(row.sold_90d);
    const onHand = num(row.on_hand);
    return { brand: text(row.cobrand, 40), category: text(row.category, 40), sold, onHand, through: rate(sold, onHand) };
  });
  rows.sort((a, b) => b.through - a.through || b.sold - a.sold || a.category.localeCompare(b.category));
  cache = { at: Date.now(), refreshed: text(feed.generated, 20), rows };
  return cache;
}

export function throughHref(next: { band?: string; q?: string }) {
  const params = new URLSearchParams();
  params.set("view", "through");
  if (next.band) params.set("band", next.band);
  if (next.q) params.set("q", next.q);
  return `/planning?${params.toString()}`;
}

export async function getSellThrough(raw: { band?: string; q?: string }): Promise<ThroughPack | ThroughFail> {
  let pack: Pack;
  try {
    pack = await load();
  } catch {
    return { error: "The sell-through list could not be read." };
  }
  const band = (BANDS as readonly string[]).includes(raw.band || "") ? String(raw.band || "") : "";
  const q = text(raw.q, 40).toLowerCase();
  const rows = pack.rows.filter((row) => {
    if (band === "high" && row.through < 50) return false;
    if (band === "mid" && (row.through < 20 || row.through >= 50)) return false;
    if (band === "low" && row.through >= 20) return false;
    if (q && !`${row.brand} ${row.category}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const sold = pack.rows.reduce((sum, row) => sum + row.sold, 0);
  const onHand = pack.rows.reduce((sum, row) => sum + row.onHand, 0);
  return { error: "", refreshed: pack.refreshed, band, q, rows, count: pack.rows.length, sold, onHand, through: rate(sold, onHand) };
}
