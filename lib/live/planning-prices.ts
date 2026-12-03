import { readAppConfig } from "@/lib/live/app-config";
import { getDiscountAssignments, getDiscountLive } from "@/lib/live/discount-feed";
import { getPlanningPlan } from "@/lib/live/planning-plan-feed";
import { getStockExplorer } from "@/lib/live/stock-explorer-feed";

const FRESH_MS = 60_000;
const RETAIL = ["00100010023", "00100010003", "00100010002", "00100010008", "00100010017", "00100010018", "00100010001", "00100010004", "00100010009"];
const ECOM = "00100010019";
const NOT_STOCK = ["00100020005", "00100010007", "00100010006", "00100020003"];
const SHOWS = ["act", "watch", "onpromo", "drift", "all"] as const;

export const PRICE_SHOWS = SHOWS;
export const PRICE_SHOW_LABEL: Record<(typeof SHOWS)[number], string> = {
  act: "Needs a decision",
  watch: "Worth watching",
  onpromo: "On discount now",
  drift: "Till differs from the plan",
  all: "Everything",
};
export const OFFER_LABEL: Record<string, string> = {
  none: "Full price",
  outlet: "Factory outlet",
};

type Raw = Record<string, unknown>;
type Size = { offer: string; share: number };
type Rules = {
  minCover: number;
  noLift: number;
  accelerating: number;
  fresh: number;
  aged: number;
  overstocked: number;
  deep: number;
  selling: number;
  liftSample: number;
  ladder: Size[];
  reject: string;
};
type Row = {
  design: string;
  name: string;
  category: string;
  shops: number;
  behind: number;
  all: number;
  months: number | null;
  shopMonths: number | null;
  age: number;
  sold: number;
  lift: number | null;
  liftNote: string;
  due: number;
  now: string;
  reco: string;
  flag: string;
  why: string;
  planned: string;
  barcodes: number;
  colours: number;
  sizes: number;
};
type Promo = { code: string; name: string; type: string; offer: string; starts: string; ends: string; days: number; stores: number; designs: number; ghost: number; units: number; takeOff: number; deeper: number; outlet: number; inStock: number };
type Action = { kind: string; code: string; offer: string; designs: number; units: number; note: string };
type Loop = { matched: number; toEnter: number; wrong: number; noRecord: number; ghosts: number; days: number | null; applied: boolean; legacy: boolean; saved: string; till: string };
type Pack = { at: number; rules: Rules; rows: Row[]; promos: Promo[]; actions: Action[]; loop: Loop; onDiscount: number; onUnits: number; act: number; wouldChange: number; outletDesigns: number; outletUnits: number; rejects: number; rejectUnits: number; rejectOldest: number; rejectDead: number; quietStores: string[] };
let cache: Pack | null = null;

function clean(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!raw || raw.includes("@") || /\b(?:\+?92|0)3\d{2}[\s-]?\d{7}\b/.test(raw)) return "";
  return raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function whole(value: unknown) {
  return Math.round(num(value));
}

function offerLabel(offer: string) {
  return OFFER_LABEL[offer] || offer || "Full price";
}

function monthsText(value: number | null) {
  if (value == null) return "no sales at all";
  return `${value.toFixed(1)} months`;
}

function rulesOf(raw: Raw): Rules {
  const ladder = (Array.isArray(raw.suggest_ladder) ? raw.suggest_ladder as Raw[] : []).map((item) => ({ offer: clean(item.offer, 12), share: num(item.over_months) }));
  return {
    minCover: num(raw.min_cover_months) || 3,
    noLift: num(raw.no_lift_below) || 1.1,
    accelerating: num(raw.accelerating_above) || 1.5,
    fresh: num(raw.fresh_days) || 75,
    aged: num(raw.aged_days) || 180,
    overstocked: num(raw.overstocked_months) || 6,
    deep: num(raw.deep_overstock_months) || 12,
    selling: num(raw.selling_well_units_30d) || 25,
    liftSample: num(raw.lift_min_sample_30d) || 10,
    ladder,
    reject: clean(raw.reject_name_pattern, 40) || "reject",
  };
}

function ladder(rules: Rules, months: number | null) {
  const cover = months == null ? Infinity : months;
  for (const step of rules.ladder) if (cover > step.share) return step.offer || "B2G1";
  return "B2G1";
}

