import { getMoveFeed } from "@/lib/live/planning-move-feed";

const ECOM = "00100010019";
const STAGES = ["pull-back", "basics", "shortfall", "replenish", "refill", "launch", "destock", "rebalance"] as const;

export const MOVE_STAGES = STAGES;
export const MOVE_STAGE_LABEL: Record<(typeof STAGES)[number], string> = {
  "pull-back": "Pull back",
  basics: "Basics",
  shortfall: "Shortfall",
  replenish: "Replenish",
  refill: "Refill",
  launch: "Launch",
  destock: "De-stock",
  rebalance: "Rebalance",
};
export const MOVE_STAGE_NOTE: Record<(typeof STAGES)[number], string> = {
  "pull-back": "A colour with no sale leaves the shop for the warehouse. Do these first.",
  basics: "Core basics topped up to a month and a half of cover, by colour and size.",
  shortfall: "A proven seller is empty here and the warehouse has none, so it comes from a shop that can spare it.",
  replenish: "Warehouse to a shop that is short of a proven seller.",
  refill: "A size the shop sells and currently has none of.",
  launch: "A design no shop sells yet, sent as a small test.",
  destock: "Stuck warehouse stock to a shop that has sold that product.",
  rebalance: "A colour that is dead at one shop and selling at another. The whole colour moves.",
};

type Raw = Record<string, unknown>;
type Line = {
  seq: number;
  stage: string;
  from: string;
  fromCode: string;
  to: string;
  toCode: string;
  days: number | null;
  design: string;
  name: string;
  colour: string;
  size: string;
  barcode: string;
  units: number;
  why: string;
  star: boolean;
};
type Shop = { name: string; inbound: number; outbound: number; before: number; after: number; ceiling: number; deadBefore: number; deadAfter: number; gapsBefore: number; gapsAfter: number; completeBefore: number; completeAfter: number };
type Gap = { design: string; name: string; colour: string; size: string; category: string; shops: number; demand: number; central: number; action: string };
type Pack = {
  at: number;
  refreshed: string;
  lines: Line[];
  dropped: number;
  audit: boolean;
  emptySize: number;
  basicsUnmet: number;
  basicsKept: number;
  totals: { before: number; after: number; deadBefore: number; deadAfter: number; test: number; gapsBefore: number; gapsAfter: number; colours: number; completeBefore: number; completeAfter: number; overBefore: number; overAfter: number };
  shops: Shop[];
  gaps: Gap[];
  gapBuy: number;
  gapShort: number;
};
export type MovesPack = {
  error: "";
  refreshed: string;
  stage: string;
  shop: string;
  q: string;
  lines: number;
  units: number;
  byStage: Record<string, number>;
  shops: { code: string; name: string }[];
  audit: boolean;
  dropped: number;
  emptySize: number;
  basicsUnmet: number;
  basicsKept: number;
  totals: Pack["totals"];
  floors: Shop[];
  gapBuy: number;
  gapShort: number;
  gaps: Gap[];
  rows: Line[];
};
export type MovesFail = { error: string };

function text(value: unknown, max = 140) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  if (raw.includes("@") || /\bpkr\b|\brs\b|%|bonus|cost/i.test(raw)) return "";
  return raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

