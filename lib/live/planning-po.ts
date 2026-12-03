import { readAppConfig } from "@/lib/live/app-config";
import { getPlanningPlan } from "@/lib/live/planning-plan-feed";

const FRESH_MS = 60_000;
const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = 86400000;
const USUAL_LEAD_DAYS = 105;

type Raw = Record<string, unknown>;
type Row = {
  id: string;
  name: string;
  brand: string;
  category: string;
  merged: number;
  demand: number;
  recent: number;
  trend: number | null;
  cover: number | null;
  produce: number;
  capped: number;
  when: string;
  bucket: string;
  bucketLabel: string;
  sort: number;
  why: string;
  leadWeeks: number;
  sheetLead: boolean;
};
type Pack = { at: number; refreshed: string; rows: Row[] };
type Month = { id: string; label: string; sort: number; count: number; pieces: number };
export type PoPlanPack = {
  error: "";
  refreshed: string;
  q: string;
  when: string;
  months: Month[];
  rows: Row[];
  count: number;
  pieces: number;
  now: number;
  nowPieces: number;
};
export type PoPlanFail = { error: string };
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

async function leads() {
  const byName = new Map<string, number>();
  const byId = new Map<string, number>();
  try {
    const data = (await readAppConfig<Raw>("moq_reference")) || {};
    for (const row of Array.isArray(data.moqs) ? data.moqs as Raw[] : []) {
      const weeks = Number(row.lead_time_weeks);
      if (!Number.isFinite(weeks) || weeks <= 0) continue;
      const name = text(row.design_desc, 80);
      const id = text(row.design_no, 40);
      if (name) byName.set(name, weeks);
      if (id) byId.set(id, weeks);
    }
  } catch { /* the usual 15 weeks applies */ }
  return { byName, byId };
}

function place(row: { cover: number | null; peak: number }, leadDays: number, now: Date) {
  const coverDays = (row.cover || 0) * 30;
  const options = [{ at: new Date(now.getTime() + coverDays * DAY), why: "Order before the cover runs out." }];
  let peak = "";
  if (row.peak >= 1 && row.peak <= 12) {
    peak = MONTHS[row.peak];
    const prep = (year: number) => new Date(new Date(year, row.peak - 1, 1).getTime() - 21 * DAY);
    let season = prep(now.getFullYear());
    if (new Date(season.getTime() - leadDays * DAY) <= now) season = prep(now.getFullYear() + 1);
    options.push({ at: season, why: `Order before the ${peak} peak.` });
  }
  let best = options[0];
  for (const option of options) {
    if (option.at.getTime() - leadDays * DAY < best.at.getTime() - leadDays * DAY) best = option;
  }
  const orderOn = new Date(best.at.getTime() - leadDays * DAY);
  const days = Math.round((orderOn.getTime() - now.getTime()) / DAY);
  const overdue = days <= 0;
  return {
    bucket: overdue ? "now" : `${orderOn.getFullYear()}-${orderOn.getMonth() + 1}`,
    bucketLabel: overdue ? "Order now" : `${MONTHS[orderOn.getMonth() + 1]} ${orderOn.getFullYear()}`,
    sort: overdue ? -1 : orderOn.getFullYear() * 12 + orderOn.getMonth(),
    when: overdue ? "Order now" : `By ${orderOn.getDate()} ${MONTHS[orderOn.getMonth() + 1]}`,
    why: peak ? `Peak ${peak}. ${best.why}` : best.why,
  };
}

async function load(): Promise<Pack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  try {
    const data = await getPlanningPlan();
    const lead = await leads();
    const now = new Date();
    const rows = data.production_plan.map((row) => {
      const id = text(row.design_no, 40);
      const name = text(row.design_desc, 80) || id;
      const weeks = lead.byId.get(id) || lead.byName.get(name) || 0;
      const leadDays = weeks > 0 ? weeks * 7 : USUAL_LEAD_DAYS;
      const cover = Number(row.cover_months);
      const trend = Number(row.trend_pct);
      const timing = place({ cover: Number.isFinite(cover) ? cover : 0, peak: num(row.peak_month) }, leadDays, now);
      const capped = row.qty_capped === true ? num(row.cap_best_quarter) : 0;
      return {
        id, name, brand: text(row.cobrand, 40), category: text(row.category, 40), merged: num(row.merged_codes),
        demand: Number.isFinite(Number(row.demand_monthly)) ? Math.round(Number(row.demand_monthly) * 10) / 10 : 0,
        recent: Number.isFinite(Number(row.raw_90d_monthly)) ? Math.round(Number(row.raw_90d_monthly) * 10) / 10 : 0,
        trend: Number.isFinite(trend) ? Math.round(trend) : null,
        cover: Number.isFinite(cover) ? Math.round(cover * 10) / 10 : null,
        produce: num(row.suggested_produce),
        capped,
        ...timing,
        leadWeeks: weeks > 0 ? weeks : 15,
        sheetLead: weeks > 0,
      };
    }).filter((row) => row.id || row.name);
    rows.sort((a, b) => a.sort - b.sort || b.produce - a.produce || a.name.localeCompare(b.name));
    cache = { at: Date.now(), refreshed: text(data.generated, 20), rows };
    return cache;
  } catch {
    return null;
  }
}

export function poHref(next: { when?: string; q?: string }) {
  const params = new URLSearchParams();
  params.set("view", "po");
  if (next.when) params.set("when", next.when);
  if (next.q) params.set("q", next.q);
  return `/planning?${params.toString()}`;
}

export function trendLabel(value: number | null) {
  if (value == null) return "—";
  if (value >= 15) return `Up ${value}%`;
  if (value <= -15) return `Down ${Math.abs(value)}%`;
  return value === 0 ? "Flat" : `Flat ${value > 0 ? "+" : ""}${value}%`;
}

export async function getPoPlan(raw: { when?: string; q?: string }): Promise<PoPlanPack | PoPlanFail> {
  const pack = await load();
  if (!pack) return { error: "The purchase plan could not be read." };
  const q = text(raw.q, 40).toLowerCase();
  const buckets = new Map<string, { id: string; label: string; sort: number; count: number; pieces: number }>();
  for (const row of pack.rows) {
    const bucket = buckets.get(row.bucket) || { id: row.bucket, label: row.bucketLabel, sort: row.sort, count: 0, pieces: 0 };
    bucket.count += 1;
    bucket.pieces += row.produce;
    buckets.set(row.bucket, bucket);
  }
  const months = [...buckets.values()].sort((a, b) => a.sort - b.sort);
  const when = months.some((bucket) => bucket.id === raw.when) ? String(raw.when) : "";
  const rows = pack.rows.filter((row) => (!when || row.bucket === when) && (!q || `${row.name} ${row.category} ${row.brand} ${row.id}`.toLowerCase().includes(q)));
  const now = pack.rows.filter((row) => row.bucket === "now");
  return {
    error: "",
    refreshed: pack.refreshed,
    q,
    when,
    months,
    rows,
    count: pack.rows.length,
    pieces: pack.rows.reduce((sum, row) => sum + row.produce, 0),
    now: now.length,
    nowPieces: now.reduce((sum, row) => sum + row.produce, 0),
  };
}
