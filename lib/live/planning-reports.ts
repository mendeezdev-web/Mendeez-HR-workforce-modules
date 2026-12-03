import { getMoveFeed } from "@/lib/live/planning-move-feed";

const LANES = 12;
const DEAD = 12;

type Raw = Record<string, unknown>;

export type Tile = { label: string; value: number; kind: "pcs" | "rs" | "pct"; note: string };
export type Ceiling = {
  loc: string;
  name: string;
  onHand: number;
  capacity: number;
  over: number;
  residual: number;
  room: number;
  inTransit: number;
  pullBack: number;
  pullFirst: number;
  send: number;
  basics: number;
};
export type Lane = { from: string; to: string; type: string; pieces: number; unlocked: number; recovered: number };
export type Dead = { brand: string; category: string; designs: number; units: number; value: number };

type Pack = {
  refreshed: string;
  tiles: Tile[];
  ceilings: Ceiling[];
  held: string[];
  lanes: Lane[];
  laneCount: number;
  lanePieces: number;
  laneUnlocked: number;
  laneRecovered: number;
  lanesShown: number;
  dead: Dead[];
  deadDesigns: number;
  deadUnits: number;
  deadValue: number;
};

export type ReportPack = Pack & { error: "" };
export type ReportFail = { error: string };

const int = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function text(value: unknown, max = 120) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!raw || raw.includes("@")) return "";
  return raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function rows(value: unknown) {
  return Array.isArray(value) ? (value as Raw[]) : [];
}

const LABEL: Record<string, string> = { "00100020001": "Central warehouse", "00100010019": "E-commerce" };

function name(list: Map<string, string>, loc: string) {
  if (LABEL[loc]) return LABEL[loc];
  const found = list.get(loc);
  if (found) return found;
  return loc || "?";
}

