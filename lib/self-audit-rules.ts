// The daily stock count rules: a port of finance-dashboard/api/_lib/selfaudit.js (the calendar, the plan, the
// comparison with the system, the category blocks and the submit / recount steps). Pure: no reads, no writes.
// lib/live/self-audit-count.ts loads the records and calls these; lib/actions/self-audit.ts saves the result.
//
// NOT PORTED YET: the reason + photo step ("explain"), the GTech adjustment settle, and the vision check.
import type { AuditCard } from "@/lib/live/self-audit-feed";

export const MIX_UP = "mix_up";

export type Reason = { key: string; label: string };
export type CalendarArea = { key: string; label: string; cats: string[]; split?: { cat: string; of: number; part: number } };
export type Rules = {
  start_date: string;
  cards_per_day: number;
  block_slack: number;
  mixup_recount_pieces: number;
  block_tolerance_cap: number;
  mixup_value_cap_pkr: number;
  working_days: number[];
  holidays: string[];
  deadline: string;
  deadline_friday: string;
  size_check_pct: number;
  a_class_per_day: number;
  a_class_top_pct: number;
  new_arrival_days: number;
  new_arrivals_per_day: number;
  tolerance: { min_system: number; pieces: number };
  repeat_found_days: number;
  unresolved_after_days: number;
  continuous_rounds: boolean;
  photo_code: boolean;
  exclude_categories: string[];
  category_order: string[];
  reasons: Reason[];
  calendar: CalendarArea[];
  calendar_start: string;
};

const DEFAULTS: Rules = {
  start_date: "2026-10-05", cards_per_day: 25, block_slack: 8, mixup_recount_pieces: 3, block_tolerance_cap: 2, mixup_value_cap_pkr: 1500,
  working_days: [1, 2, 3, 4, 5], holidays: [], deadline: "16:00", deadline_friday: "20:00",
  size_check_pct: 10, a_class_per_day: 2, a_class_top_pct: 20, new_arrival_days: 14, new_arrivals_per_day: 3,
  tolerance: { min_system: 20, pieces: 1 }, repeat_found_days: 90, unresolved_after_days: 7, continuous_rounds: true, photo_code: true,
  exclude_categories: [], category_order: [], reasons: [], calendar: [], calendar_start: "",
};

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** The shop-wide rules from the saved config, with the same defaults the finance dashboard uses. */
export function rulesFrom(raw: Record<string, unknown>): Rules {
  const tol = raw.tolerance && typeof raw.tolerance === "object" ? (raw.tolerance as Partial<Rules["tolerance"]>) : {};
  const working = Array.isArray(raw.working_days) && raw.working_days.length ? raw.working_days.map(Number) : DEFAULTS.working_days;
  return {
    ...DEFAULTS,
    ...(raw as Partial<Rules>),
    working_days: working,
    holidays: strings(raw.holidays),
    exclude_categories: strings(raw.exclude_categories),
    category_order: strings(raw.category_order),
    reasons: Array.isArray(raw.reasons) ? (raw.reasons as Reason[]) : [],
    calendar: Array.isArray(raw.calendar) ? (raw.calendar as CalendarArea[]) : [],
    calendar_start: typeof raw.calendar_start === "string" ? raw.calendar_start : "",
    tolerance: { ...DEFAULTS.tolerance, ...tol },
  };
}

