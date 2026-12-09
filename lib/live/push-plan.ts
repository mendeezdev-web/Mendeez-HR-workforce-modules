import { FACTORY, PUSH_KEY, PUSH_LIMITS, SHOP_ORDER } from "@/lib/constants";
import type { BountyDoc, Built, Capacity, Feeds, LockResult, Model, PushDoc, PushInput, StoredPlan } from "@/lib/types";
import { person } from "@/lib/access";
import { readAppConfig, writeAppConfig } from "@/lib/live/app-config";
import { getAirRows } from "@/lib/live/warehouse-air";
import { getDiscountLive } from "@/lib/live/discount-feed";
import { getStockExplorer } from "@/lib/live/stock-explorer-feed";
import { allocate, allocateRed, buildModel, inPool } from "@/lib/push-allocator";

const EDIT_ROLES = ["planning", "techmaster", "owner"];

type RedDoc = { designs?: Record<string, { o?: string; p?: number }>; fill?: { allow_over_max?: boolean; share?: Record<string, number> } };

export function canEditPush(email: string) {
  const p = person(email);
  return !!p && p.active && EDIT_ROLES.includes(p.role);
}

/** The Factory pool and every shop's position, from the live feeds. Throws only when the stock itself cannot be read. */
export async function loadFeeds(): Promise<Feeds> {
  const errors: string[] = [];
  const se = await getStockExplorer();

  const offers: Record<string, string> = {};
  try {
    const live = await getDiscountLive();
    for (const [dn, o] of Object.entries(live.offers || {})) offers[dn] = String(o.offer || "");
  } catch {
    errors.push("the discount feed did not answer, so discounted designs are not in the pool");
  }

  let redOverMax = false;
  try {
    const rn = await readAppConfig<RedDoc>("red_november_offers");
    for (const [dn, x] of Object.entries(rn?.designs || {})) if (/^R\d+$/.test(String(x.o))) offers[dn] = `Red Rs ${x.p}`;
    redOverMax = !!rn?.fill?.allow_over_max;
  } catch {
    errors.push("the Red November offers did not answer");
  }

  const pct: Record<string, number> = {};
  try {
    const bp = await readAppConfig<BountyDoc>("bounty_plan");
    for (const [dn, v] of Object.entries(bp?.designs || {})) pct[dn] = Number(v?.pct) || 0;
  } catch {
    errors.push("the bounty list did not answer, so bonus designs are not in the pool");
  }

  const capacity: Capacity = { names: {}, working_ceiling: {}, physical_max: {} };
  try {
    const c = await readAppConfig<Partial<Capacity>>("shop_capacity");
    if (!c) errors.push("the shop capacity ceilings are not saved, so no shop has a ceiling");
    else {
      capacity.names = c.names || {};
      capacity.working_ceiling = c.working_ceiling || {};
      capacity.physical_max = c.physical_max || {};
    }
  } catch {
    errors.push("the shop capacity ceilings did not answer");
  }

  const incoming: Record<string, number> = {};
  try {
    const air = await getAirRows();
    for (const row of air.rows) if (SHOP_ORDER.includes(row.toCode)) incoming[row.toCode] = (incoming[row.toCode] || 0) + (Number(row.units) || 0);
  } catch {
    errors.push("the in-transit feed did not answer, so units on the way are not counted");
  }

  return {
    model: buildModel(se, offers, pct, incoming, capacity),
    stockAsOf: se.generated || null,
    redOverMax,
    capacity,
    errors,
  };
}

/** Checks a request before it is built or locked: shop codes, per-shop and total limits, a pool, and the tolerance. */
export function checkPushInput(input: PushInput): { ok: true; value: PushInput } | { ok: false; error: string } {
  const requests: Record<string, number> = {};
  for (const [code, raw] of Object.entries(input.requests)) {
    if (!SHOP_ORDER.includes(code)) return { ok: false, error: `unknown shop ${code}` };
    const u = Math.round(Number(raw));
    if (!(u >= 1 && u <= PUSH_LIMITS.maxRequestPerShop)) return { ok: false, error: `a shop's number must be 1 to ${PUSH_LIMITS.maxRequestPerShop} pieces` };
    requests[code] = u;
  }
  const total = Object.values(requests).reduce((s, n) => s + n, 0);
  if (!Object.keys(requests).length) return { ok: false, error: "Type the pieces you want in at least one shop." };
  if (total > PUSH_LIMITS.maxTotalUnits) return { ok: false, error: `A plan may push at most ${PUSH_LIMITS.maxTotalUnits} pieces in total (asked ${total}).` };
  const pools = input.pools;
  if (!pools.rn && !pools.b5 && !pools.b3 && !pools.sale && !pools.b2g1) return { ok: false, error: "Tick at least one pool: Red November, 5% bonus, 3% bonus, sale or B2G1." };
  const tol = Math.min(PUSH_LIMITS.tolMax, Math.max(PUSH_LIMITS.tolMin, Number(input.tol) || 0.1));
  return { ok: true, value: { requests, pools, tol } };
}

