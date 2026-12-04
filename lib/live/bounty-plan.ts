import { person } from "@/lib/access";
import {
  BOUNTY_PCTS,
  CLASS_LABEL,
  DEFAULT_RULES,
  bandLabel,
  judge,
  minAge,
  needsDecision,
  rulesFrom,
  isExcluded,
  statusOf,
  validDesignCode,
  type BountyRules,
  type LiveStatus,
} from "@/lib/bounty-rules";
import { getDiscountLive } from "@/lib/live/discount-feed";
import { readAppConfig, writeAppConfig } from "@/lib/live/app-config";
import { getStockExplorer, type StockExplorer } from "@/lib/live/stock-explorer-feed";

export const BOUNTY_KEY = "bounty_plan";
const EDIT_ROLES = ["planning", "area_manager", "techmaster", "owner"];
const SHOP_TYPES = new Set(["retail", "central", "ecom"]);
const SOON_DAYS = 30;

export type BountyDoc = {
  updated?: string | null;
  paying?: boolean;
  effective_from?: string | null;
  rules?: Partial<BountyRules>;
  classes?: Record<string, string>;
  designs?: Record<string, { pct?: number; desc?: string; category?: string; note?: string; by?: string; at?: string }>;
  history?: { at: string; by: string; n: number; what: string }[];
};

export type BountyFilter = "act" | "live" | "soon" | "all";
export const BOUNTY_FILTERS: { id: BountyFilter; label: string }[] = [
  { id: "act", label: "Needs a decision" },
  { id: "live", label: "Live now" },
  { id: "soon", label: "Ageing soon" },
  { id: "all", label: "Everything aged" },
];

/** Planning, the ASM and an admin may change the list. Everyone else may read it. */
export function canEditBounty(email: string) {
  const p = person(email);
  return !!p && p.active && EDIT_ROLES.includes(p.role);
}

type Aged = { desc: string; cat: string; held: number; sellable: number; age: number | null; value: number; sold90: number };

/** Per design: units a shop can sell, the oldest of them, their retail value and 90-day sales. */
export function agedByDesign(se: StockExplorer): Map<string, Aged> {
  const ix: Record<string, number> = {};
  se.cols.forEach((c, i) => (ix[c] = i));
  const D = se.dims;
  const out = new Map<string, Aged>();
  for (const r of se.rows) {
    const design = String(D.design[Number(r[ix.design])] ?? "").trim();
    if (!design) continue;
    const qty = Number(r[ix.qty]) || 0;
    const s90 = Number(r[ix.s90]) || 0;
    let a = out.get(design);
    if (!a) {
      a = { desc: String(D.design_desc[Number(r[ix.design])] ?? ""), cat: String(D.cat[Number(r[ix.cat])] ?? ""), held: 0, sellable: 0, age: null, value: 0, sold90: 0 };
      out.set(design, a);
    }
    a.sold90 += s90;
    const loc = D.loc_type[Number(r[ix.loc])];
    const sellable = Number(r[ix.sellable]) === 1 && Number(r[ix.bgrade]) !== 1;
    if (qty <= 0 || !sellable || !SHOP_TYPES.has(loc)) continue;
    a.held += qty;
    a.sellable += qty;
    a.value += qty * (Number(r[ix.price]) || 0);
    const age = Number(r[ix.age]);
    if (Number.isFinite(age) && (a.age == null || age > a.age)) a.age = age;
  }
  return out;
}

export type BountyRow = {
  design: string;
  desc: string;
  cat: string;
  cls: string;
  held: number;
  sellable: number;
  value: number;
  age: number | null;
  band: string;
  offer: string;
  livePct: number | null;
  status: LiveStatus;
  reco: number;
  why: string;
  needs: boolean;
  soon: boolean; // ageing towards the first tier, and the class can qualify
};

export type BountyView = {
  error: string;
  generated: string;
  canEdit: boolean;
  paying: boolean;
  effectiveFrom: string | null;
  rules: BountyRules;
  rows: BountyRow[];
  counts: Record<BountyFilter, number>;
  kpi: { live5: number; live3: number; needs: number; exposure: number; units5: number; value5: number; units3: number; value3: number };
};