// ---- records (the shapes the finance dashboard wrote, kept as they were) ----
export type PlanEntry = { id: string; kind: string; sizes_required: boolean; var_id: string | null; sizes: { bc: string; size: string }[] };
export type SizeRow = { bc: string; size: string; expected: number; counted: number };
export type Compared = { expected: number; counted: number; diff: number; status: string; sizes: SizeRow[] | null };
export type Result = Compared & {
  final: string | null;
  var_id: string | null;
  sold_today: number;
  out_today: number;
  in_today: number;
  kind: string;
  cat: string | null;
  cost: number;
  recount: (Compared & { at: string }) | null;
  block?: string;
  var_diff?: number;
};
export type BlockJudge = {
  cat: string;
  cards: number;
  ids: string[];
  system: number;
  counted: number;
  net: number;
  value_net: number;
  tol: number;
  off: string[];
  status: string;
  phase: string;
  mix_ups: { id: string; diff: number }[];
  recount: string[];
  variances: Record<string, number>;
};
export type Day = {
  date: string;
  store: string;
  status: string;
  code: string | null;
  round_no: number | null;
  created_at: string;
  created_by: string;
  started_at: string | null;
  submitted_at: string | null;
  closed_at: string | null;
  by: string | null;
  by_name: string | null;
  plan: PlanEntry[];
  block: { key: string; label: string } | null;
  counts: Record<string, { n: number; sizes: Record<string, number> | null; at: string }>;
  results: Record<string, Result>;
  pending: string[];
  unexplained: string[];
  blocks?: Record<string, BlockJudge>;
  stock_generated: string | null;
  on_time: boolean | null;
  time_min: number | null;
};
export type Round = {
  no: number;
  started: string;
  order?: string[];
  counted: Record<string, string>;
  completed: string | null;
  mode?: string;
  blocks?: Record<string, { label: string; cats: string[]; ids: string[] }>;
  block_order?: string[];
  blocks_done?: Record<string, string>;
  ended?: string;
};
export type Variance = {
  id: string;
  store: string;
  date: string;
  card: string;
  status: string;
  diff: number;
  expected: number;
  counted: number;
  opened_at: string;
  closed_at?: string;
  closed_how?: string;
  repeat_found?: boolean;
  recount?: { date: string; counted: number; expected: number; diff: number; status: string; sizes: SizeRow[] | null } | null;
  recount_confirmed?: boolean;
  [key: string]: unknown;
};
export type RoundDoc = { store: string | null; rounds: Round[]; variances: Variance[]; next_var: number; found_history: Record<string, string[]> };

/** The shop's cards as the stock feed gives them, indexed by card id ("design|colour"). */
export type Book = {
  generated: string | null;
  cards: AuditCard[];
  byId: Record<string, AuditCard>;
  sold_today: Record<string, number>;
  out_today: Record<string, number>;
  in_today: Record<string, number>;
};

export function makeBook(feed: {
  generated: string;
  cards: AuditCard[];
  sold_today: Record<string, number>;
  out_today: Record<string, number>;
  in_today: Record<string, number>;
}): Book {
  const byId: Record<string, AuditCard> = {};
  for (const c of feed.cards) byId[c.id] = c;
  return { generated: feed.generated || null, cards: feed.cards, byId, sold_today: feed.sold_today || {}, out_today: feed.out_today || {}, in_today: feed.in_today || {} };
}

// ---- small helpers ----
export const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
export const pktStamp = (at = new Date()) => new Date(at.getTime() + 5 * 3600_000).toISOString().slice(0, 19).replace("T", " ");
export const daysAgo = (date: string, n: number) => new Date(Date.parse(date + "T00:00:00Z") - n * 864e5).toISOString().slice(0, 10);
export const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);
const lc = (s: string) => String(s || "").trim().toLowerCase();

export function weekday(date: string) {
  const d = new Date(date + "T00:00:00Z").getUTCDay();
  return d === 0 ? 7 : d;
}
/** The count's cut-off for a date (Friday has its own, later one). "HH:MM". */
export function deadlineFor(date: string, r: Rules) {
  return weekday(date.slice(0, 10)) === 5 && r.deadline_friday ? r.deadline_friday : r.deadline;
}
export function isWorkingDay(date: string, r: Rules) {
  return date >= r.start_date && r.working_days.includes(weekday(date)) && !r.holidays.includes(date);
}

/** Deterministic randomness: the same shop and day always give the same picks, so a reload never reshuffles them. */
export function seeded(str: string) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = (h >>> 0) || 1;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function dayCode(store: string, date: string) {
  const r = seeded(store + "|" + date + "|code");
  return String(1000 + Math.floor(r() * 9000));
}
function pick<T>(rng: () => number, arr: T[], n: number): T[] {
  const a = arr.slice();
  const out: T[] = [];
  while (a.length && out.length < n) out.push(a.splice(Math.floor(rng() * a.length), 1)[0]);
  return out;
}
function push<T>(map: Record<string, T[]>, key: string, value: T) {
  (map[key] = map[key] || []).push(value);
}

export const currentRound = (doc: RoundDoc) => [...doc.rounds].reverse().find((r) => !r.completed) || null;