/** Runs the allocator the same way the Planning screen did: Red November alone uses the red-table fill. */
export function runAllocator(model: Model, redOverMax: boolean, input: PushInput): Built {
  const redOnly = input.pools.rn && !input.pools.b5 && !input.pools.b3 && !input.pools.sale && !input.pools.b2g1;
  const overMax = redOnly && redOverMax;
  const result = redOnly
    ? allocateRed(model, input.requests, { overMax })
    : allocate(model, input.requests, { tol: input.tol, pools: input.pools });
  return { result, redOnly, overMax, input };
}

export function poolCounts(model: Model) {
  const c = { rn: 0, b5: 0, b3: 0, sale: 0, b2g1: 0, units: 0 };
  for (const cw of model.cw) {
    const u = Object.values(cw.sizes).reduce((s, x) => s + x.avail, 0);
    c.units += u;
    if (/^Red Rs/.test(cw.offer || "")) c.rn += u;
    else if (cw.pct === 5) c.b5 += u;
    else if (cw.pct === 3) c.b3 += u;
    else if (/b2g1/i.test(cw.offer)) c.b2g1 += u;
    else if (inPool(cw, { rn: false, b5: false, b3: false, sale: true, b2g1: false })) c.sale += u;
  }
  return c;
}

export function withExpiry(p: StoredPlan): StoredPlan {
  const now = new Date().toISOString();
  return p.status === "locked" && p.expires_at && p.expires_at < now ? { ...p, status: "expired" } : p;
}

export async function getPushView(email: string) {
  const feeds = await loadFeeds();
  const doc = await readAppConfig<PushDoc>(PUSH_KEY).catch(() => null);
  const plans = (doc?.plans || []).slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20).map(withExpiry);
  return {
    model: feeds.model,
    canEdit: canEditPush(email),
    stockAsOf: feeds.stockAsOf,
    errors: feeds.errors,
    pools: poolCounts(feeds.model),
    redOverMax: feeds.redOverMax,
    shops: SHOP_ORDER.map((code) => {
      const P = feeds.model.shops[code];
      const room = P.wc ? Math.max(0, P.wc - P.onhand - P.incoming) : null;
      return { code, name: P.name, onhand: P.onhand, incoming: P.incoming, wc: P.wc, pmax: P.pmax, room };
    }),
    plans,
  };
}

/**
 * Locks a plan. It re-runs the allocator on the server's own feeds, not on anything the browser sent, and refuses when
 * the total differs from the preview (the stock moved since the preview was built).
 */