function emptyView(error: string, canEdit: boolean): BountyView {
  return {
    error, generated: "", canEdit, paying: false, effectiveFrom: null, rules: DEFAULT_RULES, rows: [],
    counts: { act: 0, live: 0, soon: 0, all: 0 },
    kpi: { live5: 0, live3: 0, needs: 0, exposure: 0, units5: 0, value5: 0, units3: 0, value3: 0 },
  };
}

/** The list for the Planning screen. Rows are the saved designs plus every aged design ageing towards the first tier. */
export async function getBountyView(email: string): Promise<{ doc: BountyDoc | null; view: BountyView; all: BountyRow[] }> {
  const canEdit = canEditBounty(email);
  let doc: BountyDoc | null = null;
  try {
    doc = await readAppConfig<BountyDoc>(BOUNTY_KEY);
  } catch {
    return { doc: null, view: emptyView("The saved bounty list could not be read.", canEdit), all: [] };
  }
  if (!doc) return { doc: null, view: emptyView("The bounty list is not saved in the app yet, so nothing is shown as paying.", canEdit), all: [] };

  let se: StockExplorer;
  try {
    se = await getStockExplorer();
  } catch {
    return { doc, view: { ...emptyView("The stock feed did not answer, so the ages are not shown.", canEdit), paying: doc.paying === true }, all: [] };
  }
  const rules = rulesFrom(doc);
  const aged = agedByDesign(se);
  const offers: Record<string, { offer?: string; type?: string }> = await getDiscountLive()
    .then((d) => (d.offers as Record<string, { offer?: string; type?: string }>) || {})
    .catch(() => ({}));
  const listed = doc.designs || {};
  const classes = doc.classes || {};
  const windowFrom = minAge(rules) - SOON_DAYS;

  const designs = new Set<string>([...Object.keys(listed)]);
  for (const [dn, a] of aged) if (a.age != null && a.age >= windowFrom) designs.add(dn);

  const all: BountyRow[] = [...designs].map((dn) => {
    const a = aged.get(dn) || { desc: "", cat: "", held: 0, sellable: 0, age: null, value: 0, sold90: 0 };
    const cls = classes[dn] || "";
    const onList = Object.prototype.hasOwnProperty.call(listed, dn);
    const livePct = onList ? Number(listed[dn].pct ?? 0) : null;
    const { reco, why } = judge({ onList, cls, age: a.age, held: a.held, sellable: a.sellable }, rules);
    const off = offers[dn];
    return {
      design: dn,
      desc: a.desc || listed[dn]?.desc || "",
      cat: a.cat || listed[dn]?.category || "",
      cls,
      held: a.held,
      sellable: a.sellable,
      value: Math.round(a.value),
      age: a.age,
      band: bandLabel(a.age, rules),
      offer: off ? String(off.offer || off.type || "on promo") : "",
      livePct,
      status: statusOf(livePct, a.held, a.sellable),
      reco,
      why,
      needs: needsDecision(livePct, reco),
      soon: a.age != null && a.age >= windowFrom && a.age < minAge(rules) && !isExcluded(cls, rules),
    };
  });
  all.sort((x, y) => y.value - x.value || x.design.localeCompare(y.design));

  const live = all.filter((r) => r.livePct != null && r.livePct > 0 && r.held > 0);
  const counts: Record<BountyFilter, number> = {
    act: all.filter((r) => r.needs).length,
    live: live.length,
    soon: all.filter((r) => r.soon).length,
    all: all.length,
  };
  const sumOf = (rows: BountyRow[], k: "held" | "value") => rows.reduce((s, r) => s + r[k], 0);
  const five = live.filter((r) => r.livePct === 5);
  const three = live.filter((r) => r.livePct === 3);
  const view: BountyView = {
    error: "",
    generated: new Date().toISOString().slice(0, 16).replace("T", " "),
    canEdit,
    paying: doc.paying === true,
    effectiveFrom: doc.effective_from || null,
    rules,
    rows: all,
    counts,
    kpi: {
      live5: five.length,
      live3: three.length,
      needs: counts.act,
      exposure: Math.round(live.reduce((s, r) => s + (r.livePct ? r.value * (r.livePct / 100) : 0), 0)),
      units5: sumOf(five, "held"),
      value5: sumOf(five, "value"),
      units3: sumOf(three, "held"),
      value3: sumOf(three, "value"),
    },
  };
  return { doc, view, all };
}