// ---- the round queue: every card the shop holds, in category order ----
export function roundOrder(cards: AuditCard[], r: Rules): string[] {
  const rank: Record<string, number> = {};
  r.category_order.forEach((c, i) => {
    rank[lc(c)] = i;
  });
  const ex = new Set(r.exclude_categories.map(lc));
  const sizeByCat: Record<string, number> = {};
  for (const c of cards) sizeByCat[c.category] = (sizeByCat[c.category] || 0) + (Number(c.total) || 0);
  const key = (c: AuditCard) => {
    const k = rank[lc(c.category)];
    return k === undefined ? 1000 + Math.max(0, 100000 - (sizeByCat[c.category] || 0)) : k;
  };
  return cards
    .filter((c) => !ex.has(lc(c.category)))
    .sort((a, b) => key(a) - key(b) || a.design.localeCompare(b.design) || a.colour.localeCompare(b.colour))
    .map((c) => c.id);
}

// ---- category calendar: from calendar_start, each working day counts ONE area ----
export const calendarOn = (r: Rules, date: string) => r.calendar.length > 0 && !!r.calendar_start && date >= r.calendar_start;
const byDesignColour = (a: AuditCard, b: AuditCard) => a.design.localeCompare(b.design) || a.colour.localeCompare(b.colour);

/** A category's cards split into `of` parts of whole designs; returns the ids of part `part` (1-based). */
export function splitPart(list: AuditCard[], part: number, of: number): string[] {
  const sorted = list.slice().sort(byDesignColour);
  const total = sorted.length;
  if (!total || of <= 1) return sorted.map((c) => c.id);
  const designs: { design: string; ids: string[] }[] = [];
  for (const c of sorted) {
    let d = designs[designs.length - 1];
    if (!d || d.design !== c.design) {
      d = { design: c.design, ids: [] };
      designs.push(d);
    }
    d.ids.push(c.id);
  }
  const out: string[] = [];
  let before = 0;
  for (const d of designs) {
    const k = Math.min(of - 1, Math.floor((before + d.ids.length / 2) / (total / of)));
    if (k === part - 1) out.push(...d.ids);
    before += d.ids.length;
  }
  return out;
}

export function calendarBlocks(cards: AuditCard[], r: Rules) {
  const ex = new Set(r.exclude_categories.map(lc));
  const list = cards.filter((c) => !ex.has(lc(c.category)));
  const byCat: Record<string, AuditCard[]> = {};
  for (const c of list) push(byCat, lc(c.category), c);
  const taken = new Set<string>();
  const blocks = r.calendar.map((e) => {
    const ids: string[] = [];
    const put = (id: string) => {
      if (!taken.has(id)) {
        taken.add(id);
        ids.push(id);
      }
    };
    for (const cat of e.cats || []) {
      const arr = byCat[lc(cat)] || [];
      if (e.split && lc(e.split.cat) === lc(cat)) {
        const of = Math.max(1, Number(e.split.of) || 1);
        splitPart(arr, Math.min(of, Math.max(1, Number(e.split.part) || 1)), of).forEach(put);
      } else {
        arr.slice().sort(byDesignColour).forEach((c) => put(c.id));
      }
    }
    return { key: e.key, label: e.label, cats: (e.cats || []).slice(), ids };
  });
  // every card the calendar did not place goes to the lightest area, biggest category first
  const left: Record<string, AuditCard[]> = {};
  for (const c of list) if (!taken.has(c.id)) push(left, lc(c.category), c);
  for (const k of Object.keys(left).sort((a, b) => left[b].length - left[a].length)) {
    const live = blocks.filter((b) => b.ids.length);
    const pool = live.length ? live : blocks;
    if (!pool.length) break;
    const t = pool.reduce((m, b) => (b.ids.length < m.ids.length ? b : m), pool[0]);
    t.ids.push(...left[k].slice().sort(byDesignColour).map((c) => c.id));
    if (!t.cats.some((x) => lc(x) === k)) t.cats.push(left[k][0].category);
  }
  return blocks.filter((b) => b.ids.length);
}

