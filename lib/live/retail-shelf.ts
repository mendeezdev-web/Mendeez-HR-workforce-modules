import { getPool } from "@/lib/api/gtech";
import { readAppConfig } from "@/lib/live/app-config";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";
import { shopByCode } from "@/lib/shops";

const FALLBACK_KEY = "retail-shelf";
const FRESH_MS = 60_000;
const CENTRAL = "00100020001";
const ECOM = "00100010019";
const TOL = 10;
const LAST = 3;

type Offer = { code: string; label: string; red: boolean };
type Design = { offer: string; price: number; ticket: number; name: string; category: string };
type Promo = { entry: string; type: string; name: string; start: string; end: string; per: number; amount: number; flat: number };
type Till = { kind: "B2G1" | "PRICE"; price: number; label: string; entry: string; rank: number };

export type ShelfOffer = { code: string; label: string; short: string };
export type ShelfShop = {
  code: string;
  name: string;
  territory: string | null;
  pieces: number[];
  redPieces: number;
  redDesigns: number;
  lastPieces: number;
  b2g1: number;
  oldWinter: number;
};
export type ShelfProblem = { design: string; name: string; list: string; till: string; status: "missing" | "wrong" | "full" | "noTicket"; pieces: number; entry: string | null };
export type ShelfItem = { design: string; name: string; category: string; offer: string; label: string; pieces: number; sizes: string; last: boolean };
export type ShelfPromo = { entry: string; name: string; type: string; ends: string; designs: number };
export type RetailShelf = {
  checkDay: string;
  launch: string;
  offers: ShelfOffer[];
  shops: ShelfShop[];
  territories: { key: string; label: string }[];
  central: number[];
  counts: { ok: number; missing: number; wrong: number; full: number; noTicket: number };
  problems: ShelfProblem[];
  promos: ShelfPromo[];
  items: ShelfItem[];
};

type Built = Omit<RetailShelf, "items"> & { byShop: Map<string, ShelfItem[]> };

let cache: { at: number; data: Built } | null = null;

function n(value: unknown) {
  const x = Number(value);
  return Number.isFinite(x) ? x : 0;
}

