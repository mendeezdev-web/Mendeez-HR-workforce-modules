import { getStockPicture } from "@/lib/live/stock-picture-feed";

const FRESH_MS = 60_000;
const GROUPS = ["firm", "basics", "winter"] as const;

export const EX_GROUPS = GROUPS;
export const EX_GROUP_LABEL: Record<(typeof GROUPS)[number], string> = {
  firm: "Firm",
  basics: "Basics to check",
  winter: "Winter, excluded",
};
const GROUP_OF: Record<string, (typeof GROUPS)[number]> = {
  firm: "firm",
  basics_check: "basics",
  winter_excluded: "winter",
};
const STATUS_LABEL: Record<string, string> = {
  proposed: "Waiting",
  kept: "Kept sellable",
  confirmed: "Confirmed out",
};
const CHANNEL_LABEL: Record<string, string> = {
  factory_outlet: "Factory outlet",
  wholesale_lot: "Wholesale lot",
  spar: "SPAR consignment",
  ecom_only: "Online only",
};

type Raw = Record<string, unknown>;
type Row = {
  design: string;
  name: string;
  category: string;
  cls: string;
  group: (typeof GROUPS)[number];
  pieces: number;
  rate: number;
  cover: number | null;
  age: number;
  central: number;
  shops: number;
  online: number;
  floor: boolean;
  status: string;
  channel: string;
  decided: string;
};
type Rule = { minUnits: number; minAge: number; maxRate: number; minCover: number; tried: boolean; winter: boolean; basics: boolean; comebackRate: number; comebackMonths: number };
type Pack = { at: number; generated: string; rule: Rule; rows: Row[]; comeback: { design: string; name: string; rate: number }[] };
let cache: Pack | null = null;

function text(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!raw || raw.includes("@") || /\b(?:\+?92|0)3\d{2}[\s-]?\d{7}\b/.test(raw)) return "";
  return raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

async function load(): Promise<Pack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  try {
    const data = (await getStockPicture()) as unknown as Raw;
    const exhausted = data.exhausted && typeof data.exhausted === "object" ? data.exhausted as Raw : {};
    const ruleRaw = exhausted.rule && typeof exhausted.rule === "object" ? exhausted.rule as Raw : {};
    const rows = (Array.isArray(exhausted.list) ? exhausted.list as Raw[] : []).map((row) => {
      const cover = Number(row.cover);
      const group = GROUP_OF[text(row.group, 24)] || "firm";
      return {
        design: text(row.design, 40),
        name: text(row.desc, 80) || text(row.design, 40),
        category: text(row.cat, 40),
        cls: text(row.cls, 20),
        group,
        pieces: num(row.units),
        rate: Number.isFinite(Number(row.rate)) ? Math.round(Number(row.rate) * 10) / 10 : 0,
        cover: Number.isFinite(cover) ? Math.round(cover * 10) / 10 : null,
        age: num(row.age),
        central: num(row.central),
        shops: num(row.shops),
        online: num(row.ecom),
        floor: row.never_floor !== true,
        status: text(row.status, 20) || "proposed",
        channel: text(row.channel, 24),
        decided: text(row.decided_at, 10).slice(0, 10),
      };
    }).filter((row) => row.design);
    rows.sort((a, b) => b.pieces - a.pieces || a.design.localeCompare(b.design));
    const comeback = (Array.isArray(exhausted.comeback) ? exhausted.comeback as Raw[] : []).map((row) => ({
      design: text(row.design, 40),
      name: text(row.desc, 80) || text(row.design, 40),
      rate: Number.isFinite(Number(row.rate)) ? Math.round(Number(row.rate) * 10) / 10 : 0,
    })).filter((row) => row.design);
    cache = {
      at: Date.now(),
      generated: text(data.generated, 20),
      rule: {
        minUnits: num(ruleRaw.min_units),
        minAge: num(ruleRaw.min_age_days),
        maxRate: Number.isFinite(Number(ruleRaw.max_rate_per_month)) ? Number(ruleRaw.max_rate_per_month) : 0,
        minCover: Number.isFinite(Number(ruleRaw.min_cover_months)) ? Number(ruleRaw.min_cover_months) : 0,
        tried: ruleRaw.require_tried === true,
        winter: ruleRaw.exclude_winter === true,
        basics: ruleRaw.basics_need_unmet_check === true,
        comebackRate: Number.isFinite(Number(ruleRaw.comeback_rate_per_month)) ? Number(ruleRaw.comeback_rate_per_month) : 0,
        comebackMonths: num(ruleRaw.comeback_months),
      },
      rows,
      comeback,
    };
    return cache;
  } catch {
    return null;
  }
}

export function exhaustedHref(next: { group?: string; q?: string }) {
  const params = new URLSearchParams();
  params.set("view", "exhausted");
  if (next.group && next.group !== "firm") params.set("group", next.group);
  if (next.q) params.set("q", next.q);
  return `/planning?${params.toString()}`;
}

export function statusLabel(status: string) {
  return STATUS_LABEL[status] || status;
}

export function channelLabel(channel: string) {
  return CHANNEL_LABEL[channel] || channel;
}

export async function getExhausted(raw: { group?: string; q?: string }) {
  const pack = await load();
  if (!pack) return { error: "The exhausted list could not be read." };
  const group = (GROUPS as readonly string[]).includes(raw.group || "") ? String(raw.group || "firm") as (typeof GROUPS)[number] : "firm";
  const q = text(raw.q, 40).toLowerCase();
  const rows = pack.rows.filter((row) => row.group === group && (!q || `${row.name} ${row.category} ${row.design}`.toLowerCase().includes(q)));
  const of = (id: (typeof GROUPS)[number], status?: string) => pack.rows.filter((row) => row.group === id && (!status || row.status === status));
  const sum = (list: Row[]) => list.reduce((total, row) => total + row.pieces, 0);
  return {
    error: "",
    ...pack,
    group,
    q,
    rows,
    firm: of("firm").length,
    firmPieces: sum(of("firm")),
    waiting: of("firm", "proposed").length,
    waitingPieces: sum(of("firm", "proposed")),
    confirmed: pack.rows.filter((row) => row.status === "confirmed").length,
    confirmedPieces: sum(pack.rows.filter((row) => row.status === "confirmed")),
    kept: pack.rows.filter((row) => row.status === "kept").length,
    basics: of("basics").length,
    basicsPieces: sum(of("basics")),
    winter: of("winter").length,
    winterPieces: sum(of("winter")),
  };
}