function newCalendarRound(store: string, cards: AuditCard[], r: Rules, date: string, no: number): Round {
  const blocks = calendarBlocks(cards, r);
  const rng = seeded(store + "|calendar|" + no);
  const keys = blocks.map((b) => b.key);
  for (let i = keys.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [keys[i], keys[j]] = [keys[j], keys[i]];
  }
  const map: Record<string, { label: string; cats: string[]; ids: string[] }> = {};
  for (const b of blocks) map[b.key] = { label: b.label, cats: b.cats, ids: b.ids };
  return { no, started: date, mode: "calendar", blocks: map, block_order: keys, blocks_done: {}, order: keys.flatMap((k) => map[k].ids), counted: {}, completed: null };
}

export function todayBlock(r: Round | null): string | null {
  return r && r.block_order ? r.block_order.find((k) => !(r.blocks_done || {})[k]) || null : null;
}

/** Opens the first round, adds cards that appeared since it started, and completes a round when nothing is left. */
export function ensureRound(doc: RoundDoc, cards: Book, r: Rules, date: string): Round {
  const store = doc.store || "";
  const maxNo = doc.rounds.reduce((m, x) => Math.max(m, Number(x.no) || 0), 0);
  let cur = currentRound(doc);
  if (calendarOn(r, date)) {
    if (cur && !cur.blocks) {
      cur.completed = date;
      cur.ended = "switched to the category calendar";
      cur = null;
    }
    if (!cur) {
      const n = newCalendarRound(store, cards.cards, r, date, maxNo + 1);
      doc.rounds.push(n);
      return n;
    }
    const order = cur.block_order || [];
    const done = cur.blocks_done || {};
    if (order.every((k) => done[k])) {
      cur.completed = date;
      if (r.continuous_rounds) {
        const n = newCalendarRound(store, cards.cards, r, date, cur.no + 1);
        doc.rounds.push(n);
        return n;
      }
    }
    return cur;
  }
  if (!cur) {
    const n: Round = { no: doc.rounds.length + 1, started: date, order: roundOrder(cards.cards, r), counted: {}, completed: null };
    doc.rounds.push(n);
    return n;
  }
  const order = cur.order || [];
  const inOrder = new Set(order);
  for (const id of roundOrder(cards.cards, r)) {
    if (!inOrder.has(id)) {
      order.push(id);
      inOrder.add(id);
    }
  }
  cur.order = order;
  const open: Round = cur;
  const remaining = order.filter((id) => !open.counted[id] && cards.byId[id]);
  if (!remaining.length && Object.keys(open.counted).length) {
    open.completed = date;
    if (r.continuous_rounds) {
      const n: Round = { no: open.no + 1, started: date, order: roundOrder(cards.cards, r), counted: {}, completed: null };
      doc.rounds.push(n);
      return n;
    }
  }
  return open;
}

