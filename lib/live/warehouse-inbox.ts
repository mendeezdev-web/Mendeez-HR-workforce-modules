import { loadDemandBook } from "@/lib/live/outlet-demand";
import { getOutletInventoryFeed } from "@/lib/live/outlet-inventory-feed";
import { getStockLookup } from "@/lib/live/stock-lookup-feed";
import { SHOPS, shopByCode } from "@/lib/shops";

/** the demand book is read from app_demands (see outlet-demand); stock and outlets are live feeds */
const FRESH_MS = 60_000;
const CENTRAL: Record<string, string> = { "00100020001": "Factory", "00100010019": "E-commerce", "00100010005": "TWH inventory" };
const OPEN = ["requested", "approved", "on_way"];
const VIEWS = ["open", "requested", "approved", "on_way", "closed", "all"] as const;
const KINDS = ["all", "stock", "supply"] as const;

export const INBOX_VIEWS = VIEWS;
export const INBOX_KINDS = KINDS;
export const INBOX_VIEW_LABEL: Record<(typeof VIEWS)[number], string> = {
  open: "Open",
  requested: "Pending verification",
  approved: "Verified",
  on_way: "On the way",
  closed: "Closed",
  all: "All",
};
export const INBOX_KIND_LABEL: Record<(typeof KINDS)[number], string> = { all: "Stock and supplies", stock: "Stock", supply: "Supplies" };
export const INBOX_STATUS: Record<string, string> = {
  requested: "Pending verification",
  approved: "Verified",
  declined: "Not approved",
  on_way: "Processing · on the way",
  received: "Completed",
  cancelled: "Cancelled",
};

type Raw = Record<string, unknown>;
type Line = { size: string; qty: number; here: number; central: number; shops: number };
type Row = {
  id: number;
  version: number;
  shop: string;
  shopCode: string;
  kind: string;
  title: string;
  detail: string;
  asked: number;
  note: string;
  urgent: boolean;
  status: string;
  created: string;
  verdict: string;
  reason: string;
  lines: Line[];
  repeats: number;
};

type Pack = { at: number; demands: Raw[]; stockAt: string; lookup: Map<string, Raw>; variants: Map<string, Raw>; outlets: Map<string, { oh: number; s30: number; s90: number; stage: string; cat: string; net30: number }> };
let cache: Pack | null = null;

function text(value: unknown, max = 160) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.includes("@") ? "" : raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function load(): Promise<Pack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  try {
    const book = await loadDemandBook();
    if (!book) return null;
    const lookup = await getStockLookup();
    const outlets = await getOutletInventoryFeed();
    const byDesign = new Map<string, Raw>();
    for (const item of lookup.designs) byDesign.set(item.d.toUpperCase(), item);
    const byVariant = new Map<string, Raw>();
    for (const item of lookup.variants) byVariant.set(`${item.d.toUpperCase()}|${item.col.toUpperCase()}`, item);
    const byOutlet = new Map<string, { oh: number; s30: number; s90: number; stage: string; cat: string; net30: number }>();
    const items = outlets.items as unknown as Record<string, Raw[]>;
    for (const rows of Object.values(items)) {
      for (const item of rows || []) {
        const key = text(item.d, 40).toUpperCase();
        const current = byOutlet.get(key) || { oh: 0, s30: 0, s90: 0, stage: "", cat: "", net30: 0 };
        current.net30 += num(item.s30);
        byOutlet.set(key, current);
      }
    }
    for (const [code, rows] of Object.entries(items)) {
      for (const item of rows || []) {
        const key = `${text(item.d, 40).toUpperCase()}@${code}`;
        byOutlet.set(key, { oh: num(item.oh), s30: num(item.s30), s90: num(item.s90), stage: text(item.stage, 20), cat: text(item.cat, 40), net30: byOutlet.get(text(item.d, 40).toUpperCase())?.net30 || 0 });
      }
    }
    cache = { at: Date.now(), demands: book.rows as Raw[], stockAt: text(lookup.refreshed_at, 20), lookup: byDesign, variants: byVariant, outlets: byOutlet };
    return cache;
  } catch {
    return null;
  }
}