function pktToday() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function addDays(iso: string, days: number) {
  const date = new Date(iso + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function designOk(value: string) {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,40}$/.test(value);
}

function offerOk(value: string) {
  return /^[A-Z][A-Z0-9]{1,8}$/.test(value);
}

function shortLabel(code: string, label: string) {
  const match = /^R(\d+)$/.exec(code);
  if (!match) return label;
  return "Rs " + Number(match[1]).toLocaleString("en-PK");
}

function isShelf(type: string) {
  return /buy 2 get 1/i.test(type) || /sale|flat discount|^discount$/i.test(type);
}

function sizeRank(size: string) {
  const key = size.toUpperCase().split("/")[0].trim();
  const letters: Record<string, number> = { XXS: 1, XS: 2, S: 3, M: 4, L: 5, XL: 6, XXL: 7, "2XL": 7, XXXL: 8, "3XL": 8, "4XL": 9, "5XL": 10 };
  if (letters[key] != null) return letters[key];
  const num = parseInt(key, 10);
  return Number.isNaN(num) ? 900 : 100 + num;
}

function sizeText(sizes: Record<string, number>) {
  const keys = Object.keys(sizes).filter((size) => sizes[size] > 0 && !/^(pcs|pc|mix|free|free size|os|one size|std|-|)$/i.test(size.trim()));
  return keys.sort((a, b) => sizeRank(a) - sizeRank(b)).map((size) => `${size} ${sizes[size]}`).join(" · ");
}

async function loadLists() {
  const sale = await readAppConfig<Record<string, unknown>>("red_november");
  const book = await readAppConfig<Record<string, unknown>>("red_november_offers");
  if (!sale || !book) return null;
  const launch = String(sale.launch || "");
  const stores = Object.entries((sale.stores || {}) as Record<string, { name?: unknown }>).
    filter(([code]) => shopByCode(code)).
    map(([code, row]) => ({ code, name: String(row?.name || shopByCode(code)?.name || code) }));
  const territories = Object.entries((sale.territories || {}) as Record<string, { label?: unknown; shops?: unknown[] }>).map(([key, row]) => ({
    key,
    label: String(row?.label || key),
    shops: (row?.shops || []).map(String),
  }));
  const labels = (book.offers || {}) as Record<string, unknown>;
  const offers: Offer[] = Object.entries(labels)
    .filter(([code]) => offerOk(code))
    .map(([code, label]) => ({ code, label: String(label || code), red: /^R\d+$/.test(code) }))
    .sort((a, b) => {
      const left = /^R(\d+)$/.exec(a.code);
      const right = /^R(\d+)$/.exec(b.code);
      if (left && right) return Number(left[1]) - Number(right[1]);
      return a.code.localeCompare(b.code);
    });
  const known = new Set(offers.map((offer) => offer.code));
  const designs = new Map<string, Design>();
  for (const [design, row] of Object.entries((book.designs || {}) as Record<string, { o?: unknown; p?: unknown; t?: unknown; n?: unknown; c?: unknown }>)) {
    const offer = String(row?.o || "");
    if (!designOk(design) || !known.has(offer)) continue;
    designs.set(design, { offer, price: n(row?.p), ticket: n(row?.t), name: String(row?.n || ""), category: String(row?.c || "") });
  }
  return { launch, stores, territories, offers, designs };
}

function tillOffer(promos: Promo[], ticket: number, day: string): Till | null {
  const live = promos.filter((promo) => promo.start <= day && promo.end >= day && isShelf(promo.type));
  let best: Till | null = null;
  for (const promo of live) {
    let offer: Till | null = null;
    if (/buy 2 get 1/i.test(promo.type)) offer = { kind: "B2G1", price: ticket, label: "Buy 2 Get 1", entry: promo.entry, rank: 33.3 };
    else if (promo.flat > 0) offer = { kind: "PRICE", price: Math.round(promo.flat), label: "flat " + Math.round(promo.flat), entry: promo.entry, rank: 0 };
    else if (promo.per > 0) offer = { kind: "PRICE", price: Math.round(ticket * (1 - promo.per / 100)), label: Math.round(promo.per * 100) / 100 + "% off", entry: promo.entry, rank: 0 };
    else if (promo.amount > 0) offer = { kind: "PRICE", price: Math.round(ticket - promo.amount), label: Math.round(promo.amount) + " off", entry: promo.entry, rank: 0 };
    if (!offer) continue;
    if (offer.kind === "PRICE") offer.rank = ticket > 0 ? 100 * (1 - offer.price / ticket) : 100;
    if (!best || offer.rank > best.rank) best = offer;
  }
  return best;
}

function verdict(design: Design, till: Till | null, ticket: number) {
  if (design.offer === "HOLD") return null;
  if (design.offer === "FULL") return till ? { status: "full" as const, got: till.label, entry: till.entry } : { status: "ok" as const, got: "", entry: null };
  if (design.offer === "B2G1") {
    if (!till) return { status: "missing" as const, got: "No offer on the till", entry: null };
    if (till.kind === "B2G1") return { status: "ok" as const, got: till.label, entry: till.entry };
    return { status: "wrong" as const, got: till.label, entry: till.entry };
  }
  if (!till && ticket > 0 && ticket <= design.price) return { status: "ok" as const, got: "Ticket already at the table", entry: null };
  if (!till) return { status: "missing" as const, got: "No offer on the till", entry: null };
  if (till.kind === "B2G1") return { status: "wrong" as const, got: "Buy 2 Get 1", entry: till.entry };
  if (!(ticket > 0)) return { status: "noTicket" as const, got: till.label, entry: till.entry };
  return Math.abs(till.price - design.price) <= TOL
    ? { status: "ok" as const, got: till.label, entry: till.entry }
    : { status: "wrong" as const, got: till.label, entry: till.entry };
}

export async function getRetailShelf(shop = ""): Promise<RetailShelf | null> {
  if (!cache || Date.now() - cache.at >= FRESH_MS) {
    const data = await loadShelf();
    if (!data) return null;
    cache = { at: Date.now(), data };
  }
  const { byShop, ...board } = cache.data;
  return { ...board, items: shop ? byShop.get(shop) || [] : [] };
}

async function loadShelf(): Promise<Built | null> {
  const lists = await loadLists();
  if (!lists) {
    markFallback(FALLBACK_KEY, "The Red November sale list is not available from the app store, so the sale tables are not shown.");
    return null;
  }
  clearFallback(FALLBACK_KEY);
  const { launch, stores, territories, offers, designs } = lists;
  const today = pktToday();
  const checkDay = today < launch ? launch : today;
  const horizon = addDays(today, 5);
  const list = [...designs.keys()].map((design) => `'${design}'`).join(",") || "''";
  const shopIn = stores.map((store) => `'${store.code}'`).join(",");
  const db = await getPool();
  const request = db.request();
  request.timeout = 120000;
  const batch = await request.query(`
    SELECT b.Location loc, LTRIM(RTRIM(m.design)) dn, LTRIM(RTRIM(ISNULL(m.size,''))) sz,
      CAST(SUM(b.OpQty+b.PurQty+b.StockIn+b.Adjustment-b.NetSales-b.StockOut-b.Hold) AS float) units
    FROM FinishGoodsStockBalance b
    JOIN (
      SELECT Barcode, MAX(NULLIF(LTRIM(RTRIM(DesignNo)),'')) design, MAX(NULLIF(LTRIM(RTRIM(Sizes)),'')) size
      FROM MasterData GROUP BY Barcode
    ) m ON m.Barcode=b.Barcode
    WHERE b.Location IN (${shopIn},'${CENTRAL}','${ECOM}') AND LTRIM(RTRIM(m.design)) IN (${list})
    GROUP BY b.Location, LTRIM(RTRIM(m.design)), LTRIM(RTRIM(ISNULL(m.size,'')))
    HAVING SUM(b.OpQty+b.PurQty+b.StockIn+b.Adjustment-b.NetSales-b.StockOut-b.Hold)>0;

    SELECT LTRIM(RTRIM(DesignNo)) dn, CAST(MAX(ISNULL(Price,0)) AS float) ticket
    FROM MasterData
    WHERE LTRIM(RTRIM(DesignNo)) IN (${list})
    GROUP BY LTRIM(RTRIM(DesignNo));

    SELECT LTRIM(RTRIM(d.DesignNo)) dn, LTRIM(RTRIM(m.EntryNo)) entry, LTRIM(RTRIM(m.PromotionType)) ptype, LTRIM(RTRIM(m.Promotion)) pname,
      CONVERT(char(10), m.StartDate, 126) st, CONVERT(char(10), m.EndDate, 126) en,
      CAST(ISNULL(d.DiscPer,0) AS float) per, CAST(ISNULL(d.DiscAmount,0) AS float) amt, CAST(ISNULL(d.FlatPrice,0) AS float) flat
    FROM tblPromotionMst m
    JOIN tblPromotionDesign d ON d.EntryNo=m.EntryNo
    WHERE CAST(m.EndDate AS date)>='${today}' AND CAST(m.StartDate AS date)<='${horizon}'
      AND LTRIM(RTRIM(d.DesignNo)) IN (${list});
  `);
  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const stock = new Map<string, Record<string, number>>();
  for (const row of sets[0] || []) {
    const loc = String(row.loc || "");
    const design = String(row.dn || "");
    const size = String(row.sz || "-") || "-";
    const key = `${loc}|${design}`;
    const sizes = stock.get(key) || {};
    sizes[size] = (sizes[size] || 0) + Math.round(n(row.units));
    stock.set(key, sizes);
  }
  const tickets = new Map<string, number>();
  for (const row of sets[1] || []) tickets.set(String(row.dn || ""), n(row.ticket));
  const promos = new Map<string, Promo[]>();
  const promoInfo = new Map<string, { name: string; type: string; ends: string }>();
  for (const row of sets[2] || []) {
    const design = String(row.dn || "");
    const entry = String(row.entry || "");
    const promo = {
      entry,
      type: String(row.ptype || ""),
      name: String(row.pname || ""),
      start: String(row.st || "").slice(0, 10),
      end: String(row.en || "").slice(0, 10),
      per: n(row.per),
      amount: n(row.amt),
      flat: n(row.flat),
    };
    promos.set(design, [...(promos.get(design) || []), promo]);
    if (entry && !promoInfo.has(entry)) promoInfo.set(entry, { name: promo.name, type: promo.type, ends: promo.end });
  }

  const red = offers.filter((offer) => offer.red);
  const labelOf = new Map(offers.map((offer) => [offer.code, offer.label]));
  const counts = { ok: 0, missing: 0, wrong: 0, full: 0, noTicket: 0 };
  const problems: ShelfProblem[] = [];
  const entryCount = new Map<string, number>();
  const piecesOf = (loc: string, design: string) => Object.values(stock.get(`${loc}|${design}`) || {}).reduce((sum, qty) => sum + qty, 0);
  for (const [design, row] of designs) {
    const ticket = tickets.get(design) || row.ticket;
    const till = tillOffer(promos.get(design) || [], ticket, checkDay);
    const result = verdict(row, till, ticket);
    if (!result) continue;
    if (result.status === "ok") counts.ok += 1;
    else if (result.status === "missing") counts.missing += 1;
    else if (result.status === "wrong") counts.wrong += 1;
    else if (result.status === "full") counts.full += 1;
    else counts.noTicket += 1;
    if (result.status === "ok") continue;
    const pieces = stores.reduce((sum, store) => sum + piecesOf(store.code, design), 0) + piecesOf(CENTRAL, design) + piecesOf(ECOM, design);
    problems.push({ design, name: row.name, list: labelOf.get(row.offer) || row.offer, till: result.got, status: result.status, pieces, entry: result.entry });
    if (result.entry) entryCount.set(result.entry, (entryCount.get(result.entry) || 0) + 1);
  }
  problems.sort((a, b) => b.pieces - a.pieces);

  const byShop = new Map<string, ShelfItem[]>();
  const shops: ShelfShop[] = stores.map((store) => {
    const items: ShelfItem[] = [];
    const pieces = red.map(() => 0);
    let redDesigns = 0;
    let lastPieces = 0;
    let b2g1 = 0;
    let oldWinter = 0;
    for (const [design, row] of designs) {
      if (row.offer === "ECOM50" || row.offer === "HOLD") continue;
      const qty = piecesOf(store.code, design);
      if (qty <= 0) continue;
      const redIndex = red.findIndex((offer) => offer.code === row.offer);
      if (redIndex >= 0) {
        pieces[redIndex] += qty;
        redDesigns += 1;
        if (qty <= LAST) lastPieces += 1;
      }
      if (row.offer === "B2G1") b2g1 += qty;
      if (row.offer === "OW50") oldWinter += qty;
      items.push({
        design,
        name: row.name,
        category: row.category,
        offer: row.offer,
        label: labelOf.get(row.offer) || row.offer,
        pieces: qty,
        sizes: sizeText(stock.get(`${store.code}|${design}`) || {}),
        last: redIndex >= 0 && qty <= LAST,
      });
    }
    items.sort((a, b) => b.pieces - a.pieces || a.design.localeCompare(b.design));
    byShop.set(store.code, items);
    return {
      code: store.code,
      name: store.name,
      territory: territories.find((area) => area.shops.includes(store.code))?.key || null,
      pieces,
      redPieces: pieces.reduce((sum, qty) => sum + qty, 0),
      redDesigns,
      lastPieces,
      b2g1,
      oldWinter,
    };
  });
  const central = red.map((offer) => {
    let total = 0;
    for (const [design, row] of designs) if (row.offer === offer.code) total += piecesOf(CENTRAL, design);
    return total;
  });
  return {
    checkDay,
    launch,
    offers: red.map((offer) => ({ code: offer.code, label: offer.label, short: shortLabel(offer.code, offer.label) })),
    shops,
    territories: territories.map((area) => ({ key: area.key, label: area.label })),
    central,
    counts,
    problems,
    promos: [...entryCount.entries()].map(([entry, designs]) => ({ entry, designs, ...(promoInfo.get(entry) || { name: "", type: "", ends: "" }) })).sort((a, b) => b.designs - a.designs),
    byShop,
  };
}

