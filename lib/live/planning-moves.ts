import { ECOM, MOVE_OFFERS, MOVE_OFFER_LABEL, MOVE_OFFER_LONG, MOVE_SORTS, MOVE_STAGE_GUIDE, PLANNING_MOVES_STAGES, STAGE_ORDER } from "@/lib/constants";
import type { MovesFail, MovesPack, PlanningMovesLine, PlanningMovesPack, RawRecord } from "@/lib/types";
import { getMoveFeed } from "@/lib/live/planning-move-feed";
import { readAppConfig } from "@/lib/live/app-config";

function text(value: unknown, max = 140) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  if (raw.includes("@") || /\bpkr\b|\brs\b|%|bonus|cost/i.test(raw)) return "";
  return raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

async function load(): Promise<PlanningMovesPack | null> {
  try {
    const data = await getMoveFeed();
    // what each design sells as: the sale setup's zones (R red table, B buy 2 get 1, anything else full price)
    const sale = await readAppConfig<{ zones?: Record<string, unknown> }>("red_november").catch(() => null);
    const zones = new Map<string, string>();
    for (const [design, zone] of Object.entries(sale?.zones || {})) zones.set(design.trim().toUpperCase(), String(zone || ""));
    const offerOf = (design: string) => {
      const zone = zones.get(design.trim().toUpperCase());
      return zone === "R" ? "red" : zone === "B" ? "b2g1" : "full";
    };
    const summary = data.movement_plan_summary && typeof data.movement_plan_summary === "object" ? data.movement_plan_summary as RawRecord : {};
    const basics = summary.basics && typeof summary.basics === "object" ? summary.basics as RawRecord : {};
    const totals = data.before_after_totals && typeof data.before_after_totals === "object" ? data.before_after_totals as RawRecord : {};
    let dropped = 0;
    const lines = (Array.isArray(data.movement_plan) ? data.movement_plan as unknown as RawRecord[] : []).flatMap((row) => {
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
        offer: offerOf(String(row.design_no ?? "")),
        note: text(note, 220) || text(note.split(" - ")[0], 220),
        category: text(row.category, 40),
        value: num(row.value_pkr),
      }];
    });
    const shops = (Array.isArray(data.before_after) ? data.before_after as unknown as RawRecord[] : []).map((row) => {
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
    const gaps = (Array.isArray(data.unfulfilled_sizes) ? data.unfulfilled_sizes as unknown as RawRecord[] : []).map((row) => ({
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
    const audit = data.self_audit && typeof data.self_audit === "object" ? data.self_audit as RawRecord : {};
    return {
      at: Date.now(),
      refreshed: text(data.refreshed_at, 20),
      lines,
      dropped,
      audit: audit.passed === true,
      auditChecks: num(audit.checks),
      auditIssues: (Array.isArray(audit.issues) ? audit.issues : []).map((x) => text(x, 400)).slice(0, 40),
      auditNotes: (Array.isArray(audit.notes) ? audit.notes : []).map((x) => text(x, 400)).slice(0, 20),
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
        overAfter: num(totals.shops_over_ceiling_after), valueBefore: num(totals.value_before), valueAfter: num(totals.value_after),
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

export function moveHref(next: { stage?: string; shop?: string; q?: string; sort?: string; dir?: string; offer?: string }) {
  const params = new URLSearchParams();
  params.set("view", "moves");
  if (next.stage) params.set("stage", next.stage);
  if (next.shop) params.set("shop", next.shop);
  if (next.q) params.set("q", next.q);
  if (next.offer) params.set("offer", next.offer);
  if (next.sort && next.sort !== "seq") params.set("sort", next.sort);
  if (next.dir === "desc") params.set("dir", "desc");
  return `/planning?${params.toString()}`;
}

/** What a line is compared by for each sortable column. A line with no arrival record sorts as the youngest. */
const SORT_KEY: Record<(typeof MOVE_SORTS)[number], (line: PlanningMovesLine) => string | number> = {
  seq: (line) => line.seq,
  stage: (line) => STAGE_ORDER[line.stage] || 99,
  from: (line) => line.from.toLowerCase(),
  days: (line) => line.days ?? -1,
  to: (line) => line.to.toLowerCase(),
  design: (line) => line.design.toLowerCase(),
  colour: (line) => `${line.colour} ${line.size}`.toLowerCase(),
  barcode: (line) => line.barcode,
  units: (line) => line.units,
  value: (line) => line.value,
  why: (line) => line.why.toLowerCase(),
  offer: (line) => MOVE_OFFER_LABEL[line.offer] || line.offer,
};

/** The lines in the asked order. Ties keep the work order's own order, so a sort never shuffles equal lines. */
function sortLines(rows: PlanningMovesLine[], sort: (typeof MOVE_SORTS)[number], dir: "asc" | "desc") {
  if (sort === "seq" && dir === "asc") return rows;
  const key = SORT_KEY[sort];
  const sign = dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    const diff = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return diff * sign || a.seq - b.seq;
  });
}

export async function getMovementPlan(raw: { stage?: string; shop?: string; q?: string; sort?: string; dir?: string; offer?: string }): Promise<MovesPack | MovesFail> {
  const pack = await load();
  if (!pack) return { error: "The movement plan could not be read." };
  const stage = (PLANNING_MOVES_STAGES as readonly string[]).includes(raw.stage || "") ? String(raw.stage) : "";
  // Red Table lines are the e-commerce channel: the retail plan (the default view, its cards and its work order) leaves
  // them out, and ?offer=red shows them on their own.
  const offer = (MOVE_OFFERS as readonly string[]).includes(raw.offer || "") ? String(raw.offer) : "";
  const red = pack.lines.filter((line) => line.offer === "red");
  const inScope = offer === "red" ? red : pack.lines.filter((line) => line.offer !== "red");
  const shops = new Map<string, string>();
  for (const line of inScope) {
    if (line.fromCode) shops.set(line.fromCode, line.from);
    if (line.toCode) shops.set(line.toCode, line.to);
  }
  const shop = shops.has(String(raw.shop || "")) ? String(raw.shop) : "";
  const q = text(raw.q, 40).toLowerCase();
  const byStage: Record<string, number> = {};
  let units = 0;
  for (const line of inScope) {
    byStage[line.stage] = (byStage[line.stage] || 0) + line.units;
    units += line.units;
  }
  const sort = ((MOVE_SORTS as readonly string[]).includes(raw.sort || "") ? raw.sort : "seq") as (typeof MOVE_SORTS)[number];
  const dir = raw.dir === "desc" ? "desc" : "asc";
  const matched = inScope.filter((line) => {
    if (offer && line.offer !== offer) return false;
    if (stage && line.stage !== stage) return false;
    if (shop && line.fromCode !== shop && line.toCode !== shop) return false;
    if (!q) return true;
    return `${line.design} ${line.name} ${line.barcode} ${line.colour} ${line.size}`.toLowerCase().includes(q);
  });
  const rows = sortLines(matched, sort, dir);
  return {
    error: "",
    refreshed: pack.refreshed,
    audit: pack.audit,
    auditChecks: pack.auditChecks,
    auditIssues: pack.auditIssues,
    auditNotes: pack.auditNotes,
    dropped: pack.dropped,
    stage,
    shop,
    q,
    lines: inScope.length,
    units,
    offer,
    redLines: red.length,
    redUnits: red.reduce((sum, line) => sum + line.units, 0),
    byStage,
    emptySize: pack.emptySize,
    basicsUnmet: pack.basicsUnmet,
    basicsKept: pack.basicsKept,
    value: inScope.reduce((sum, line) => sum + line.value, 0),
    viewValue: rows.reduce((sum, line) => sum + line.value, 0),
    viewUnits: rows.reduce((sum, line) => sum + line.units, 0),
    sort,
    dir,
    shops: [...shops.entries()].map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name)),
    totals: pack.totals,
    floors: pack.shops,
    gapBuy: pack.gapBuy,
    gapShort: pack.gapShort,
    gaps: pack.gaps,
    rows,
  };
}

/** What the filters of a view are called, for the work-order file: a filtered file must say that it is not the whole plan. */
export function moveScope(data: MovesPack): { partial: boolean; label: string; file: string } {
  const bits: string[] = [];
  if (data.stage) bits.push(MOVE_STAGE_GUIDE[data.stage as keyof typeof MOVE_STAGE_GUIDE]?.n || data.stage);
  if (data.shop) bits.push(data.shops.find((place) => place.code === data.shop)?.name || data.shop);
  if (data.q) bits.push(`"${data.q}"`);
  if (data.offer && data.offer !== "red") bits.push(MOVE_OFFER_LABEL[data.offer]);
  const partial = data.rows.length < data.lines;
  const red = data.offer === "red";
  const whole = red ? "RED TABLE (E-COMMERCE)" : "FULL RETAIL PLAN";
  return { partial, label: partial ? `PARTIAL${red ? " RED TABLE" : ""}: ${bits.join(" · ") || "filtered"}` : whole, file: `${red ? "REDTABLE_" : ""}${partial ? "PARTIAL" : "FULL"}` };
}

/**
 * The work order as rows for a CSV or Excel file: the lines in view, each carrying a Scope column, so a filtered file
 * (one shop's pick list) can never be mistaken for the whole plan. The cost column is written only for people who may
 * see cost.
 */
export function moveSheet(data: MovesPack, cost: boolean): unknown[][] {
  const scope = moveScope(data).label;
  const head = ["Scope", "Seq", "Stage", "FromCode", "From", "DaysAtSource", "ToCode", "To", "Design", "Description", "Category", "Colour", "Size", "Barcode", "Units", ...(cost ? ["ValueCostPKR"] : []), "Offer", "Channel", "Why", "Note"];
  return [head, ...data.rows.map((m) => [
    scope, m.seq, MOVE_STAGE_GUIDE[m.stage as keyof typeof MOVE_STAGE_GUIDE]?.n || m.stage, m.fromCode, m.from, m.days ?? "", m.toCode, m.to,
    m.design, m.name, m.category, m.colour, m.size, m.barcode, m.units, ...(cost ? [m.value] : []), MOVE_OFFER_LABEL[m.offer] || m.offer, m.offer === "red" ? "E-commerce" : "Retail", m.why, m.note || (m.star ? "EMPTY SIZE" : ""),
  ])];
}
