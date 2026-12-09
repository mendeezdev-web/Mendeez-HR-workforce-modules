import { getPoAccuracyFeed } from "@/lib/live/po-accuracy-feed";

const FRESH_MS = 60_000;

type Raw = Record<string, unknown>;
type Band = { id: string; label: string; designs: number; received: number; sold: number; through: number };
type Line = { design: string; name: string; category: string; received: number; sold: number; through: number; here: number; short: number; gap: boolean };
type Pack = { at: number; generated: string; judged: number; ordered: number; received: number; sold: number; through: number; here: number; gapDesigns: number; gapLabel: string; bands: Band[]; over: Line[]; under: Line[] };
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

function line(row: Raw): Line {
  const received = num(row.received);
  const sold = num(row.sold_180);
  return {
    design: text(row.design_no, 40),
    name: text(row.item, 80) || text(row.dd, 80),
    category: text(row.category, 40),
    received,
    sold,
    through: received > 0 ? Math.round(100 * sold / received) : 0,
    here: Math.max(0, num(row.onhand_now)),
    short: Math.max(0, sold - received),
    gap: row.online_gap === true,
  };
}

async function load(): Promise<Pack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  try {
    const data = await getPoAccuracyFeed();
    const totals = data.totals;
    const buckets = data.buckets;
    const order = ["severe_over", "over", "about_right", "under"];
    const bands = order.filter((id) => buckets[id]).map((id) => {
      const row = buckets[id];
      const received = num(row.received);
      const sold = num(row.sold);
      return { id, label: text(row.label, 80), designs: num(row.designs), received, sold, through: received > 0 ? Math.round(100 * sold / received) : 0 };
    });
    const over = (data.worst_over as unknown as Raw[]).map(line).filter((row) => row.design);
    over.sort((a, b) => b.here - a.here || b.received - a.received);
    const under = (data.top_under as unknown as Raw[]).map(line).filter((row) => row.design);
    under.sort((a, b) => b.short - a.short || b.sold - a.sold);
    cache = {
      at: Date.now(),
      generated: text(data.generated, 20),
      judged: num(data.designs),
      ordered: num(totals.ordered_pcs),
      received: num(totals.received_pcs),
      sold: num(totals.sold_180_pcs),
      through: Number.isFinite(Number(totals.sold_pct)) ? Math.round(Number(totals.sold_pct) * 10) / 10 : 0,
      here: num(totals.still_onhand_pcs),
      gapDesigns: num(data.gap_designs),
      gapLabel: text(data.gap_label, 60),
      bands,
      over,
      under,
    };
    return cache;
  } catch {
    return null;
  }
}

export async function getPoAccuracy(raw: { q?: string }) {
  const pack = await load();
  if (!pack) return { error: "The order score could not be read." };
  const q = text(raw.q, 40).toLowerCase();
  const match = (row: Line) => !q || `${row.name} ${row.design} ${row.category}`.toLowerCase().includes(q);
  const judged = pack.judged || 1;
  const of = (ids: string[]) => pack.bands.filter((band) => ids.includes(band.id)).reduce((sum, band) => sum + band.designs, 0);
  return {
    error: "",
    ...pack,
    q,
    overPct: Math.round(100 * of(["severe_over", "over"]) / judged),
    rightPct: Math.round(100 * of(["about_right"]) / judged),
    underPct: Math.round(100 * of(["under"]) / judged),
    over: pack.over.filter(match),
    under: pack.under.filter(match),
  };
}