function held(rec: Raw | undefined, shop: string, size: string) {
  let here = 0;
  let central = 0;
  let shops = 0;
  const sizes = ((rec?.loc || {}) as Record<string, { q?: number; sz?: Record<string, number> }>);
  for (const [code, slot] of Object.entries(sizes)) {
    const map = slot.sz && Object.keys(slot.sz).length ? slot.sz : { "": num(slot.q) };
    const qty = num(map[size] ?? map[size.toUpperCase()] ?? 0);
    if (qty <= 0) continue;
    if (code === shop) here += qty;
    else if (CENTRAL[code]) central += qty;
    else if (shopByCode(code)) shops += qty;
  }
  return { here, central, shops };
}

function advise(row: Raw, pack: Pack) {
  if (row.kind !== "stock") return { verdict: "", reason: "", lines: [] as Line[] };
  const items = Array.isArray(row.items) && row.items.length ? row.items as Raw[] : row.design ? [row] : [];
  const lines: Line[] = [];
  let verdict = "ok";
  let reason = "";
  const rank = { ok: 0, why: 1, no: 2 };
  for (const item of items) {
    const design = text(item.design || row.design, 40).toUpperCase();
    const colour = text(item.colour || item.col || row.colour, 40).toUpperCase();
    const rec = pack.variants.get(`${design}|${colour}`) || pack.lookup.get(design);
    const shop = pack.outlets.get(`${design}@${text(row.store_code, 20)}`);
    const network = pack.outlets.get(design);
    const oh = shop?.oh || 0;
    const s90 = shop?.s90 || 0;
    const cover = s90 > 0 ? Math.round((oh / (s90 / 3)) * 10) / 10 : oh > 0 ? 99 : 0;
    const asked = (Array.isArray(item.lines) ? item.lines : Array.isArray(row.lines) ? row.lines : []) as Raw[];
    const sized = asked.map((line) => {
      const size = text(line.size, 20).toUpperCase();
      const qty = num(line.qty);
      const place = held(rec, text(row.store_code, 20), size);
      lines.push({ size, qty, ...place });
      return { size, qty, ...place, avail: place.central + place.shops };
    });
    const avail = sized.reduce((sum, line) => sum + line.avail, 0);
    const allHeld = sized.length > 0 && sized.every((line) => line.here >= line.qty);
    const anyEmpty = sized.some((line) => line.here <= 0);
    const perfume = /perfume/i.test(shop?.cat || "");
    let next = "why";
    let why = `${oh} pieces here, ${cover >= 99 ? "no sales in 90 days" : `${cover} months of cover`} (${s90} sold in 90 days).`;
    if (!rec && !shop) { next = "why"; why = "This design is not in the stock list. Check the number with the shop."; }
    else if (avail <= 0) { next = "no"; why = "Nothing to send. It is not at the factory, e-commerce, or another shop."; }
    else if (perfume && oh < 4 && (network?.net30 || 0) > 0) { next = "ok"; why = `A perfume shelf should hold 4. This shop shows ${oh}.`; }
    else if (allHeld && (cover >= 3 || s90 <= 0)) { next = "no"; why = s90 > 0 ? `The shop already holds the sizes asked for (${oh} pieces, ${cover} months of cover).` : `The shop already holds the sizes asked for (${oh} pieces) and sold none in 90 days.`; }
    else if (shop?.stage === "dead" && (network?.net30 || 0) <= 0) { next = "no"; why = "Dead at this shop and not selling anywhere else in 30 days."; }
    else if ((s90 >= 3 || (shop?.s30 || 0) >= 1) && (anyEmpty || cover < 1.5)) { next = "ok"; why = anyEmpty ? `It sells here (${s90} in 90 days) and a size asked for is empty.` : `It sells here (${s90} in 90 days) with ${cover} months of cover.`; }
    else if (s90 <= 0 && oh <= 0) { next = "why"; why = (network?.net30 || 0) > 0 ? `None sold here in 90 days. ${network?.net30} sold in 30 days across the shops.` : "None sold here in 90 days, and it is not selling elsewhere."; }
    else if (allHeld) { next = "why"; why = `The shop already holds the sizes asked for (${oh} pieces, ${cover >= 99 ? "no sales in 90 days" : `${cover} months of cover`}).`; }
    const short = sized.filter((line) => line.avail < line.qty);
    if (short.length && avail > 0) why += ` Short now: ${short.map((line) => `${line.size || "pcs"} only ${line.avail} of ${line.qty}`).join(", ")}.`;
    if (rank[next as "ok" | "why" | "no"] >= rank[verdict as "ok" | "why" | "no"]) { verdict = next; reason = why; }
  }
  const label = verdict === "ok" ? "Looks okay" : verdict === "no" ? "Should not send" : "Check first";
  return { verdict: label, reason, lines };
}