export async function lockPush(raw: PushInput, expectUnits: number | null, by: string, note: string): Promise<LockResult> {
  const cleaned = checkPushInput(raw);
  if (!cleaned.ok) return cleaned;
  const feeds = await loadFeeds();
  const built = runAllocator(feeds.model, feeds.redOverMax, cleaned.value);
  const { result } = built;
  if (!result.lines.length) return { ok: false, error: "Nothing allocated: the Factory holds no eligible stock for the ticked pools, or every shop is at its physical maximum." };
  if (expectUnits != null && expectUnits !== result.totals.units) {
    return { ok: false, error: `The stock has changed since the preview: it now gives ${result.totals.units} pieces, not ${expectUnits}. Build the plan again.` };
  }

  const warnings: string[] = [];
  const summaryShops: StoredPlan["summary"]["shops"] = {};
  const redLinesOnly = result.lines.every((l) => /^Red Rs/.test(l.offer || ""));
  for (const s of result.shops) {
    const P = feeds.model.shops[s.code];
    const projected = P.onhand + P.incoming + s.allocated;
    if (P.pmax && projected > P.pmax && !(built.overMax && redLinesOnly)) {
      return { ok: false, error: `${s.name}: ${projected} pieces would exceed its physical maximum of ${P.pmax}.` };
    }
    if (P.pmax && projected > P.pmax) warnings.push(`${s.name}: red tables take it over its physical maximum (${projected} of ${P.pmax}), allowed for Red November`);
    const warn = P.wc && projected > P.wc ? `over working ceiling ${P.wc} (projected ${projected})` : undefined;
    if (warn) warnings.push(`${s.name}: ${warn}`);
    summaryShops[s.code] = {
      name: s.name, requested: s.requested, allocated: s.allocated, on_hand: P.onhand, incoming: P.incoming, projected,
      working_ceiling: P.wc, physical_max: P.pmax, warn,
    };
  }

  const now = new Date();
  const id = `push_${now.toISOString().slice(0, 16).replace(/[-:T]/g, "")}_${Math.random().toString(36).slice(2, 6)}`;
  const plan: StoredPlan = {
    id,
    status: "locked",
    by,
    at: pktNow(),
    created_utc: now.toISOString(),
    expires_at: new Date(now.getTime() + PUSH_LIMITS.expiryDays * 86400e3).toISOString(),
    note: note.replace(/[<>]/g, "").slice(0, 200),
    tol: result.tol,
    stock_as_of: feeds.stockAsOf,
    requests: cleaned.value.requests,
    summary: {
      shops: summaryShops,
      total_units: result.totals.units,
      lines: result.lines.length,
      bonus_units: result.totals.bonus_units,
      sale_units: result.totals.sale_units,
    },
    lines: result.lines.map((l) => ({
      shop: l.shop, barcode: l.barcode, design: l.design, desc: l.desc, item: l.item, cat: l.cat, colour: l.colour, size: l.size,
      units: l.units, pct: l.pct, offer: l.offer, why: l.why,
    })),
  };

  const stored = await readAppConfig<PushDoc>(PUSH_KEY, { fresh: true });
  const doc: PushDoc = stored ?? { plans: [], history: [] };
  doc.plans = (doc.plans || []).concat([plan]).slice(-PUSH_LIMITS.keepPlans);
  doc.updated = pktNow();
  doc.history = (doc.history || []).concat([{ at: doc.updated, by, what: `${id} locked: ${plan.summary.total_units} pieces to ${Object.keys(plan.requests).length} shop(s)` }]).slice(-200);
  await writeAppConfig(PUSH_KEY, doc, by);
  return { ok: true, plan, warnings };
}

/** Marks a locked plan done (the transfer is raised) or cancelled. */
export async function setPushStatus(id: string, status: "done" | "cancelled", by: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^push_[0-9a-z_]+$/.test(id)) return { ok: false, error: "Bad plan id." };
  const doc = await readAppConfig<PushDoc>(PUSH_KEY, { fresh: true });
  const plan = doc?.plans.find((p) => p.id === id);
  if (!doc || !plan) return { ok: false, error: `Plan ${id} was not found.` };
  if (!["locked", "expired"].includes(withExpiry(plan).status)) return { ok: false, error: `Plan ${id} is already ${plan.status}.` };
  plan.status = status;
  plan.status_by = by;
  plan.status_at = pktNow();
  doc.updated = pktNow();
  doc.history = (doc.history || []).concat([{ at: doc.updated, by, what: `${id} -> ${status}` }]).slice(-200);
  await writeAppConfig(PUSH_KEY, doc, by);
  return { ok: true };
}

export function planCsv(plan: StoredPlan) {
  const head = ["FromCode", "From", "ToCode", "To", "Design", "Description", "Category", "Colour", "Size", "Barcode", "Units", "Offer", "Bonus%", "Why"];
  const rows = plan.lines.map((l) => [FACTORY, "Factory", l.shop, plan.summary.shops[l.shop]?.name || l.shop, l.design, l.desc || l.item, l.cat, l.colour, l.size, l.barcode, l.units, l.offer, l.pct, l.why]);
  return [head, ...rows].map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
}

/** One stored plan, for the CSV download. Null when the plan does not exist. */
export async function getPlanById(id: string): Promise<StoredPlan | null> {
  const doc = await readAppConfig<PushDoc>(PUSH_KEY).catch(() => null);
  return doc?.plans.find((p) => p.id === id) ?? null;
}

function pktNow() {
  return new Date(Date.now() + 5 * 3600e3).toISOString().replace("T", " ").slice(0, 16);
}