async function load(): Promise<Pack | null> {
  try {
    const data = await getMoveFeed() as unknown as Raw;
    const totals = (data.totals || {}) as Raw;
    const locations = new Map<string, string>();
    for (const [loc, value] of Object.entries((data.locations || {}) as Record<string, Raw>)) {
      const label = text(value.name, 60);
      if (label) locations.set(loc, label);
    }

    const tiles: Tile[] = [
      {
        label: "Pieces on hand",
        value: num(totals.on_hand_units),
        kind: "pcs",
        note: `${int.format(num(totals.on_hand_floor))} on shop floors, ${int.format(num(totals.on_hand_warehouse))} in the warehouse, ${int.format(num(totals.on_hand_factory))} at the factory`,
      },
      {
        label: "Dead stock value",
        value: num(totals.dead_stock_value_pkr),
        kind: "rs",
        note: `${int.format(num(totals.dead_stock_units))} pieces in ${int.format(num(totals.dead_stock_designs))} designs`,
      },
      {
        label: "Money stuck in markdowns",
        value: num(totals.markdown_stuck_cost_pkr),
        kind: "rs",
        note: `${int.format(num(totals.markdown_candidates))} candidates, ${int.format(num(totals.markdown_units))} pieces`,
      },
      {
        label: "Clearance can recover",
        value: num(totals.clearance_recover_50_pkr),
        kind: "rs",
        note: `${int.format(num(totals.clearance_designs))} designs, ${int.format(num(totals.clearance_units))} pieces at half price`,
      },
      {
        label: "Transfers unlock",
        value: num(totals.transfer_value_unlocked_pkr),
        kind: "rs",
        note: `${int.format(num(totals.transfer_recs))} moves, Rs ${int.format(num(totals.trapped_sales_pkr_30d))} of sales trapped at the wrong shop`,
      },
      {
        label: "Production on order",
        value: num(totals.pcs_on_order),
        kind: "pcs",
        note: `${int.format(num(totals.suggested_production_pcs))} pieces suggested for ${int.format(num(totals.designs_to_produce))} designs`,
      },
      {
        label: "Gross profit, 12 months",
        value: num(totals.gross_profit_12mo_pkr),
        kind: "rs",
        note: `Blended margin ${Number(totals.blended_margin_pct) || 0}% on ${int.format(num(totals.revenue_12mo_pkr))} sold`,
      },
    ];

    const refill = new Map<string, Raw>();
    for (const row of rows(data.shop_refill)) {
      const loc = text(row.loc, 20);
      if (loc) refill.set(loc, row);
    }
    const ceilings: Ceiling[] = rows(data.shop_overcap)
      .map((row) => {
        const loc = text(row.loc, 20);
        const fill = refill.get(loc) || {};
        return {
          loc,
          name: text(row.name, 60) || name(locations, loc),
          onHand: num(row.on_hand),
          capacity: num(row.capacity),
          over: num(row.over_by),
          residual: num(row.residual_over),
          room: num(fill.room),
          inTransit: num(fill.in_transit_units),
          pullBack: num(row.pull_back_units),
          pullFirst: num(fill.pull_first_units),
          send: num(fill.send_units),
          basics: num(fill.basics_units),
        };
      })
      .sort((a, b) => b.over - a.over);

    const held = rows(data.plan_ceiling_fit).map((line) => text(line, 160)).filter(Boolean);

    const lanes = new Map<string, Lane>();
    let laneCount = 0;
    let lanePieces = 0;
    for (const row of rows(data.transfer_recs)) {
      const from = text(row.from_loc, 20);
      const to = text(row.to_loc, 20);
      if (!from || !to) continue;
      const key = `${from}|${to}`;
      const seen = lanes.get(key);
      const pieces = num(row.transfer_units);
      const unlocked = num(row.value_unlocked_pkr);
      laneCount += 1;
      lanePieces += pieces;
      if (seen) {
        seen.pieces += pieces;
        seen.unlocked += unlocked;
        seen.recovered += num(row.recovered_sales_pkr);
        if (unlocked > 0) seen.type = text(row.move_type, 20) || seen.type;
      } else {
        lanes.set(key, {
          from: name(locations, from),
          to: name(locations, to),
          type: text(row.move_type, 20),
          pieces,
          unlocked,
          recovered: num(row.recovered_sales_pkr),
        });
      }
    }
    const sortedLanes = [...lanes.values()].sort((a, b) => b.unlocked - a.unlocked);

    const dead = new Map<string, Dead>();
    let deadDesigns = 0;
    let deadUnits = 0;
    let deadValue = 0;
    for (const row of rows(data.dead_stock)) {
      const brand = text(row.cobrand, 40) || "Unbranded";
      const category = text(row.category, 40) || "Other";
      const key = `${brand}|${category}`;
      const units = num(row.units);
      const value = num(row.value_pkr);
      deadDesigns += 1;
      deadUnits += units;
      deadValue += value;
      const seen = dead.get(key);
      if (seen) {
        seen.designs += 1;
        seen.units += units;
        seen.value += value;
      } else {
        dead.set(key, { brand, category, designs: 1, units, value });
      }
    }

    return {
      refreshed: text(data.refreshed_at, 20),
      tiles,
      ceilings,
      held,
      lanes: sortedLanes.slice(0, LANES),
      laneCount,
      lanePieces,
      laneUnlocked: sortedLanes.reduce((sum, lane) => sum + lane.unlocked, 0),
      laneRecovered: sortedLanes.reduce((sum, lane) => sum + lane.recovered, 0),
      lanesShown: sortedLanes.length,
      dead: [...dead.values()].sort((a, b) => b.value - a.value).slice(0, DEAD),
      deadDesigns,
      deadUnits,
      deadValue,
    };
  } catch {
    return null;
  }
}

export async function getPlanningReports(): Promise<ReportPack | ReportFail> {
  const pack = await load();
  if (!pack) return { error: "The planning report could not be read." };
  if (!pack.tiles.length) return { error: "The planning report has no totals in it yet." };
  return { error: "", ...pack };
}
