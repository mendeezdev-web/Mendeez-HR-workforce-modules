import { FRESH_MS_1_MIN, INBOX_STATUS, SHOPS, SUPPLY_KINDS, WAREHOUSE_INBOX_CENTRAL, WAREHOUSE_INBOX_OPEN, WAREHOUSE_INBOX_VIEWS } from "@/lib/constants";
import type { RawRecord, WarehouseInboxItem, WarehouseInboxLine, WarehouseInboxPack, WarehouseInboxRow } from "@/lib/types";
import { loadDemandBook } from "@/lib/live/outlet-demand";
import { getOutletInventoryFeed } from "@/lib/live/outlet-inventory-feed";
import { getStockLookup } from "@/lib/live/stock-lookup-feed";
import { shopByCode } from "@/lib/shops";
import { CodeText } from "@/lib/services/csv";

let cache: WarehouseInboxPack | null = null;

function text(value: unknown, max = 160) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.includes("@") ? "" : raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function load(): Promise<WarehouseInboxPack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS_1_MIN) return cache;
  try {
    const book = await loadDemandBook();
    if (!book) return null;
    const lookup = await getStockLookup();
    const outlets = await getOutletInventoryFeed();
    const byDesign = new Map<string, RawRecord>();
    for (const item of lookup.designs) byDesign.set(item.d.toUpperCase(), item);
    const byVariant = new Map<string, RawRecord>();
    for (const item of lookup.variants) byVariant.set(`${item.d.toUpperCase()}|${item.col.toUpperCase()}`, item);
    const byOutlet = new Map<string, { oh: number; s30: number; s90: number; stage: string; cat: string; net30: number }>();
    const items = outlets.items as unknown as Record<string, RawRecord[]>;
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
    cache = { at: Date.now(), demands: book.rows as RawRecord[], stockAt: text(lookup.refreshed_at, 20), lookup: byDesign, variants: byVariant, outlets: byOutlet };
    return cache;
  } catch {
    return null;
  }
}

function held(rec: RawRecord | undefined, shop: string, size: string) {
  let here = 0;
  let central = 0;
  let shops = 0;
  const sizes = ((rec?.loc || {}) as Record<string, { q?: number; sz?: Record<string, number> }>);
  for (const [code, slot] of Object.entries(sizes)) {
    const map = slot.sz && Object.keys(slot.sz).length ? slot.sz : { "": num(slot.q) };
    const qty = num(map[size] ?? map[size.toUpperCase()] ?? 0);
    if (qty <= 0) continue;
    if (code === shop) here += qty;
    else if (WAREHOUSE_INBOX_CENTRAL[code]) central += qty;
    else if (shopByCode(code)) shops += qty;
  }
  return { here, central, shops };
}

/** A size line's barcode: the one saved with the request, else the stock list's for that colour and size. */
function barcodeOf(line: RawRecord, rec: RawRecord | undefined, size: string) {
  const saved = text(line.bc ?? line.barcode, 30);
  if (saved) return saved;
  const sizes = (rec?.sizes || {}) as Record<string, string>;
  const found = sizes[size] ?? sizes[size.toUpperCase()];
  if (found) return text(found, 30);
  const all = Array.isArray(rec?.bcs) ? (rec.bcs as string[]) : [];
  return !size && all.length === 1 ? text(all[0], 30) : "";
}

function verdictLabel(verdict: string) {
  return verdict === "ok" ? "Looks okay" : verdict === "no" ? "Should not send" : "Check first";
}