function rowOf(row: Raw, pack: Pack, all: Raw[]): Row {
  const code = text(row.store_code, 20);
  const shop = shopByCode(code)?.name || text(row.store_name, 60) || code;
  const stock = row.kind === "stock";
  const advice = advise(row, pack);
  const items = Array.isArray(row.items) ? row.items as Raw[] : [];
  const title = stock
    ? items.map((item) => text(item.name || item.design, 80)).filter(Boolean).join(", ") || text(row.name || row.design, 80)
    : text(row.item, 120);
  const detail = stock
    ? items.map((item) => [text(item.design, 40), text(item.colour, 40)].filter(Boolean).join(" · ")).join(" · ")
    : [text(row.category, 60), text(row.unit, 20)].filter(Boolean).join(" · ");
  const asked = stock
    ? advice.lines.reduce((sum, line) => sum + line.qty, 0) || items.reduce((sum, item) => sum + (Array.isArray(item.lines) ? (item.lines as Raw[]).reduce((n, line) => n + num(line.qty), 0) : num(item.qty)), 0)
    : num(row.qty);
  const key = text(row.item, 80).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const since = Date.now() - 60 * 86400000;
  const repeats = stock || !key ? 0 : all.filter((other) => other !== row && other.kind === "supply" && text(other.store_code, 20) === code && text(other.item, 80).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === key && Date.parse(String(other.created_at || "")) >= since && other.status !== "cancelled").length;
  return {
    id: num(row.id),
    version: num(row.version) || 1,
    shop,
    shopCode: code,
    kind: stock ? "stock" : "supply",
    title: title || "Request",
    detail,
    asked,
    note: text(row.note, 200),
    urgent: row.priority === "urgent",
    status: text(row.status, 20),
    created: text(row.created_at, 10),
    verdict: advice.verdict,
    reason: advice.reason,
    lines: advice.lines,
    repeats,
  };
}

export function inboxHref(next: { view?: string; kind?: string; shop?: string }) {
  const params = new URLSearchParams();
  if (next.view && next.view !== "open") params.set("view", next.view);
  if (next.kind && next.kind !== "all") params.set("kind", next.kind);
  if (next.shop) params.set("shop", next.shop);
  const text = params.toString();
  return text ? `/warehouse/inbox?${text}` : "/warehouse/inbox";
}

export async function getWarehouseInbox(raw: { view?: string; kind?: string; shop?: string; q?: string }) {
  const view = (VIEWS as readonly string[]).includes(raw.view || "") ? raw.view as (typeof VIEWS)[number] : "open";
  const kind = (KINDS as readonly string[]).includes(raw.kind || "") ? raw.kind as (typeof KINDS)[number] : "all";
  const shop = shopByCode(String(raw.shop || "")) ? String(raw.shop) : "";
  const q = text(raw.q, 80).toLowerCase();
  const empty = { view, kind, shop, q, stockAt: "", error: "", pending: 0, verified: 0, moving: 0, done: 0, rows: [] as Row[] };
  const pack = await load();
  if (!pack) return { ...empty, error: "The demand list is not on this server." };
  const today = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
  const cutoff = new Date(Date.parse(today + "T00:00:00Z") - 30 * 86400000).toISOString().slice(0, 10);
  const rows = pack.demands.map((row) => rowOf(row, pack, pack.demands));
  return {
    ...empty,
    stockAt: pack.stockAt,
    pending: rows.filter((row) => row.status === "requested").length,
    verified: rows.filter((row) => row.status === "approved").length,
    moving: rows.filter((row) => row.status === "on_way").length,
    done: rows.filter((row) => row.status === "received" && row.created >= cutoff).length,
    rows: rows.filter((row) => {
      if (shop && row.shopCode !== shop) return false;
      if (kind !== "all" && row.kind !== kind) return false;
      if (view === "open" && !OPEN.includes(row.status)) return false;
      if (view === "closed" && OPEN.includes(row.status)) return false;
      if (view !== "open" && view !== "closed" && view !== "all" && row.status !== view) return false;
      if (!q) return true;
      return `${row.shop} ${row.title} ${row.detail} ${row.id}`.toLowerCase().includes(q);
    }).sort((a, b) => Number(OPEN.includes(b.status)) - Number(OPEN.includes(a.status)) || b.created.localeCompare(a.created) || b.id - a.id),
  };
}

export function inboxShops() {
  return SHOPS;
}
