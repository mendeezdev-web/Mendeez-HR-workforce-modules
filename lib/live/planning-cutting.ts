import { getPlanningPlan } from "@/lib/live/planning-plan-feed";

const FRESH_MS = 60_000;

type Raw = Record<string, unknown>;
type Line = { colour: string; size: string; sold: number; share: number; pieces: number };
type Design = { id: string; name: string; brand: string; category: string; merged: number; demand: number; produce: number; lines: Line[] };
type Pack = { at: number; refreshed: string; designs: Design[] };
export type CuttingPack = {
  error: "";
  refreshed: string;
  q: string;
  designs: Design[];
  picked: Design | null;
  produce: number;
  count: number;
  sized: number;
};
export type CuttingFail = { error: string };
let cache: Pack | null = null;

function text(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!raw || raw.includes("@")) return "";
  if (raw === "(none)") return "Not set";
  return raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

async function load(): Promise<Pack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  try {
    const plan = await getPlanningPlan();
    const bag = plan.cutting.designs || {};
    const designs = Object.entries(bag).map(([id, row]) => ({
      id: text(id, 40),
      name: text(row.design_desc, 80) || text(id, 40),
      brand: text(row.cobrand, 40),
      category: text(row.category, 40),
      merged: num(row.merged_codes),
      demand: Number.isFinite(Number(row.demand_monthly)) ? Math.round(Number(row.demand_monthly) * 10) / 10 : 0,
      produce: num(row.suggested_produce),
      lines: (Array.isArray(row.skus) ? row.skus as Raw[] : []).map((line) => ({
        colour: text(line.color, 40) || "Not set",
        size: text(line.size, 16) || "Not set",
        sold: num(line.units_24mo),
        share: Number.isFinite(Number(line.share_pct)) ? Math.round(Number(line.share_pct) * 10) / 10 : 0,
        pieces: num(line.qty),
      })).sort((a, b) => b.pieces - a.pieces || b.sold - a.sold || a.colour.localeCompare(b.colour)),
    })).filter((row) => row.id);
    designs.sort((a, b) => b.produce - a.produce || a.name.localeCompare(b.name));
    cache = { at: Date.now(), refreshed: text(plan.cutting.refreshed_at, 20), designs };
    return cache;
  } catch {
    return null;
  }
}

export function cuttingHref(next: { q?: string; cut?: string }) {
  const params = new URLSearchParams();
  params.set("view", "cutting");
  if (next.q) params.set("q", next.q);
  if (next.cut) params.set("cut", next.cut);
  return `/planning?${params.toString()}`;
}

export async function getCuttingSheet(raw: { q?: string; cut?: string }): Promise<CuttingPack | CuttingFail> {
  const pack = await load();
  if (!pack) return { error: "The cutting sheet could not be read." };
  const q = text(raw.q, 40).toLowerCase();
  const designs = q ? pack.designs.filter((row) => `${row.name} ${row.category} ${row.brand} ${row.id}`.toLowerCase().includes(q)) : pack.designs;
  const picked = designs.find((row) => row.id === raw.cut) || designs[0] || null;
  const produce = pack.designs.reduce((sum, row) => sum + row.produce, 0);
  const sized = picked ? picked.lines.reduce((sum, line) => sum + line.pieces, 0) : 0;
  return { error: "", refreshed: pack.refreshed, q, designs, picked, produce, count: pack.designs.length, sized };
}