// ---- the day's plan ----
export function buildPlan(p: { store: string; date: string; cards: Book; doc: RoundDoc; rules: Rules; arrivals: Set<string> }) {
  const { store, date, cards, doc, rules: r, arrivals } = p;
  const round = ensureRound(doc, cards, r, date);
  const rng = seeded(store + "|" + date + "|" + round.no);
  const plan: PlanEntry[] = [];
  const used = new Set<string>();
  const add = (id: string, kind: string, sizesRequired: boolean, varId: string | null = null) => {
    const c = cards.byId[id];
    if (!c || used.has(id)) return;
    used.add(id);
    plan.push({ id, kind, sizes_required: sizesRequired, var_id: varId, sizes: c.sizes.map((s) => ({ bc: s.bc, size: s.size })) });
  };
  // 1) yesterday's variances come back as automatic recounts (by size, blind)
  for (const v of doc.variances) if (v.status === "open" && !v.recount && v.date < date && cards.byId[v.card]) add(v.card, "recount", true, v.id);
  const order = round.order || [];

  if (round.blocks) {
    // calendar day: today's area plus the surprise checks
    const key = todayBlock(round);
    const blk = key && round.blocks ? round.blocks[key] : null;
    if (blk) {
      // cards of today's categories that no area of this round holds yet join today
      const held = new Set(Object.values(round.blocks).flatMap((b) => b.ids));
      const cats = new Set(blk.cats.map(lc));
      const onCal = new Set<string>();
      for (const e of r.calendar) for (const c of e.cats || []) onCal.add(lc(c));
      const ex = new Set(r.exclude_categories.map(lc));
      const join = cards.cards
        .filter((c) => !held.has(c.id) && !ex.has(lc(c.category)) && (cats.has(lc(c.category)) || !onCal.has(lc(c.category))))
        .sort(byDesignColour);
      for (const c of join) {
        blk.ids.push(c.id);
        order.push(c.id);
      }
      round.order = order;
    }
    const inBlock = new Set(blk ? blk.ids : []);
    const candidates = order.filter((id) => !round.counted[id] && cards.byId[id] && !used.has(id) && !inBlock.has(id));
    const fresh = candidates.filter((id) => arrivals.has(cards.byId[id].design.trim()));
    for (const id of fresh.slice(0, r.new_arrivals_per_day)) add(id, "new", false);
    // top sellers from any category: the check between an area's turns
    const bySales = cards.cards
      .filter((c) => !used.has(c.id) && !inBlock.has(c.id) && Number(c.s90) > 0)
      .sort((a, b) => Number(b.s90) - Number(a.s90))
      .map((c) => c.id);
    const top = bySales.slice(0, Math.max(1, Math.ceil(bySales.length * (r.a_class_top_pct / 100))));
    for (const id of pick(rng, top, r.a_class_per_day)) add(id, "a_class", true);
    if (blk) for (const id of blk.ids) add(id, "round", false);
    const ordinary = plan.filter((x) => x.kind === "round" || x.kind === "new");
    for (const x of pick(rng, ordinary, Math.round(ordinary.length * (r.size_check_pct / 100)))) x.sizes_required = true;
    return { plan, round_no: round.no, code: r.photo_code ? dayCode(store, date) : null, block: blk && key ? { key, label: blk.label } : null };
  }

  const candidates = order.filter((id) => !round.counted[id] && cards.byId[id] && !used.has(id));
  // 2) new arrivals first (a wrong receipt is cheapest to fix in its first fortnight)
  const fresh = candidates.filter((id) => arrivals.has(cards.byId[id].design.trim()));
  for (const id of fresh.slice(0, r.new_arrivals_per_day)) add(id, "new", false);
  // 3) A-class cards: top sellers by 90-day units, sizes required
  const bySales = candidates.filter((id) => !used.has(id) && Number(cards.byId[id].s90) > 0).sort((a, b) => Number(cards.byId[b].s90) - Number(cards.byId[a].s90));
  const top = bySales.slice(0, Math.max(1, Math.ceil(bySales.length * (r.a_class_top_pct / 100))));
  for (const id of pick(rng, top, r.a_class_per_day)) add(id, "a_class", true);
  // 4) fill from the queue in category blocks: whole designs, and a whole category when it fits the room plus the slack
  const room = () => r.cards_per_day - plan.length;
  const slack = r.block_slack == null ? 8 : Number(r.block_slack) || 0;
  const groups: { cat: string; designs: { design: string; ids: string[] }[] }[] = [];
  for (const id of candidates) {
    if (used.has(id)) continue;
    const c = cards.byId[id];
    let g = groups[groups.length - 1];
    if (!g || g.cat !== c.category) {
      g = { cat: c.category, designs: [] };
      groups.push(g);
    }
    let d = g.designs[g.designs.length - 1];
    if (!d || d.design !== c.design) {
      d = { design: c.design, ids: [] };
      g.designs.push(d);
    }
    d.ids.push(id);
  }
  outer: for (const g of groups) {
    if (room() <= 0) break;
    const size = g.designs.reduce((a, d) => a + d.ids.length, 0);
    if (size <= room() + slack) {
      for (const d of g.designs) for (const id of d.ids) add(id, "round", false);
      continue;
    }
    for (const d of g.designs) {
      if (room() <= 0) break outer;
      for (const id of d.ids) add(id, "round", false);
    }
  }
  // 5) a share of the ordinary cards need sizes at the first count
  const ordinary = plan.filter((x) => x.kind === "round" || x.kind === "new");
  for (const x of pick(rng, ordinary, Math.round(ordinary.length * (r.size_check_pct / 100)))) x.sizes_required = true;
  return { plan, round_no: round.no, code: r.photo_code ? dayCode(store, date) : null, block: null };
}