function recommend(rules: Rules, row: { name: string; shops: number; behind: number; all: number; months: number | null; age: number; sold: number; lift: number | null; due: number; now: string }) {
  const reject = new RegExp(rules.reject, "i").test(row.name);
  const selling = row.sold >= rules.selling;
  const cover = row.months == null ? Infinity : row.months;
  const coverText = monthsText(row.months);
  if (reject && (row.shops > 0 || row.now !== "none")) {
    return { offer: "outlet", flag: "act", why: "B-grade or a reject line. It should not carry a retail discount. Factory outlet, or one wholesale lot." };
  }
  if (reject) return { offer: row.now, flag: "ok", why: "B-grade or a reject line, with nothing sellable in the shops. It clears through the factory outlet." };
  if (row.sold <= 0 && row.all >= 50 && row.age > rules.aged) {
    return { offer: "outlet", flag: "act", why: `Not one unit sold in 30 days anywhere, ${whole(row.all)} units, ${row.age} days old. Cover is not a number when there are no sales.` };
  }
  if (row.now !== "none" && cover < rules.minCover && selling) {
    return { offer: "none", flag: "act", why: `On discount with only ${cover.toFixed(1)} months of cover — ${whole(row.shops)} in shops and ${whole(row.behind)} behind — while selling ${whole(row.sold)} a month. It will sell out at full price. Take it off.` };
  }
  if (row.now !== "none" && row.lift != null && row.lift <= rules.noLift && selling && cover >= rules.deep) {
    return { offer: "outlet", flag: "act", why: `The discount produced no lift (${row.lift.toFixed(2)}x) and there are still ${coverText} behind it. A deeper cut has already been tried. This needs the outlet.` };
  }
  if (row.now !== "none" && row.lift != null && row.lift <= rules.noLift && selling) {
    return { offer: row.now, flag: "watch", why: `The discount is producing no lift (${row.lift.toFixed(2)}x) but it still sells ${whole(row.sold)} a month with ${coverText} left. Hold at ${offerLabel(row.now)}. Do not deepen it.` };
  }
  if (row.now !== "none" && row.age < rules.fresh && selling && cover < rules.overstocked) {
    return { offer: "none", flag: "act", why: `Only ${row.age} days old, selling ${whole(row.sold)} a month, and only ${coverText} on hand. Fresh stock that is selling should not be discounted.` };
  }
  if (row.now !== "none" && row.age < rules.fresh && selling) {
    return { offer: row.now, flag: "watch", why: `Only ${row.age} days old and selling ${whole(row.sold)} a month, but there are ${coverText} on hand — ${whole(row.shops)} in shops and ${whole(row.behind)} behind. Keep the discount for now. The next purchase quantity is the thing to fix.` };
  }
  if (row.now === "none" && row.age < rules.fresh && selling && cover >= rules.overstocked) {
    return { offer: "none", flag: "watch", why: `Over-bought — ${coverText} of cover — but only ${row.age} days old and already selling ${whole(row.sold)} a month at full price. Hold and review at the next plan. If the category is going out of season, cut it now instead.` };
  }
  if (row.now === "none" && cover >= rules.deep && row.all >= 50 && row.lift != null && row.lift >= rules.accelerating && row.sold >= 15) {
    return { offer: "none", flag: "watch", why: `Overstocked at ${coverText}, but accelerating ${row.lift.toFixed(2)}x at full price. Hold and review next month.` };
  }
  if (row.now === "none" && cover >= rules.deep && row.all >= 50) {
    return { offer: ladder(rules, row.months), flag: "act", why: row.months == null ? `No sales at all and ${whole(row.all)} units still at full price. Needs a cut.` : `${coverText} of cover at full price — ${whole(row.shops)} in shops, ${whole(row.behind)} behind. Needs a cut.` };
  }
  if (row.now === "none" && row.age > rules.aged && row.all >= 50 && cover >= rules.overstocked) {
    return { offer: ladder(rules, row.months), flag: "act", why: `${row.age} days old with ${coverText} still on hand, at full price.` };
  }
  if (row.due > 0 && row.now !== "none" && cover < 4) {
    return { offer: row.now, flag: "watch", why: `${whole(row.due)} pieces are still due on an open production order. Check the timing before changing a line that is being refilled.` };
  }
  return { offer: row.now, flag: "ok", why: "No change needed." };
}

