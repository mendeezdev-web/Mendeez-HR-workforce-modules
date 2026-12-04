// Push to shops: the allocator (port of finance-dashboard/lib/pushplan.js, PushPlan.allocate and allocateRed).
// Pure functions, no I/O. Given the Factory stock and each shop's own category sales, it sends each shop its number of
// pieces in complete size runs, biggest share of the shop's own categories first.

import type { StockExplorer } from "@/lib/live/stock-explorer-feed";

export const FACTORY = "00100020001";
// biggest shop first, so the result never depends on the order the numbers were typed in
export const SHOP_ORDER = ["00100010023", "00100010003", "00100010002", "00100010018", "00100010004", "00100010001", "00100010008", "00100010017", "00100010009"];
const SHOP_TYPES = new Set(["retail", "central", "ecom"]);
const SZ: Record<string, number> = { XXS: 0, XS: 1, S: 2, SM: 3, M: 4, MD: 5, L: 6, LG: 7, XL: 8, XXL: 9, "2XL": 10, XXXL: 11, "3XL": 12, "4XL": 13 };
const ONE_SIZE = /^(pcs|pc|pair|pairs|mix|free|free size|os|one size|std|standard|\(n\)|n\/a|-)?$/i;
export const MIN_SIZES = 2; // an apparel run needs at least two sizes
export const PILE_COVER_MO = 6; // a shop already holding 6+ months of a design, and 6+ units, gets none more
const MAX_ITER = 60000;

export type Pools = { rn: boolean; b5: boolean; b3: boolean; sale: boolean; b2g1: boolean };
export const DEFAULT_POOLS: Pools = { rn: true, b5: false, b3: false, sale: false, b2g1: false };

export type Capacity = { names: Record<string, string>; working_ceiling: Record<string, number>; physical_max: Record<string, number> };

export type Colourway = {
  key: string; design: string; colour: string; cat: string; item: string; desc: string;
  pct: number; offer: string; depth: number; age: number; oneSize: boolean; nSizes: number;
  sizes: Record<string, { bc: string; avail: number }>;
};

type Agg = { s30: number; s90: number; oh: number };
export type ShopProfile = {
  code: string; name: string; onhand: number; incoming: number; wc: number | null; pmax: number | null;
  cat: Record<string, Agg>; design: Record<string, Agg>; catSize: Record<string, number>;
};

export type Model = { shops: Record<string, ShopProfile>; cw: Colourway[]; netDesign: Record<string, number>; netCatSize: Record<string, number>; generated: string };

export type Line = {
  shop: string; shop_name: string; barcode: string; design: string; desc: string; item: string; cat: string; colour: string; size: string;
  units: number; pct: number; offer: string; pass: number | string; why: string;
};

export type ShopResult = {
  code: string; name: string; requested: number; allocated: number; lo: number; hi: number; sets: number; colourways: number; categories: number;
  bonus_units: number; sale_units: number; on_hand: number; incoming: number; projected: number; working_ceiling: number | null; physical_max: number | null;
  status: "ok" | "capped" | "over-max" | "over-ceiling"; shortfall: string; by_cat: Record<string, number>;
};

export type AllocResult = {
  lines: Line[]; shops: ShopResult[]; totals: { units: number; bonus_units: number; sale_units: number; lines: number; requested: number };
  tol: number; generated: string; ledger: Record<string, number>; truncated: boolean; red?: boolean; over_max?: boolean;
};

const num = (v: unknown) => {
  const x = parseFloat(String(v));
  return Number.isFinite(x) ? x : 0;
};

export function sizeRank(s: string) {
  const raw = String(s || "").trim().toUpperCase();
  const k = raw.split("/")[0];
  if (SZ[k] != null) return SZ[k] + (String(s).includes("/") ? 0.5 : 0);
  const n = parseInt(k, 10);
  if (!Number.isNaN(n)) return 100 + n; // 30/32 waists, 10(44) shoes
  return 900;
}

export function isOneSize(sizes: string[]) {
  return sizes.length > 0 && sizes.every((s) => ONE_SIZE.test(String(s).trim()));
}