export function filterRows(rows: BountyRow[], filter: BountyFilter, q: string) {
  const needle = q.trim().toLowerCase();
  return rows.filter((r) => {
    if (needle && !`${r.design} ${r.desc} ${r.cat} ${r.cls}`.toLowerCase().includes(needle)) return false;
    if (filter === "act") return r.needs;
    if (filter === "live") return r.livePct != null && r.livePct > 0 && r.held > 0;
    if (filter === "soon") return r.soon;
    return true;
  });
}

export type BountyChanges = { designs: Record<string, number>; classes: Record<string, string> };

/**
 * Saves only the differences from the stored list. Reads the list fresh first, so a save never writes over a list it
 * could not see. Rejects a design code, percentage or class the rules do not allow, before anything is written.
 */
export async function saveBountyChanges(changes: BountyChanges, by: string): Promise<{ ok: true; changed: number } | { ok: false; error: string }> {
  const stored = await readAppConfig<BountyDoc>(BOUNTY_KEY, { fresh: true });
  const doc: BountyDoc = stored ?? { paying: false, effective_from: null, rules: DEFAULT_RULES, designs: {}, classes: {}, history: [] };
  const rules = rulesFrom(doc);
  doc.designs = doc.designs || {};
  doc.classes = doc.classes || {};
  doc.history = doc.history || [];

  for (const [dn, pct] of Object.entries(changes.designs)) {
    if (!validDesignCode(dn)) return { ok: false, error: `Bad design code "${dn}".` };
    if (!(BOUNTY_PCTS as readonly number[]).includes(pct)) return { ok: false, error: `${dn}: the percentage must be 0, 3 or 5.` };
  }
  for (const [dn, cls] of Object.entries(changes.classes)) {
    if (!validDesignCode(dn)) return { ok: false, error: `Bad design code "${dn}".` };
    if (cls && !rules.classes_allowed.includes(cls)) return { ok: false, error: `${dn}: the class must be one of ${rules.classes_allowed.map((c) => CLASS_LABEL[c] || c).join(" / ")}.` };
  }

  const notes: string[] = [];
  let changed = 0;
  for (const [dn, pct] of Object.entries(changes.designs)) {
    const prev = doc.designs[dn];
    if (prev && Number(prev.pct ?? -1) === pct) continue;
    if (!prev && pct === 0) continue;
    doc.designs[dn] = { ...(prev || {}), pct, by, at: pktNow() };
    notes.push(`${dn} ${prev?.pct == null ? "—" : prev.pct + "%"}→${pct}%`);
    changed++;
  }
  for (const [dn, cls] of Object.entries(changes.classes)) {
    const prev = doc.classes[dn] || "";
    if (prev === cls) continue;
    if (cls) doc.classes[dn] = cls;
    else delete doc.classes[dn];
    notes.push(`${dn} class ${prev || "—"}→${cls || "none"}`);
    changed++;
  }
  if (!changed) return { ok: true, changed: 0 };

  doc.updated = pktNow();
  doc.history = doc.history.concat([{ at: doc.updated, by, n: changed, what: notes.slice(0, 15).join("; ") + (notes.length > 15 ? ` …(+${notes.length - 15} more)` : "") }]).slice(-300);
  await writeAppConfig(BOUNTY_KEY, doc, by);
  return { ok: true, changed };
}

function pktNow() {
  return new Date(Date.now() + 5 * 3600e3).toISOString().replace("T", " ").slice(0, 16);
}