async function load(): Promise<Pack | { error: string }> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  const rulesRaw = await readAppConfig<Raw>("discount_plan_rules");
  const [live, explorer, planPack, assignments] = await Promise.all([
    getDiscountLive(),
    getStockExplorer(),
    getPlanningPlan(),
    getDiscountAssignments(),
  ]);
  if (!rulesRaw || !live || !explorer) return { error: "The price list could not be read." };
  const cols = Array.isArray(explorer.cols) ? explorer.cols as string[] : [];
  const grid = Array.isArray(explorer.rows) ? explorer.rows as unknown[][] : [];
  const dims = explorer.dims && typeof explorer.dims === "object" ? explorer.dims as Raw : {};
  const at = (name: string) => cols.indexOf(name);
  const need = ["loc", "design", "cat", "qty", "age", "s30", "s90", "bgrade", "sellable"];
  if (need.some((name) => at(name) < 0) || !Array.isArray(dims.design)) return { error: "The stock list is not in the shape this page expects." };
  const rules = rulesOf(rulesRaw);
  const design = dims.design as unknown[];
  const desc = Array.isArray(dims.design_desc) ? dims.design_desc as unknown[] : design;
  const category = Array.isArray(dims.cat) ? dims.cat as unknown[] : [];
  const loc = Array.isArray(dims.loc_code) ? dims.loc_code as unknown[] : [];
  const retail = new Set(RETAIL);
  const skip = new Set(NOT_STOCK);
  type Acc = { name: string; category: string; all: number; shops: number; behind: number; sold: number; sold90: number; ageWeight: number };
  const byDesign = new Map<string, Acc>();
  for (const line of grid) {
    const id = clean(design[num(line[at("design")])], 40);
    if (!id || !line[at("sellable")] || line[at("bgrade")]) continue;
    const place = String(loc[num(line[at("loc")])] ?? "");
    if (skip.has(place)) continue;
    const pieces = num(line[at("qty")]);
    const row = byDesign.get(id) || { name: clean(desc[num(line[at("design")])], 80) || id, category: clean(category[num(line[at("cat")])], 40), all: 0, shops: 0, behind: 0, sold: 0, sold90: 0, ageWeight: 0 };
    row.all += pieces;
    if (retail.has(place) || place === ECOM) {
      if (retail.has(place)) row.shops += pieces;
      else row.behind += pieces;
      row.sold += num(line[at("s30")]);
      row.sold90 += num(line[at("s90")]);
    } else row.behind += pieces;
    if (pieces > 0) row.ageWeight += pieces * num(line[at("age")]);
    byDesign.set(id, row);
  }
  const offers = live.offers && typeof live.offers === "object" ? live.offers as Record<string, Raw> : {};
  const nowOf: Record<string, string> = {};
  if (Object.keys(offers).length) {
    for (const [id, item] of Object.entries(offers)) if (item && item.offer) nowOf[id] = clean(item.offer, 16);
  } else {
    const designs = live.b2g1 && typeof live.b2g1 === "object" ? (live.b2g1 as Raw).designs : [];
    for (const item of Array.isArray(designs) ? designs as Raw[] : []) if (item.design_no) nowOf[clean(item.design_no, 40)] = "B2G1";
  }
  const dueOf: Record<string, number> = {};
  for (const item of planPack.in_line_production) {
    const id = clean(item.design_no, 40);
    if (id) dueOf[id] = (dueOf[id] || 0) + whole(item.remaining);
  }
  // the saved plan lives in this app's own data when one has been written; otherwise the live
  // assignments stand in for it (b2g1 = on the promotion, clear = deep clear, the rest full price)
  const plan = await readAppConfig<Raw>("discount_plan");
  const current = plan && plan.current && typeof plan.current === "object" ? plan.current as Raw : null;
  const record = current || { b2g1: assignments.b2g1, full: [], flat: Object.fromEntries(assignments.clear.map((id) => [id, "outlet"])), saved_at: assignments.generated, applied_at: null, legacy: true };
  const planned: Record<string, string> = {};
  if (record) {
    for (const id of Array.isArray(record.b2g1) ? record.b2g1 as unknown[] : []) planned[clean(id, 40)] = "B2G1";
    for (const id of Array.isArray(record.full) ? record.full as unknown[] : []) planned[clean(id, 40)] = "none";
    const flat = record.flat && typeof record.flat === "object" ? record.flat as Record<string, unknown> : {};
    for (const [id, offer] of Object.entries(flat)) planned[clean(id, 40)] = clean(offer, 16);
  }
  const rows: Row[] = [];
  for (const [id, item] of byDesign) {
    if (item.all <= 0 && item.sold90 <= 0) continue;
    const prior = Math.max(0, item.sold90 - item.sold) / 2;
    let lift: number | null = prior > 0 ? item.sold / prior : item.sold > 0 ? null : 0;
    let liftNote = lift == null && item.sold > 0 ? "new" : "";
    if (lift != null && lift > 0 && item.sold < rules.liftSample) { lift = null; liftNote = "thin"; }
    const months = item.sold > 0 ? item.all / item.sold : item.all > 0 ? null : 0;
    const shopMonths = item.sold > 0 ? item.shops / item.sold : item.shops > 0 ? null : 0;
    const info = offers[id] || {};
    const draft = {
      name: item.name, shops: item.shops, behind: item.behind, all: item.all, months, age: item.all > 0 ? Math.round(item.ageWeight / item.all) : 0,
      sold: item.sold, lift, due: dueOf[id] || 0, now: nowOf[id] || "none",
    };
    const advice = recommend(rules, draft);
    let why = advice.why;
    if (draft.due > 0 && !why.includes("open production order")) why += ` ${whole(draft.due)} pieces are still due on an open production order. Check the timing.`;
    rows.push({
      design: id, name: item.name, category: item.category, shops: whole(item.shops), behind: whole(item.behind), all: whole(item.all),
      months, shopMonths, age: draft.age, sold: whole(item.sold), lift, liftNote, due: draft.due, now: draft.now,
      reco: advice.offer, flag: advice.flag, why, planned: planned[id] || "",
      barcodes: whole(info.barcodes), colours: whole(info.colours), sizes: whole(info.sizes),
    });
  }
  rows.sort((a, b) => ({ act: 0, watch: 1, ok: 2 }[a.flag as "act"] ?? 3) - ({ act: 0, watch: 1, ok: 2 }[b.flag as "act"] ?? 3) || b.all - a.all || a.design.localeCompare(b.design));
  const have = new Set(rows.map((row) => row.design));
  const promos = (Array.isArray(live.active_promos) ? live.active_promos as Raw[] : []).map((item) => ({
    code: clean(item.entry_no, 20), name: clean(item.name, 60), type: clean(item.type, 40), offer: item.is_b2g1 ? "B2G1" : "",
    starts: clean(item.starts, 12), ends: clean(item.ends, 12), days: whole(item.days_left), stores: whole(item.locations), designs: whole(item.designs),
    ghost: 0, units: 0, takeOff: 0, deeper: 0, outlet: 0, inStock: 0,
  }));
  const promoAt = new Map(promos.map((item) => [item.code, item]));
  for (const [id, item] of Object.entries(offers)) {
    const promo = promoAt.get(clean(item.entry_no, 20));
    if (!promo) continue;
    if (!promo.offer) promo.offer = clean(item.offer, 16);
    const row = rows.find((line) => line.design === id);
    if (!row) { promo.ghost += 1; continue; }
    promo.inStock += 1;
    promo.units += row.all;
    if (row.reco !== row.now) {
      if (row.reco === "none") promo.takeOff += 1;
      else if (row.reco === "outlet") promo.outlet += 1;
      else promo.deeper += 1;
    }
  }
  const groups = new Map<string, Action & { hostDays: number; hostEnds: string }>();
  function add(kind: string, code: string, offer: string, row: Row) {
    const key = `${kind}|${code}|${offer}`;
    const group = groups.get(key) || { kind, code, offer, designs: 0, units: 0, note: "", hostDays: 999, hostEnds: "" };
    group.designs += 1;
    group.units += row.all;
    groups.set(key, group);
  }
  function hostFor(offer: string) {
    for (const item of Object.values(offers)) if (clean(item.offer, 16) === offer) return clean(item.entry_no, 20);
    return "";
  }
  for (const row of rows) {
    if (row.reco === row.now) continue;
    const from = clean(offers[row.design]?.entry_no, 20);
    if (row.reco === "outlet") { add("outlet", "", "outlet", row); continue; }
    if (row.now !== "none") add("remove", from, row.now, row);
    if (row.reco !== "none") add("add", hostFor(row.reco), row.reco, row);
  }
  const actions = [...groups.values()].map((group) => {
    const host = promoAt.get(group.code);
    let note = "";
    if (group.kind === "outlet") note = "Not a promo edit. This is a decision to move the stock out of the shops.";
    else if (group.kind === "remove") note = group.code ? `Open promo ${group.code} and take these designs off it.` : "The promo code is not on this file.";
    else if (!group.code) note = `No live promo carries ${offerLabel(group.offer)}. A new promo has to be created, with its stores attached.`;
    else {
      note = `Open promo ${group.code} and add these designs.`;
      if (host && host.days <= 3) note += host.days <= 0 ? " That promo has already ended. Extend it first." : ` That promo ends ${host.ends}. Extend it first.`;
    }
    return { kind: group.kind, code: group.code, offer: group.offer, designs: group.designs, units: group.units, note };
  });
  const want = planned;
  let matched = 0, toEnter = 0, wrong = 0, noRecord = 0;
  for (const [id, offer] of Object.entries(want)) {
    if (!id || offer === "none" || offer === "outlet") continue;
    const got = nowOf[id] || "none";
    if (got === offer) matched += 1;
    else if (got === "none") toEnter += 1;
    else wrong += 1;
  }
  for (const id of Object.keys(nowOf)) if (!want[id] || want[id] === "none") noRecord += 1;
  const ghosts = Object.keys(nowOf).filter((id) => !have.has(id)).length;
  const saved = clean(record && record.saved_at, 20);
  const savedMs = Date.parse(String(record && record.saved_at || ""));
  const quiet: string[] = [];
  const places = live.promo_locations && typeof live.promo_locations === "object" ? live.promo_locations as Record<string, Raw[]> : {};
  for (const [code, list] of Object.entries(places)) {
    const quietNames = (Array.isArray(list) ? list : []).filter((item) => item && item.trades === false).map((item) => clean(item.name, 40)).filter(Boolean);
    const trading = (Array.isArray(list) ? list : []).length - quietNames.length;
    if (quietNames.length) quiet.push(`${trading} of ${trading + quietNames.length} locations on code ${clean(code, 20)} actually trade. The others do not ring a sale: ${quietNames.join(", ")}.`);
  }
  const rejects = rows.filter((row) => new RegExp(rules.reject, "i").test(row.name) && row.shops === 0 && row.now === "none");
  cache = {
    at: Date.now(), rules, rows, promos, actions,
    loop: { matched, toEnter, wrong, noRecord, ghosts, days: Number.isFinite(savedMs) ? Math.round((Date.now() - savedMs) / 86400000) : null, applied: !!(record && record.applied_at), legacy: !!(record && record.legacy), saved, till: clean(live.refreshed_at, 20) },
    onDiscount: rows.filter((row) => row.now !== "none").length,
    onUnits: whole(rows.filter((row) => row.now !== "none").reduce((sum, row) => sum + row.all, 0)),
    act: rows.filter((row) => row.flag === "act").length,
    wouldChange: rows.filter((row) => row.reco !== row.now).length,
    outletDesigns: rows.filter((row) => row.reco === "outlet").length,
    outletUnits: whole(rows.filter((row) => row.reco === "outlet").reduce((sum, row) => sum + row.all, 0)),
    rejects: rejects.length,
    rejectUnits: whole(rejects.reduce((sum, row) => sum + row.all, 0)),
    rejectOldest: rejects.reduce((max, row) => Math.max(max, row.age), 0),
    rejectDead: rejects.filter((row) => row.sold === 0).length,
    quietStores: quiet,
  };
  return cache;
}

export function priceHref(next: { show?: string; q?: string }) {
  const params = new URLSearchParams();
  params.set("view", "prices");
  if (next.show && next.show !== "act") params.set("show", next.show);
  if (next.q) params.set("q", next.q);
  return `/planning?${params.toString()}`;
}

export async function getPriceList(raw: { show?: string; q?: string }) {
  const pack = await load();
  if ("error" in pack) return pack;
  const show = (SHOWS as readonly string[]).includes(raw.show || "") ? String(raw.show || "act") : "act";
  const q = clean(raw.q, 40).toLowerCase();
  const rows = pack.rows.filter((row) => {
    if (show === "act" && row.flag !== "act") return false;
    if (show === "watch" && row.flag !== "watch") return false;
    if (show === "onpromo" && row.now === "none") return false;
    if (show === "drift" && (!row.planned || row.planned === row.now)) return false;
    if (q && !`${row.name} ${row.category} ${row.design}`.toLowerCase().includes(q)) return false;
    return true;
  });
  return { error: "", ...pack, show, q, rows };
}