export function depthOf(offer: string) {
  if (/^Red Rs/.test(offer || "")) return 60;
  const m = String(offer || "").match(/^(\d+)%/);
  if (m) return Number(m[1]);
  if (/b2g1/i.test(offer || "")) return 33;
  return 0;
}

export function isBGrade(design: string, item: string, desc: string) {
  return /\d+B$/.test(String(design || "")) || /-B$/i.test(String(item || "")) || /-B$/i.test(String(desc || ""));
}

export function inPool(c: Pick<Colourway, "offer" | "pct">, pools: Pools) {
  if (/^Red Rs/.test(c.offer || "")) return !!pools.rn;
  if (c.pct === 5) return !!pools.b5;
  if (c.pct === 3) return !!pools.b3;
  if (!c.offer) return false;
  return /b2g1/i.test(c.offer) ? !!pools.b2g1 : !!pools.sale;
}

/** Recent-weighted monthly demand: 60% of the last 30 days (scaled to 90) and 40% of the 90 days, per month. */
export function monthly(o: Agg | undefined) {
  if (!o) return 0;
  return (0.6 * o.s30 * 3 + 0.4 * o.s90) / 3;
}

/** The Factory pool as colourways, plus each shop's own demand profile. */
export function buildModel(se: StockExplorer, offers: Record<string, string>, pct: Record<string, number>, incoming: Record<string, number>, capacity: Capacity): Model {
  const ix: Record<string, number> = {};
  se.cols.forEach((k, i) => (ix[k] = i));
  const d = se.dims;
  const shops: Record<string, ShopProfile> = {};
  for (const code of SHOP_ORDER) {
    shops[code] = {
      code,
      name: capacity.names[code] || d.loc_name[d.loc_code.indexOf(code)] || code,
      onhand: 0,
      incoming: incoming[code] || 0,
      wc: Number(capacity.working_ceiling[code]) || null,
      pmax: Number(capacity.physical_max[code]) || null,
      cat: {}, design: {}, catSize: {},
    };
  }
  const netDesign: Record<string, number> = {};
  const netCatSize: Record<string, number> = {};
  const cw: Record<string, Colourway & { sizeSet: Set<string> }> = {};

  for (const r of se.rows) {
    const qty = num(r[ix.qty]);
    if (qty <= 0) continue;
    const loc = d.loc_code[Number(r[ix.loc])];
    const sellable = Number(r[ix.sellable]) === 1 && Number(r[ix.bgrade]) !== 1;
    const design = d.design[Number(r[ix.design])];
    const cat = d.cat[Number(r[ix.cat])];
    const size = d.size[Number(r[ix.size])];
    const s30 = num(r[ix.s30]);
    const s90 = num(r[ix.s90]);
    if (loc === FACTORY) {
      if (!sellable) continue;
      const item = d.item[Number(r[ix.item])];
      const desc = d.design_desc[Number(r[ix.design])];
      if (isBGrade(design, item, desc)) continue;
      const dPct = num(pct[design]);
      const offer = offers[design] || "";
      if (!(dPct > 0 || offer)) continue;
      const colour = d.colour[Number(r[ix.colour])];
      const key = `${design}|${colour}`;
      let c = cw[key];
      if (!c) {
        c = cw[key] = { key, design, colour, cat, item, desc, pct: dPct, offer, depth: depthOf(offer), age: 0, oneSize: false, nSizes: 0, sizes: {}, sizeSet: new Set() };
      }
      const bc = String(r[ix.barcode]);
      const sz = c.sizes[size];
      if (!sz) c.sizes[size] = { bc, avail: qty };
      else sz.avail += qty;
      c.sizeSet.add(size);
      if (num(r[ix.age]) > c.age) c.age = num(r[ix.age]);
    } else if (shops[loc]) {
      const P = shops[loc];
      if (!sellable) continue;
      P.onhand += qty;
      const pc = (P.cat[cat] ||= { s30: 0, s90: 0, oh: 0 });
      pc.s30 += s30; pc.s90 += s90; pc.oh += qty;
      const pd = (P.design[design] ||= { s30: 0, s90: 0, oh: 0 });
      pd.s30 += s30; pd.s90 += s90; pd.oh += qty;
      const ck = `${cat}|${size}`;
      P.catSize[ck] = (P.catSize[ck] || 0) + s90;
      netDesign[design] = (netDesign[design] || 0) + s90;
      netCatSize[ck] = (netCatSize[ck] || 0) + s90;
    }
  }
  const list: Colourway[] = Object.values(cw).map((c) => {
    const { sizeSet, ...rest } = c;
    const sizes = [...sizeSet];
    return { ...rest, oneSize: isOneSize(sizes), nSizes: sizes.length };
  });
  return { shops, cw: list, netDesign, netCatSize, generated: se.generated || "" };
}

