import { listDemandRows } from "@/lib/records/demands";
import { clearFallback, fallbackFor, markFallback } from "@/lib/live/fallback-state";

/**
 * The demand list is stored in Supabase, one row per request in app_demands (see lib/records/demands.ts). There is no
 * GitHub read and no bundled copy: when the store cannot be read, the list is empty and the page says so.
 * The cache is 60 seconds, not 15 minutes: a shop's request has to reach the warehouse straight away. Every change
 * clears it with clearDemandCache().
 */
const FALLBACK_KEY = "outlet-demand";
const FRESH_MS = 60_000;
const OPEN = ["requested", "approved", "on_way"] as const;
const VIEWS = ["open", "closed", "all"] as const;
const KINDS = ["all", "stock", "supply"] as const;

export const DEMAND_VIEWS = VIEWS;
export const DEMAND_KINDS = KINDS;
export const DEMAND_VIEW_LABEL: Record<(typeof VIEWS)[number], string> = { open: "Open", closed: "Closed", all: "All" };
export const DEMAND_KIND_LABEL: Record<(typeof KINDS)[number], string> = { all: "All", stock: "Stock", supply: "Shop supplies" };
export const DEMAND_STATUS: Record<string, string> = {
  requested: "Requested",
  approved: "Approved",
  declined: "Not approved",
  on_way: "On the way",
  received: "Received",
  cancelled: "Cancelled",
};

type Line = { size?: string; qty?: number };
type Item = { design?: string; colour?: string; name?: string; lines?: Line[]; image?: string; qty?: number };
type Raw = {
  id?: number;
  version?: number;
  kind?: string;
  store_code?: string;
  status?: string;
  priority?: string;
  created_at?: string;
  note?: string;
  item?: string;
  category?: string;
  qty?: number;
  unit?: string;
  design?: string;
  colour?: string;
  name?: string;
  lines?: Line[];
  image?: string;
  items?: Item[];
  decision?: { note?: string };
  dispatch?: { ref?: string };
};

export type DemandRow = {
  id: number;
  version: number;
  kind: string;
  status: string;
  urgent: boolean;
  created: string;
  title: string;
  detail: string;
  asked: number;
  note: string;
  warehouse: string;
  transfer: string;
  open: boolean;
};

export type DemandBook = { at: number; rows: Raw[]; source: "live" };
let cache: DemandBook | null = null;

/** Forget the cached list. Call after any change to a request, so the next read is from the table. */
export function clearDemandCache() {
  cache = null;
}

/** The demand rows from app_demands. When the store cannot be read: no rows, and the reason is marked for the page. */
export async function loadDemandBook(): Promise<DemandBook> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  try {
    const stored = await listDemandRows();
    clearFallback(FALLBACK_KEY);
    cache = { at: Date.now(), rows: stored.map((r) => ({ ...r.doc, id: r.id, version: r.version })), source: "live" };
    return cache;
  } catch {
    markFallback(FALLBACK_KEY, "The outlet demand list could not be read from the app store, so no shop requests are shown.");
    return { at: Date.now(), rows: [], source: "live" };
  }
}

function text(value: unknown, max = 200) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function itemsOf(row: Raw): Item[] {
  if (Array.isArray(row.items) && row.items.length) return row.items;
  if (row.design) return [{ design: row.design, colour: row.colour, name: row.name, lines: row.lines, image: row.image, qty: row.qty }];
  return [];
}

function linesText(lines: Line[] | undefined) {
  return (lines || []).filter((line) => (Number(line.qty) || 0) > 0).map((line) => `${line.size || "pcs"} × ${Number(line.qty) || 0}`).join(", ");
}

function slim(row: Raw): DemandRow {
  const items = itemsOf(row);
  const stock = row.kind === "stock";
  const asked = stock
    ? items.reduce((sum, item) => sum + (item.lines || []).reduce((n, line) => n + (Number(line.qty) || 0), 0), 0)
    : Number(row.qty) || 0;
  const title = stock
    ? items.map((item) => text(item.name || item.design, 80)).filter(Boolean).join(", ") || "Stock"
    : text(row.item, 120) || "Shop supplies";
  const detail = stock
    ? items.map((item) => [text(item.design, 40), text(item.colour, 40), linesText(item.lines)].filter(Boolean).join(" · ")).join(" · ")
    : [text(row.category, 60), asked ? `${asked} ${text(row.unit, 20)}` : ""].filter(Boolean).join(" · ");
  const status = text(row.status, 20);
  return {
    id: Number(row.id) || 0,
    version: Number(row.version) || 1,
    kind: stock ? "stock" : "supply",
    status,
    urgent: row.priority === "urgent",
    created: text(row.created_at, 10),
    title,
    detail,
    asked,
    note: text(row.note),
    warehouse: text(row.decision?.note),
    transfer: text(row.dispatch?.ref, 40),
    open: (OPEN as readonly string[]).includes(status),
  };
}

export function demandHref(code: string, next: { view?: string; kind?: string }) {
  const params = new URLSearchParams();
  params.set("shop", code);
  if (next.view && next.view !== "open") params.set("view", next.view);
  if (next.kind && next.kind !== "all") params.set("kind", next.kind);
  return `/outlets/demand?${params.toString()}`;
}

export async function getOutletDemand(code: string, raw: { view?: string; kind?: string }) {
  const view = (VIEWS as readonly string[]).includes(raw.view || "") ? raw.view as (typeof VIEWS)[number] : "open";
  const kind = (KINDS as readonly string[]).includes(raw.kind || "") ? raw.kind as (typeof KINDS)[number] : "all";
  const empty = { view, kind, error: "", open: 0, closed: 0, requested: 0, approved: 0, onWay: 0, rows: [] as DemandRow[] };
  const book = await loadDemandBook();
  const unavailable = fallbackFor(FALLBACK_KEY);
  if (unavailable) return { ...empty, error: unavailable };
  const mine = book.rows.filter((row) => row.store_code === code).map(slim);
  const counts = { open: 0, closed: 0, requested: 0, approved: 0, onWay: 0 };
  for (const row of mine) {
    if (row.open) counts.open += 1;
    else counts.closed += 1;
    if (row.status === "requested") counts.requested += 1;
    if (row.status === "approved") counts.approved += 1;
    if (row.status === "on_way") counts.onWay += 1;
  }
  const rows = mine
    .filter((row) => (kind === "all" ? true : row.kind === kind))
    .filter((row) => (view === "all" ? true : view === "open" ? row.open : !row.open))
    .sort((a, b) => Number(b.open) - Number(a.open) || (a.created < b.created ? 1 : a.created > b.created ? -1 : b.id - a.id));
  return { ...empty, ...counts, rows };
}
