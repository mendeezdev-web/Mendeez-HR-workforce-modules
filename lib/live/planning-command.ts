import { getStockPicture } from "@/lib/live/stock-picture-feed";

const FRESH_MS = 60_000;

type Raw = Record<string, unknown>;
type Cat = {
  category: string;
  cls: string;
  designs: number;
  pieces: number;
  need: number | null;
  cover: number | null;
  gap: number | null;
  central: number;
  shops: number;
  ecom: number;
  onOrder: number;
  fresh: number;
  unsold: number;
  status: string;
  perMonth: number;
};
type Month = { month: string; received: number; sold: number; shops: number; online: number; closing: number; basis: string; gap: boolean };
type Place = { location: string; returned: number; central: number; still: number; sold: number; dead: number };
type Pack = { at: number; data: Raw };
export type CommandPack = {
  error: "";
  generated: string;
  q: string;
  sellable: number;
  cover: number | null;
  perMonth: number;
  excess: number;
  short: number;
  onOrder: number;
  onOrderMonths: number | null;
  oldOrders: number;
  buy: number;
  hold: number;
  over: number;
  unsold: number;
  lostMonth: string;
  lost: number;
  lostFixable: number;
  flowNet: number;
  flowIn: number;
  flowOut: number;
  policy: { fashion: number; basics: number; accessories: number; perfume: number };
  classes: { sellable: number; exhausted: number; waiting: number; waitingDesigns: number; packaging: number; bGrade: number; defect: number; samples: number; consignment: number };
  closed: { returned: number; still: number; dead: number };
  buyNames: string[]; // first 8 for the screen; the screen says "and N more"
  overNames: string[];
  buyAll: string[]; // every category below its cover, for the assistant
  overAll: string[]; // every category over policy, for the assistant
  gapNote: string;
  months: Month[];
  places: Place[];
  rows: Cat[];
};
export type CommandFail = { error: string };
let cache: Pack | null = null;

function text(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.includes("@") ? "" : raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function dec(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
}

function bag(value: unknown) {
  return value && typeof value === "object" ? value as Raw : {};
}

async function load(): Promise<Raw | null> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache.data;
  try {
    const data = (await getStockPicture()) as unknown as Raw;
    cache = { at: Date.now(), data };
    return data;
  } catch {
    return null;
  }
}

export async function getStockCommand(raw: { q?: string }): Promise<CommandPack | CommandFail> {
  const data = await load();
  if (!data) return { error: "The stock picture could not be read." };
  const summary = bag(data.summary);
  const lost = bag(summary.lost_last_month);
  const flow3 = bag(summary.flow_3m);
  const closed = bag(summary.closed_cohort);
  const buckets = bag(data.buckets);
  const exhausted = bag(bag(data.exhausted).totals);
  const firm = bag(exhausted.firm);
  const confirmed = bag(exhausted.confirmed);
  const policy = bag(data.cover_policy);
  const q = text(raw.q, 40).toLowerCase();
  const categories = (Array.isArray(data.categories) ? data.categories as Raw[] : []).map((row) => ({
    category: text(row.cat, 40),
    cls: text(row.cls, 20),
    designs: num(row.designs),
    pieces: num(row.units),
    need: row.need == null ? null : num(row.need),
    cover: dec(row.cover_now),
    gap: row.gap == null ? null : num(row.gap),
    central: num(row.central),
    shops: num(row.shops),
    ecom: num(row.ecom),
    onOrder: num(row.on_order),
    fresh: num(row.new45),
    unsold: num(row.dead_units),
    status: text(row.status, 20),
    perMonth: num(row.per_mo),
  })).sort((a, b) => (b.gap ?? 0) - (a.gap ?? 0) || b.pieces - a.pieces);
  const rows = q ? categories.filter((row) => row.category.toLowerCase().includes(q)) : categories;
  const months = (Array.isArray(bag(data.flow).months) ? bag(data.flow).months as Raw[] : []).map((row) => ({
    month: text(row.month, 7),
    received: num(row.received_units),
    sold: num(row.sold_units),
    shops: num(row.sold_retail_units),
    online: num(row.sold_ecom_units),
    closing: num(row.closing_units),
    basis: text(row.closing_basis, 20),
    gap: row.ecom_gap === true,
  }));
  const places = (Array.isArray(bag(data.cohort).by_location) ? bag(data.cohort).by_location as Raw[] : []).map((row) => ({
    location: text(row.location, 40),
    returned: num(row.returned),
    central: num(row.to_central),
    still: num(row.still_here),
    sold: num(row.sold_through),
    dead: num(row.dead_units),
  }));
  const units = (key: string) => num(bag(buckets[key]).units);
  const gap = Array.isArray(data.data_gaps) ? bag((data.data_gaps as Raw[])[0]) : {};
  const gapMonths = Array.isArray(gap.months) ? (gap.months as Raw[]).map((row) => text(row.month, 7)).filter(Boolean) : [];
  return {
    error: "",
    generated: text(data.generated, 20),
    q,
    sellable: num(summary.sellable_ex_confirmed_units),
    cover: dec(summary.cover_mo),
    perMonth: num(summary.per_mo),
    excess: num(summary.excess_units),
    short: num(summary.short_units),
    onOrder: num(summary.on_order_units),
    onOrderMonths: dec(summary.on_order_months),
    oldOrders: num(summary.on_order_unconfirmed_old_units),
    buy: num(summary.buy),
    hold: num(summary.hold),
    over: num(summary.over),
    unsold: num(summary.dead_units),
    lostMonth: text(lost.month, 7),
    lost: num(lost.units),
    lostFixable: num(lost.fixable_units),
    flowNet: num(flow3.net_units),
    flowIn: num(flow3.received_units),
    flowOut: num(flow3.sold_units),
    policy: {
      fashion: num(policy.fashion),
      basics: num(policy.basics),
      accessories: num(policy.accessories),
      perfume: num(policy.perfume),
    },
    classes: {
      sellable: num(summary.sellable_ex_confirmed_units),
      exhausted: num(confirmed.units),
      waiting: num(firm.units),
      waitingDesigns: num(firm.designs),
      packaging: units("packaging"),
      bGrade: units("b_grade"),
      defect: units("defect_bin"),
      samples: units("samples"),
      consignment: units("consignment"),
    },
    closed: { returned: num(closed.returned), still: num(closed.still_here), dead: num(closed.dead_units) },
    buyNames: categories.filter((row) => row.status === "BUY").slice(0, 8).map((row) => row.category),
    overNames: categories.filter((row) => row.status === "OVER").slice(0, 8).map((row) => row.category),
    buyAll: categories.filter((row) => row.status === "BUY").map((row) => row.category),
    overAll: categories.filter((row) => row.status === "OVER").map((row) => row.category),
    gapNote: gapMonths.length ? gapMonths.join(", ") : "",
    months,
    places,
    rows,
  };
}