type Pass = 0 | 1 | 2 | 3;
type ShopState = {
  code: string; name: string; P: ShopProfile; T: number; lo: number; hi: number; got: number; sets: number;
  share: Record<string, number>; budget: Record<string, number>; catGot: Record<string, number>; lines: Record<string, Line>;
  byDesign: Record<string, number>; cws: Record<string, 1>; cats: Record<string, 1>; capped: boolean; ptr: Record<string, number>;
  ranked: Record<string, Colourway[]>; exhausted1: boolean; passes: Record<string, number>;
};

/** The clearance allocator: each shop is sent a number of pieces spread by its own category sales, in complete size runs. */
export function allocate(model: Model, requests: Record<string, number>, opts: { tol?: number; pools?: Pools } = {}): AllocResult {
  const tol = Math.min(0.2, Math.max(0.05, num(opts.tol) || 0.1));
  const pools = opts.pools || { rn: false, b5: true, b3: true, sale: true, b2g1: true };
  const ledger: Record<string, number> = {};
  const elig = model.cw.filter((c) => inPool(c, pools));
  elig.forEach((c) => Object.keys(c.sizes).forEach((s) => (ledger[c.sizes[s].bc] = c.sizes[s].avail)));
  const byCat: Record<string, Colourway[]> = {};
  elig.forEach((c) => (byCat[c.cat] ||= []).push(c));

  const st: Record<string, ShopState> = {};
  for (const code of Object.keys(requests)) {
    const T = Math.round(num(requests[code]));
    const P = model.shops[code];
    if (!(T > 0) || !P) continue;
    const w: Record<string, number> = {};
    let tot = 0;
    for (const cat of Object.keys(P.cat)) {
      const x = 0.6 * P.cat[cat].s30 * 3 + 0.4 * P.cat[cat].s90;
      if (x > 0) { w[cat] = x; tot += x; }
    }
    const share: Record<string, number> = {};
    for (const cat of Object.keys(w)) share[cat] = w[cat] / tot;
    const eligCats = Object.keys(share).filter((cat) => byCat[cat]?.length);
    let base = 0;
    eligCats.forEach((cat) => (base += share[cat]));
    const budget: Record<string, number> = {};
    eligCats.forEach((cat) => (budget[cat] = (T * share[cat]) / (base || 1)));
    st[code] = {
      code, name: P.name, P, T, lo: Math.floor(T * (1 - tol)), hi: Math.ceil(T * (1 + tol)), got: 0, sets: 0,
      share, budget, catGot: {}, lines: {}, byDesign: {}, cws: {}, cats: {}, capped: false, ptr: {}, ranked: {}, exhausted1: false, passes: {},
    };
  }
  const byOrder = (a: { code: string }, b: { code: string }) => SHOP_ORDER.indexOf(a.code) - SHOP_ORDER.indexOf(b.code);
  const shopsArr = Object.values(st).sort(byOrder);
  if (!shopsArr.length) {
    return { lines: [], shops: [], totals: { units: 0, bonus_units: 0, sale_units: 0, lines: 0, requested: 0 }, tol, generated: model.generated, ledger, truncated: false };
  }

  const usableSizes = (sh: ShopState, c: Colourway) =>
    Object.keys(c.sizes)
      .filter((s) => {
        const e = c.sizes[s];
        if (!(ledger[e.bc] > 0)) return false;
        if (c.oneSize) return true;
        const ck = `${c.cat}|${s}`;
        return (sh.P.catSize[ck] || 0) > 0 || (model.netCatSize[ck] || 0) > 0; // a size nobody sells anywhere is never sent
      })
      .sort((a, b) => sizeRank(a) - sizeRank(b));

  const rankKey = (sh: ShopState, c: Colourway): number[] => {
    const dd = sh.P.design[c.design] || { s30: 0, s90: 0, oh: 0 };
    const m = monthly(dd);
    const netM = (model.netDesign[c.design] || 0) / 3 / 9;
    const scarcity = (m + 0.05 * netM) / (dd.oh + 1);
    return [c.pct, c.depth, dd.s90 > 0 ? 1 : 0, scarcity, Math.min(c.nSizes, 4), c.age];
  };
  const cmp = (a: { k: number[]; c: Colourway }, b: { k: number[]; c: Colourway }) => {
    for (let i = 0; i < a.k.length; i++) if (a.k[i] !== b.k[i]) return b.k[i] - a.k[i];
    return a.c.key < b.c.key ? -1 : 1;
  };
  const pile = (sh: ShopState, c: Colourway) => {
    const dd = sh.P.design[c.design];
    if (!dd) return false;
    const m = monthly(dd);
    const cover = m > 0 ? dd.oh / m : dd.oh > 0 ? 99 : 0;
    return cover >= PILE_COVER_MO && dd.oh >= 6;
  };
  const ranked = (sh: ShopState, cat: string | null): Colourway[] => {
    const key = cat || "*";
    if (sh.ranked[key]) return sh.ranked[key];
    const pool = cat ? byCat[cat] || [] : elig;
    const arr = pool
      .filter((c) => !pile(sh, c))
      .map((c) => ({ c, k: rankKey(sh, c) }))
      .sort(cmp)
      .map((x) => x.c);
    sh.ranked[key] = arr;
    return arr;
  };
  const designCap = (sh: ShopState, c: Colourway, setUnits: number) => {
    const m = monthly(sh.P.design[c.design]);
    return c.oneSize ? Math.max(2, Math.ceil(2 * m)) : Math.max(setUnits, Math.ceil(2 * m));
  };
  const projected = (sh: ShopState, add: number) => sh.P.onhand + sh.P.incoming + sh.got + add;
  const whyText = (sh: ShopState, c: Colourway, pass: Pass, n: number) => {
    const bits: string[] = [];
    bits.push(pass === 0 ? "range: top category here" : pass === 1 ? "breadth: one set per colour" : pass === 2 ? "depth: another set of a colour already going" : "backfill: to reach your number");
    if (c.pct > 0) bits.push(`${c.pct}% bonus`);
    if (c.offer) bits.push(c.offer + (/b2g1/i.test(c.offer) ? "" : " off"));
    const sp = sh.share[c.cat];
    if (sp) bits.push(`${c.cat} = ${Math.round(sp * 100)}% of this shop's sales`);
    const dd = sh.P.design[c.design];
    bits.push(dd && dd.s90 > 0 ? `sold ${dd.s90} here in 90d` : "new to this shop");
    bits.push(c.oneSize ? "one-size" : `set of ${n} sizes`);
    return bits.join(" · ");
  };
  // one complete set of a colourway to a shop: every usable size once (or 1 unit of a one-size item)
  const takeSet = (sh: ShopState, c: Colourway, pass: Pass): number => {
    if (sh.capped) return 0;
    const sizes = usableSizes(sh, c);
    if (!sizes.length) return 0;
    if (!c.oneSize && sizes.length < MIN_SIZES) return 0;
    const units = c.oneSize ? 1 : sizes.length;
    if (sh.got + units > sh.hi) return 0;
    const have = sh.byDesign[c.design] || 0;
    if (have + units > designCap(sh, c, units)) return 0;
    if (sh.P.pmax && projected(sh, units) > sh.P.pmax) { sh.capped = true; return 0; }
    const take = c.oneSize ? [sizes[0]] : sizes;
    for (const s of take) {
      const e = c.sizes[s];
      ledger[e.bc] -= 1;
      const L = (sh.lines[e.bc] ||= {
        shop: sh.code, shop_name: sh.name, barcode: e.bc, design: c.design, desc: c.desc, item: c.item, cat: c.cat, colour: c.colour, size: s,
        units: 0, pct: c.pct, offer: c.offer, pass,
        why: whyText(sh, c, pass, c.oneSize ? 1 : sizes.length),
      });
      L.units += 1;
    }
    sh.got += units; sh.sets += 1; sh.byDesign[c.design] = have + units; sh.cws[c.key] = 1; sh.cats[c.cat] = 1;
    sh.catGot[c.cat] = (sh.catGot[c.cat] || 0) + units;
    sh.passes[pass] = (sh.passes[pass] || 0) + units;
    return units;
  };

  // PASS 0 - range: every shop (smallest number first) gets one set in each of its top-3 categories
  [...shopsArr].sort((a, b) => a.T - b.T || byOrder(a, b)).forEach((sh) => {
    const cats = Object.keys(sh.budget).sort((a, b) => sh.share[b] - sh.share[a]).slice(0, 3);
    for (const cat of cats) {
      const arr = ranked(sh, cat);
      for (const c of arr) {
        if (sh.cws[c.key]) continue;
        if (takeSet(sh, c, 0)) break;
      }
    }
  });

  // PASS 1 - breadth: the shop furthest from its floor first, its most under-served category next
  let iter = 0;
  while (iter++ < MAX_ITER) {
    const active = shopsArr.filter((s) => s.got < s.lo && !s.capped && !s.exhausted1);
    if (!active.length) break;
    active.sort((a, b) => (b.lo - b.got) / b.T - (a.lo - a.got) / a.T || a.T - b.T || byOrder(a, b));
    const sh = active[0];
    const cats = Object.keys(sh.budget).filter((cat) => !sh.ptr[cat + ":done"]);
    if (!cats.length) { sh.exhausted1 = true; continue; }
    cats.sort((a, b) => (sh.budget[b] - (sh.catGot[b] || 0)) / sh.budget[b] - (sh.budget[a] - (sh.catGot[a] || 0)) / sh.budget[a]);
    const cat = cats[0];
    if ((sh.catGot[cat] || 0) >= sh.budget[cat] && cats.length > 1) { sh.ptr[cat + ":done"] = 1; continue; }
    const arr = ranked(sh, cat);
    let p = sh.ptr[cat] || 0;
    let took = 0;
    while (p < arr.length) {
      const c = arr[p];
      p++;
      if (sh.cws[c.key]) continue;
      took = takeSet(sh, c, 1);
      if (took) break;
    }
    sh.ptr[cat] = p;
    if (!took) sh.ptr[cat + ":done"] = 1;
  }
  const truncated = iter >= MAX_ITER;

  // PASS 2 - depth: another complete set of colours already going to the shop
  shopsArr.forEach((sh) => {
    let guard = 0;
    while (sh.got < sh.lo && !sh.capped && guard++ < 500) {
      const cands = ranked(sh, null).filter((c) => sh.cws[c.key]);
      let moved = 0;
      for (let i = 0; i < cands.length && sh.got < sh.lo; i++) moved += takeSet(sh, cands[i], 2);
      if (!moved) break;
    }
  });
  // PASS 3 - backfill: anything eligible, ranked, one set at a time, until the number is reached or stock is out
  shopsArr.forEach((sh) => {
    let guard = 0;
    while (sh.got < sh.lo && !sh.capped && guard++ < 500) {
      const arr = ranked(sh, null);
      let moved = 0;
      for (let i = 0; i < arr.length && sh.got < sh.lo; i++) moved += takeSet(sh, arr[i], 3);
      if (!moved) break;
    }
  });

  const lines: Line[] = [];
  shopsArr.forEach((sh) => Object.values(sh.lines).forEach((l) => lines.push(l)));
  sortLines(lines);
  const shopsOut: ShopResult[] = shopsArr.map((sh) => {
    let bonus = 0;
    let sale = 0;
    Object.values(sh.lines).forEach((L) => {
      if (L.pct > 0) bonus += L.units;
      if (L.offer) sale += L.units;
    });
    const proj = projected(sh, 0);
    const status: ShopResult["status"] = sh.capped ? "capped" : sh.P.pmax && proj > sh.P.pmax ? "over-max" : sh.P.wc && proj > sh.P.wc ? "over-ceiling" : "ok";
    const shortfall = sh.got < sh.lo ? (sh.capped ? "stopped at the physical maximum" : "eligible stock ran out") : "";
    return {
      code: sh.code, name: sh.name, requested: sh.T, allocated: sh.got, lo: sh.lo, hi: sh.hi, sets: sh.sets,
      colourways: Object.keys(sh.cws).length, categories: Object.keys(sh.cats).length, bonus_units: bonus, sale_units: sale,
      on_hand: sh.P.onhand, incoming: sh.P.incoming, projected: proj, working_ceiling: sh.P.wc, physical_max: sh.P.pmax, status, shortfall, by_cat: sh.catGot,
    };
  });
  const totals = { units: 0, bonus_units: 0, sale_units: 0, lines: lines.length, requested: 0 };
  shopsOut.forEach((s) => {
    totals.units += s.allocated;
    totals.bonus_units += s.bonus_units;
    totals.sale_units += s.sale_units;
    totals.requested += s.requested;
  });
  return { lines, shops: shopsOut, totals, tol, generated: model.generated, ledger, truncated };
}