// ---- comparing a count with the system ----
export function compareCard(card: AuditCard | null, n: number | null, sizes: Record<string, number> | null, r: Rules, planSizes: { bc: string; size: string }[]): Compared {
  const expected = card ? Number(card.total) || 0 : 0;
  const tol = card && expected >= r.tolerance.min_system ? r.tolerance.pieces : 0;
  let sizeRows: SizeRow[] | null = null;
  let total: number | null = n;
  if (sizes) {
    const list = card ? card.sizes.map((s) => ({ bc: s.bc, size: s.size, qty: Number(s.qty) || 0 })) : planSizes.map((s) => ({ bc: s.bc, size: s.size, qty: 0 }));
    sizeRows = list.map((s) => ({ bc: s.bc, size: s.size, expected: s.qty, counted: Math.max(0, Math.round(num(sizes[s.bc]) || 0)) }));
    total = sizeRows.reduce((a, s) => a + s.counted, 0);
  }
  const counted = Math.max(0, Math.round(Number(total) || 0));
  const diff = counted - expected;
  let status = diff === 0 ? "match" : Math.abs(diff) <= tol ? "tolerance" : "off";
  if (status !== "off" && sizeRows && sizeRows.some((s) => s.counted !== s.expected)) status = "size_mix";
  return { expected, counted, diff, status, sizes: sizeRows };
}
export const matched = (st: string) => st === "match" || st === "tolerance" || st === "size_mix";
const sumFor = (map: Record<string, number>, card: AuditCard | null) => (card ? card.sizes.reduce((a, z) => a + (Number(map[z.bc]) || 0), 0) : 0);
export const soldToday = (b: Book, card: AuditCard | null) => sumFor(b.sold_today, card);
export const outToday = (b: Book, card: AuditCard | null) => sumFor(b.out_today, card);
export const inToday = (b: Book, card: AuditCard | null) => sumFor(b.in_today, card);

// ---- category blocks: the day's cards are judged per category, not one by one ----
export function judgeBlocks(day: Day, cards: Book, r: Rules): Record<string, BlockJudge> {
  const cap = r.block_tolerance_cap == null ? 2 : Number(r.block_tolerance_cap);
  const big = r.mixup_recount_pieces == null ? 3 : Number(r.mixup_recount_pieces);
  const vcap = r.mixup_value_cap_pkr == null ? 1500 : Number(r.mixup_value_cap_pkr);
  const groups: Record<string, { id: string; r: Result; cost: number }[]> = {};
  for (const p of day.plan) {
    if (p.kind === "recount") continue;
    const res = day.results[p.id];
    if (!res) continue;
    const c = cards.byId[p.id] || null;
    const cat = res.cat || (c ? c.category : "") || "?|" + p.id;
    push(groups, cat, { id: p.id, r: res, cost: res.cost != null ? Number(res.cost) || 0 : Number(c && c.cost) || 0 });
  }
  const blocks: Record<string, BlockJudge> = {};
  for (const [cat, rows] of Object.entries(groups)) {
    const cur = (x: { r: Result }) => x.r.recount || x.r;
    const tol = Math.min(cap, rows.reduce((a, x) => a + ((Number(x.r.expected) || 0) >= r.tolerance.min_system ? r.tolerance.pieces : 0), 0));
    const offs = rows.filter((x) => !matched(cur(x).status));
    const net = offs.reduce((a, x) => a + (cur(x).diff || 0), 0);
    const value = offs.reduce((a, x) => a + (cur(x).diff || 0) * x.cost, 0);
    const b: BlockJudge = {
      cat,
      cards: rows.length,
      ids: rows.map((x) => x.id),
      system: rows.reduce((a, x) => a + (cur(x).expected || 0), 0),
      counted: rows.reduce((a, x) => a + (cur(x).counted || 0), 0),
      net,
      value_net: Math.round(value),
      tol,
      off: offs.map((x) => x.id),
      status: "ok",
      phase: "submit",
      mix_ups: [],
      recount: [],
      variances: {},
    };
    if (offs.length) {
      const recounted = offs.filter((x) => x.r.recount).length;
      b.phase = recounted === 0 ? "submit" : recounted === offs.length ? "after" : "partial";
      const bigOffs = offs.filter((x) => Math.abs(cur(x).diff) > big);
      const withinTol = Math.abs(net) <= tol && Math.abs(value) <= vcap;
      if (b.phase === "submit" && withinTol && !bigOffs.length) {
        b.status = "mix";
        b.mix_ups = offs.map((x) => ({ id: x.id, diff: cur(x).diff }));
      } else if (b.phase === "submit" || b.phase === "partial") {
        b.status = "recount";
        b.recount = offs.filter((x) => !x.r.recount).map((x) => x.id);
      } else if (withinTol) {
        b.status = "mix";
        b.mix_ups = offs.map((x) => ({ id: x.id, diff: cur(x).diff }));
      } else {
        b.status = "variance";
        const sign = net < 0 ? -1 : 1;
        let left = Math.abs(net);
        for (const x of offs.filter((x) => Math.sign(cur(x).diff) === sign).sort((p, q) => Math.abs(cur(q).diff) - Math.abs(cur(p).diff))) {
          if (left <= 0) break;
          const take = Math.min(left, Math.abs(cur(x).diff));
          b.variances[x.id] = sign * take;
          left -= take;
        }
        b.mix_ups = offs.map((x) => ({ id: x.id, diff: (cur(x).diff || 0) - (b.variances[x.id] || 0) })).filter((m) => m.diff !== 0);
      }
    }
    blocks[cat] = b;
  }
  return blocks;
}