function advise(row: RawRecord, pack: WarehouseInboxPack) {
  if (row.kind !== "stock") return { verdict: "", reason: "", lines: [] as WarehouseInboxLine[], items: [] as WarehouseInboxItem[] };
  const items = Array.isArray(row.items) && row.items.length ? row.items as RawRecord[] : row.design ? [row] : [];
  const lines: WarehouseInboxLine[] = [];
  const perItem: WarehouseInboxItem[] = [];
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
    const asked = (Array.isArray(item.lines) ? item.lines : Array.isArray(row.lines) ? row.lines : []) as RawRecord[];
    const sized = asked.map((line) => {
      const size = text(line.size, 20).toUpperCase();
      const qty = num(line.qty);
      const place = held(rec, text(row.store_code, 20), size);
      const bc = barcodeOf(line, rec, size);
      lines.push({ size, qty, ...place, bc });
      return { size, qty, ...place, bc, avail: place.central + place.shops };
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
    perItem.push({
      name: text(item.name || item.design || row.name || row.design, 80) || design,
      design: text(item.design || row.design, 40),
      colour: text(item.colour || item.col || row.colour, 40),
      verdict: verdictLabel(next),
      reason: why,
      lines: sized.map((line) => ({ size: line.size, qty: line.qty, here: line.here, central: line.central, shops: line.shops, bc: line.bc })),
    });
    if (rank[next as "ok" | "why" | "no"] >= rank[verdict as "ok" | "why" | "no"]) { verdict = next; reason = why; }
  }
  return { verdict: verdictLabel(verdict), reason, lines, items: perItem };
}

function rowOf(row: RawRecord, pack: WarehouseInboxPack, all: RawRecord[]): WarehouseInboxRow {
  const code = text(row.store_code, 20);
  const shop = shopByCode(code)?.name || text(row.store_name, 60) || code;
  const stock = row.kind === "stock";
  const advice = advise(row, pack);
  const items = Array.isArray(row.items) ? row.items as RawRecord[] : [];
  const title = stock
    ? items.map((item) => text(item.name || item.design, 80)).filter(Boolean).join(", ") || text(row.name || row.design, 80)
    : text(row.item, 120);
  const detail = stock
    ? items.map((item) => [text(item.design, 40), text(item.colour, 40)].filter(Boolean).join(" · ")).join(" · ")
    : [text(row.category, 60), text(row.unit, 20)].filter(Boolean).join(" · ");
  const asked = stock
    ? advice.lines.reduce((sum, line) => sum + line.qty, 0) || items.reduce((sum, item) => sum + (Array.isArray(item.lines) ? (item.lines as RawRecord[]).reduce((n, line) => n + num(line.qty), 0) : num(item.qty)), 0)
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
    items: advice.items,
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
  const view = (WAREHOUSE_INBOX_VIEWS as readonly string[]).includes(raw.view || "") ? raw.view as (typeof WAREHOUSE_INBOX_VIEWS)[number] : "open";
  const kind = (SUPPLY_KINDS as readonly string[]).includes(raw.kind || "") ? raw.kind as (typeof SUPPLY_KINDS)[number] : "all";
  const shop = shopByCode(String(raw.shop || "")) ? String(raw.shop) : "";
  const q = text(raw.q, 80).toLowerCase();
  const empty = { view, kind, shop, q, stockAt: "", error: "", pending: 0, verified: 0, moving: 0, done: 0, rows: [] as WarehouseInboxRow[] };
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
      if (view === "open" && !WAREHOUSE_INBOX_OPEN.includes(row.status)) return false;
      if (view === "closed" && WAREHOUSE_INBOX_OPEN.includes(row.status)) return false;
      if (view !== "open" && view !== "closed" && view !== "all" && row.status !== view) return false;
      if (!q) return true;
      return `${row.shop} ${row.title} ${row.detail} ${row.id} ${row.lines.map((line) => line.bc).join(" ")}`.toLowerCase().includes(q);
    }).sort((a, b) => Number(WAREHOUSE_INBOX_OPEN.includes(b.status)) - Number(WAREHOUSE_INBOX_OPEN.includes(a.status)) || b.created.localeCompare(a.created) || b.id - a.id),
  };
}

export function inboxShops() {
  return SHOPS;
}

/**
 * One demand, as sheet rows: a line per design size (stock) or per item (supply), with what the shop holds, what the
 * central warehouse holds and what other shops hold. Null when the demand does not exist or the list is not loaded.
 */
export async function demandExportRows(id: number): Promise<unknown[][] | null> {
  const pack = await load();
  if (!pack) return null;
  const rec = pack.demands.find((row) => num(row.id) === id);
  if (!rec) return null;
  const head = rowOf(rec, pack, pack.demands);
  const header = ["Demand", "Date", "Shop code", "Shop", "Status", "Urgent", "Kind", "Design or item", "Colour", "Size or unit", "Barcode", "Asked", "At this shop", "Central warehouse", "Other shops", "Note"];
  const base = [head.id, head.created, new CodeText(head.shopCode), head.shop, INBOX_STATUS[head.status] || head.status, head.urgent ? "Yes" : "", head.kind === "stock" ? "Stock" : "Supplies"];
  const out: unknown[][] = [];
  if (head.kind === "stock") {
    const shopCode = text(rec.store_code, 20);
    const items = Array.isArray(rec.items) && rec.items.length ? rec.items as RawRecord[] : rec.design ? [rec] : [];
    for (const item of items) {
      const design = text(item.design || rec.design, 40).toUpperCase();
      const colour = text(item.colour || item.col || rec.colour, 40).toUpperCase();
      const variant = pack.variants.get(`${design}|${colour}`) || pack.lookup.get(design);
      const lines = (Array.isArray(item.lines) ? item.lines : Array.isArray(rec.lines) ? rec.lines : []) as RawRecord[];
      for (const line of lines) {
        const size = text(line.size, 20).toUpperCase();
        const place = held(variant, shopCode, size);
        out.push([...base, text(item.design || design, 40) || design, text(item.colour || item.col || colour, 40), size, new CodeText(barcodeOf(line, variant, size)), num(line.qty), place.here, place.central, place.shops, head.note]);
      }
    }
  } else {
    out.push([...base, text(rec.item, 120), "", text(rec.unit, 20), "", num(rec.qty), "", "", "", head.note]);
  }
  return [header, ...out];
}