/**
 * The Red November launch fill: the red tables only. Every piece is slow by definition, so a shop is not held back by
 * its own sales mix. Colourways go out one complete size run at a time, biggest first, to the shop furthest from its number.
 */
export function allocateRed(model: Model, requests: Record<string, number>, opts: { overMax?: boolean } = {}): AllocResult {
  const overMax = !!opts.overMax;
  const ledger: Record<string, number> = {};
  const elig = model.cw.filter((c) => /^Red Rs/.test(c.offer || ""));
  elig.forEach((c) => Object.keys(c.sizes).forEach((s) => (ledger[c.sizes[s].bc] = c.sizes[s].avail)));

  type RedState = { code: string; name: string; P: ShopProfile; T: number; got: number; sets: number; lines: Record<string, Line>; cws: Record<string, 1>; cats: Record<string, 1>; catGot: Record<string, number>; capped: boolean };
  const st: Record<string, RedState> = {};
  for (const code of Object.keys(requests)) {
    const T = Math.round(num(requests[code]));
    const P = model.shops[code];
    if (!(T > 0) || !P) continue;
    st[code] = { code, name: P.name, P, T, got: 0, sets: 0, lines: {}, cws: {}, cats: {}, catGot: {}, capped: false };
  }
  const shopsArr = Object.values(st).sort((a, b) => SHOP_ORDER.indexOf(a.code) - SHOP_ORDER.indexOf(b.code));
  if (!shopsArr.length) {
    return { lines: [], shops: [], totals: { units: 0, bonus_units: 0, sale_units: 0, lines: 0, requested: 0 }, tol: 0, generated: model.generated, ledger, truncated: false, red: true, over_max: overMax };
  }
  const left = (c: Colourway) => Object.keys(c.sizes).reduce((u, s) => u + Math.max(0, ledger[c.sizes[s].bc]), 0);
  elig.sort((a, b) => left(b) - left(a) || (a.key < b.key ? -1 : 1));

  // the sizes still at the Factory, smallest first; one-size items go out 3 at a time
  const run = (c: Colourway): [string, number][] | null => {
    const sz = Object.keys(c.sizes).filter((s) => ledger[c.sizes[s].bc] > 0).sort((a, b) => sizeRank(a) - sizeRank(b));
    if (!sz.length) return null;
    if (c.oneSize) {
      const have = ledger[c.sizes[sz[0]].bc];
      return have >= 3 ? [[sz[0], 3]] : null;
    }
    return sz.length >= 2 ? sz.map((s) => [s, 1] as [string, number]) : null;
  };
  const give = (sh: RedState, c: Colourway, r: [string, number][]) => {
    const units = r.reduce((u, x) => u + x[1], 0);
    if (sh.got + units > sh.T) return 0;
    if (!overMax && sh.P.pmax && sh.P.onhand + sh.P.incoming + sh.got + units > sh.P.pmax) { sh.capped = true; return 0; }
    for (const [s, n] of r) {
      const e = c.sizes[s];
      ledger[e.bc] -= n;
      const L = (sh.lines[e.bc] ||= {
        shop: sh.code, shop_name: sh.name, barcode: e.bc, design: c.design, desc: c.desc, item: c.item, cat: c.cat, colour: c.colour, size: s,
        units: 0, pct: c.pct, offer: c.offer, pass: 1,
        why: `${c.offer} table · ${c.oneSize ? "pack of 3" : "size run"} · share of the November target`,
      });
      L.units += n;
    }
    sh.got += units; sh.sets += 1; sh.cws[c.key] = 1; sh.cats[c.cat] = 1; sh.catGot[c.cat] = (sh.catGot[c.cat] || 0) + units;
    return units;
  };

  let guard = 0;
  let moved = true;
  while (moved && guard++ < 200) {
    moved = false;
    for (const c of elig) {
      const r = run(c);
      if (!r) continue;
      const want = shopsArr
        .filter((sh) => !sh.capped && sh.got < sh.T)
        .sort((a, b) => (b.T - b.got) / b.T - (a.T - a.got) / a.T || (a.cws[c.key] ? 1 : 0) - (b.cws[c.key] ? 1 : 0));
      for (const sh of want) {
        if (give(sh, c, r)) { moved = true; break; }
      }
    }
  }

  const lines: Line[] = [];
  shopsArr.forEach((sh) => Object.values(sh.lines).forEach((l) => lines.push(l)));
  sortLines(lines);
  const shopsOut: ShopResult[] = shopsArr.map((sh) => {
    const proj = sh.P.onhand + sh.P.incoming + sh.got;
    const status: ShopResult["status"] = sh.capped ? "capped" : sh.P.pmax && proj > sh.P.pmax ? "over-max" : sh.P.wc && proj > sh.P.wc ? "over-ceiling" : "ok";
    return {
      code: sh.code, name: sh.name, requested: sh.T, allocated: sh.got, lo: sh.T, hi: sh.T, sets: sh.sets,
      colourways: Object.keys(sh.cws).length, categories: Object.keys(sh.cats).length, bonus_units: 0, sale_units: sh.got,
      on_hand: sh.P.onhand, incoming: sh.P.incoming, projected: proj, working_ceiling: sh.P.wc, physical_max: sh.P.pmax, status,
      shortfall: sh.got < sh.T * 0.9 ? (sh.capped ? "stopped at the physical maximum" : "red stock at the Factory ran out") : "",
      by_cat: sh.catGot,
    };
  });
  const totals = { units: 0, bonus_units: 0, sale_units: 0, lines: lines.length, requested: 0 };
  shopsOut.forEach((s) => {
    totals.units += s.allocated;
    totals.sale_units += s.sale_units;
    totals.requested += s.requested;
  });
  return { lines, shops: shopsOut, totals, tol: 0, generated: model.generated, ledger, truncated: false, red: true, over_max: overMax };
}

function sortLines(lines: Line[]) {
  lines.sort(
    (a, b) =>
      SHOP_ORDER.indexOf(a.shop) - SHOP_ORDER.indexOf(b.shop) ||
      (a.cat + a.design + a.colour).localeCompare(b.cat + b.design + b.colour) ||
      sizeRank(a.size) - sizeRank(b.size),
  );
}