// ---- the actions ----
/** Counts typed in the form: a total per card, or one number per size. null = not typed. */
export type Counts = Record<string, { n: number | null; sizes: Record<string, number | null> | null }>;
export type VarUpdate = { var_id: string; cmp: Compared; date: string; ts: string };
export type Outcome = { ok: true; counted: string[]; varUpdates: VarUpdate[] } | { ok: false; code: string; left?: number };

const elapsedMin = (from: string | null, to: string) =>
  from ? Math.max(0, Math.round((Date.parse(to.replace(" ", "T") + "Z") - Date.parse(String(from).replace(" ", "T") + "Z")) / 60000)) : null;

/** Submit: every card of the plan in one go. Mutates the day. Off cards go to a size recount; the rest close. */
export function applySubmit(day: Day, counts: Counts, book: Book, r: Rules, ts: string, who: { email: string; name: string }): Outcome {
  if (day.status !== "open") return { ok: false, code: day.status === "closed" ? "closed" : "already" };
  const missing: string[] = [];
  const badSizes: string[] = [];
  for (const p of day.plan) {
    const c = counts[p.id];
    if (!c || (c.n === null && !c.sizes)) {
      missing.push(p.id);
      continue;
    }
    if (p.sizes_required && !c.sizes) {
      badSizes.push(p.id);
      continue;
    }
    if (c.sizes) for (const s of p.sizes) if (c.sizes[s.bc] == null) { badSizes.push(p.id); break; }
  }
  if (missing.length) return { ok: false, code: "missing", left: missing.length };
  if (badSizes.length) return { ok: false, code: "sizes", left: badSizes.length };

  day.counts = {};
  day.results = {};
  day.pending = [];
  day.unexplained = [];
  const counted: string[] = [];
  const varUpdates: VarUpdate[] = [];
  for (const p of day.plan) {
    const c = counts[p.id];
    const sizes = c.sizes ? Object.fromEntries(p.sizes.map((s) => [s.bc, Math.max(0, Math.round(c.sizes?.[s.bc] ?? 0))])) : null;
    const card = book.byId[p.id] || null;
    const cmp = compareCard(card, c.n, sizes, r, p.sizes);
    day.counts[p.id] = { n: cmp.counted, sizes, at: ts };
    const res: Result = {
      ...cmp,
      final: null,
      var_id: null,
      sold_today: soldToday(book, card),
      out_today: outToday(book, card),
      in_today: inToday(book, card),
      kind: p.kind,
      cat: card ? card.category : null,
      cost: card ? Number(card.cost) || 0 : 0,
      recount: null,
    };
    if (p.kind === "recount") {
      res.final = matched(cmp.status) ? "recount_found" : "recount_still_off";
      res.var_id = p.var_id;
      varUpdates.push({ var_id: p.var_id || "", cmp, date: day.date, ts });
    } else if (matched(cmp.status)) {
      res.final = cmp.status;
    }
    day.results[p.id] = res;
    counted.push(p.id);
  }
  day.blocks = judgeBlocks(day, book, r);
  for (const b of Object.values(day.blocks)) {
    for (const m of b.mix_ups) {
      const rr = day.results[m.id];
      if (rr) {
        rr.final = MIX_UP;
        rr.block = b.cat;
      }
    }
    for (const id of b.recount) {
      const rr = day.results[id];
      if (rr) {
        rr.final = "pending_recount";
        rr.block = b.cat;
      }
      day.pending.push(id);
    }
  }
  day.submitted_at = ts;
  day.on_time = ts.slice(11, 16) <= deadlineFor(ts.slice(0, 10), r);
  day.stock_generated = book.generated;
  day.time_min = elapsedMin(day.started_at, ts);
  day.by = day.by || who.email;
  day.by_name = day.by_name || who.name;
  day.status = day.pending.length ? "recount" : "closed";
  if (day.status === "closed") day.closed_at = ts;
  return { ok: true, counted, varUpdates };
}