async function load(): Promise<Pack | null> {
  try {
    const data = await getMoveFeed();
    const summary = data.movement_plan_summary && typeof data.movement_plan_summary === "object" ? data.movement_plan_summary as Raw : {};
    const basics = summary.basics && typeof summary.basics === "object" ? summary.basics as Raw : {};
    const totals = data.before_after_totals && typeof data.before_after_totals === "object" ? data.before_after_totals as Raw : {};
    let dropped = 0;
    const lines = (Array.isArray(data.movement_plan) ? data.movement_plan as unknown as Raw[] : []).flatMap((row) => {
      if (text(row.to_loc, 20) === ECOM) { dropped += 1; return []; }
      const note = String(row.note ?? "");
      const days = Number(row.days_at_source);
      return [{
        seq: num(row.seq),
        stage: text(row.stage, 20),
        from: text(row.from_name, 40) || text(row.from_loc, 20),
        fromCode: text(row.from_loc, 20),
        to: text(row.to_name, 40) || text(row.to_loc, 20),
        toCode: text(row.to_loc, 20),
        days: Number.isFinite(days) && days >= 0 ? days : null,
        design: text(row.design_no, 40),
        name: text(row.design_desc, 80) || text(row.item_name, 80),
        colour: text(row.colour, 30),
        size: text(row.size, 16),
        barcode: text(row.barcode, 20),
        units: num(row.units),
        why: text(row.why, 180),
        star: /EMPTY SIZE/i.test(note),
      }];
    });
    const shops = (Array.isArray(data.before_after) ? data.before_after as unknown as Raw[] : []).map((row) => {
      const colours = num(row.cw_total);
      return {
        name: text(row.name, 40),
        inbound: num(row.in),
        outbound: num(row.out),
        before: num(row.units_before),
        after: num(row.units_after),
        ceiling: num(row.capacity),
        deadBefore: num(row.dead_units_before),
        deadAfter: num(row.dead_units_after),
        gapsBefore: num(row.gaps_before),
        gapsAfter: num(row.gaps_after),
        completeBefore: colours ? Math.round(num(row.cw_complete_before) / colours * 100) : 0,
        completeAfter: colours ? Math.round(num(row.cw_complete_after) / colours * 100) : 0,
      };
    });
    const gaps = (Array.isArray(data.unfulfilled_sizes) ? data.unfulfilled_sizes as unknown as Raw[] : []).map((row) => ({
      design: text(row.design_no, 40),
      name: text(row.design_desc, 80) || text(row.item_name, 80),
      colour: text(row.colour, 30),
      size: text(row.size, 16),
      category: text(row.category, 40),
      shops: num(row.shops_short),
      demand: num(row.demand_12mo),
      central: num(row.central_held),
      action: num(row.central_held) <= 0 ? "Buy or produce" : "Under-supplied",
    }));
    const audit = data.self_audit && typeof data.self_audit === "object" ? data.self_audit as Raw : {};
    return {
      at: Date.now(),
      refreshed: text(data.refreshed_at, 20),
      lines,
      dropped,
      audit: audit.passed === true,
      emptySize: num(summary.refill_units_filling_empty_size),
      basicsUnmet: num(basics.unmet_units),
      basicsKept: num(basics.kept_from_pull_back_units),
      totals: {
        before: num(totals.units_before),
        after: num(totals.units_after),
        deadBefore: num(totals.dead_before),
        deadAfter: num(totals.dead_after),
        test: num(totals.new_test_units),
        gapsBefore: num(totals.gaps_before),
        gapsAfter: num(totals.gaps_after),
        colours: num(totals.cw_total),
        completeBefore: num(totals.cw_complete_before),
        completeAfter: num(totals.cw_complete_after),
        overBefore: num(totals.shops_over_ceiling_before),
        overAfter: num(totals.shops_over_ceiling_after),
      },
      shops,
      gaps,
      gapBuy: gaps.filter((row) => row.action === "Buy or produce").length,
      gapShort: gaps.filter((row) => row.action === "Under-supplied").length,
    };
  } catch (e) {
    // Logged so the real cause shows in the server terminal (the page only shows a generic message)
    console.error("[planning-moves] movement plan failed:", e instanceof Error ? e.stack : e);
    return null;
  }
}

export function moveHref(next: { stage?: string; shop?: string; q?: string }) {
  const params = new URLSearchParams();
  params.set("view", "moves");
  if (next.stage) params.set("stage", next.stage);
  if (next.shop) params.set("shop", next.shop);
  if (next.q) params.set("q", next.q);
  return `/planning?${params.toString()}`;
}

export async function getMovementPlan(raw: { stage?: string; shop?: string; q?: string }): Promise<MovesPack | MovesFail> {
  const pack = await load();
  if (!pack) return { error: "The movement plan could not be read." };
  const stage = (STAGES as readonly string[]).includes(raw.stage || "") ? String(raw.stage) : "";
  const shops = new Map<string, string>();
  for (const line of pack.lines) {
    if (line.fromCode) shops.set(line.fromCode, line.from);
    if (line.toCode) shops.set(line.toCode, line.to);
  }
  const shop = shops.has(String(raw.shop || "")) ? String(raw.shop) : "";
  const q = text(raw.q, 40).toLowerCase();
  const byStage: Record<string, number> = {};
  let units = 0;
  for (const line of pack.lines) {
    byStage[line.stage] = (byStage[line.stage] || 0) + line.units;
    units += line.units;
  }
  const rows = pack.lines.filter((line) => {
    if (stage && line.stage !== stage) return false;
    if (shop && line.fromCode !== shop && line.toCode !== shop) return false;
    if (!q) return true;
    return `${line.design} ${line.name} ${line.barcode} ${line.colour} ${line.size}`.toLowerCase().includes(q);
  });
  return {
    error: "",
    refreshed: pack.refreshed,
    audit: pack.audit,
    dropped: pack.dropped,
    stage,
    shop,
    q,
    lines: pack.lines.length,
    units,
    byStage,
    emptySize: pack.emptySize,
    basicsUnmet: pack.basicsUnmet,
    basicsKept: pack.basicsKept,
    shops: [...shops.entries()].map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name)),
    totals: pack.totals,
    floors: pack.shops,
    gapBuy: pack.gapBuy,
    gapShort: pack.gapShort,
    gaps: pack.gaps,
    rows,
  };
}