/** Moves the round queue after a submit: counted cards, the finished area, and yesterday's variances. */
export function applyQueue(doc: RoundDoc, day: Day, counted: string[], varUpdates: VarUpdate[], r: Rules) {
  const ts = day.submitted_at || pktStamp();
  const cur = currentRound(doc);
  if (cur) for (const id of counted) if (!cur.counted[id]) cur.counted[id] = day.date;
  if (cur && cur.blocks_done && day.block && day.round_no === cur.no && cur.blocks && cur.blocks[day.block.key] && !cur.blocks_done[day.block.key]) {
    cur.blocks_done[day.block.key] = day.date;
  }
  for (const u of varUpdates) {
    const v = doc.variances.find((x) => x.id === u.var_id);
    if (!v || v.status !== "open") continue;
    const rec = { date: u.date, counted: u.cmp.counted, expected: u.cmp.expected, diff: u.cmp.diff, status: u.cmp.status, sizes: u.cmp.sizes };
    if (matched(u.cmp.status)) {
      v.status = "found";
      v.closed_at = ts;
      v.closed_how = `matched on the next-day recount (${u.cmp.counted} counted, system ${u.cmp.expected})`;
      v.recount = rec;
      const hist = doc.found_history[v.card] || [];
      v.repeat_found = hist.some((h) => dayDiff(h, u.date) <= r.repeat_found_days);
      hist.push(u.date);
      doc.found_history[v.card] = hist;
    } else {
      v.recount = rec;
      v.recount_confirmed = true;
    }
  }
}

/** Recount: the size counts of the cards that were off. Mutates the day. */
export function applyRecount(day: Day, counts: Counts, book: Book, r: Rules, ts: string): Outcome {
  if (day.status !== "recount") return { ok: false, code: day.status === "open" ? "open" : "none" };
  const ids = Object.keys(counts).filter((id) => day.pending.includes(id));
  if (!ids.length) return { ok: false, code: "none" };
  for (const id of ids) {
    const p = day.plan.find((x) => x.id === id);
    const c = counts[id];
    if (!p || !c || !c.sizes) return { ok: false, code: "recount-sizes" };
    for (const s of p.sizes) if (c.sizes[s.bc] == null) return { ok: false, code: "recount-sizes" };
    const sizes = Object.fromEntries(p.sizes.map((s) => [s.bc, Math.max(0, Math.round(c.sizes?.[s.bc] ?? 0))]));
    const cmp = compareCard(book.byId[id] || null, null, sizes, r, p.sizes);
    const res = day.results[id];
    if (!res) continue;
    res.recount = { ...cmp, at: ts };
    res.final = matched(cmp.status) ? "found_on_recount" : "recount_off";
    day.pending = day.pending.filter((x) => x !== id);
  }
  day.blocks = judgeBlocks(day, book, r);
  for (const b of Object.values(day.blocks)) {
    if (b.phase !== "after") continue;
    for (const [vid, vd] of Object.entries(b.variances)) {
      const rr = day.results[vid];
      if (rr && rr.final === "recount_off") {
        rr.final = "variance";
        rr.var_diff = vd;
        rr.block = b.cat;
        if (!day.unexplained.includes(vid)) day.unexplained.push(vid);
      }
    }
    for (const m of b.mix_ups) {
      const rr = day.results[m.id];
      if (rr && rr.final === "recount_off") {
        rr.final = MIX_UP;
        rr.block = b.cat;
      }
    }
  }
  if (!day.pending.length) {
    day.status = day.unexplained.length ? "explain" : "closed";
    if (day.status === "closed") day.closed_at = ts;
  }
  return { ok: true, counted: ids, varUpdates: [] };
}
