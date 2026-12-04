import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readAppConfig } from "@/lib/live/app-config";
import { listShopRequestDocs } from "@/lib/records/shop-requests";
import { SHOPS } from "@/lib/shops";
import { addDays, pktToday } from "@/lib/services/dates";

/** the request book and its SLA config are authored state written by this app, not a generated feed */
const OFFICES = [
  { code: "90000000001", name: "Head office" },
  { code: "90000000002", name: "Warehouse" },
  { code: "90000000003", name: "E-commerce" },
] as const;
const PLACES = [...SHOPS, ...OFFICES];
const WALK_CAT: Record<string, string> = { maintenance: "store", it_pos: "it", safety: "safety" };
const WALK_OPEN = ["open", "fixed_claimed", "evidence"];
const PRIORITY: Record<string, string> = { critical: "urgent", high: "normal", medium: "normal", low: "low" };
const OPEN = ["new", "assigned"];
export const REQUEST_CATEGORIES: Record<string, [string, string]> = {
  electrical: ["Electrical / lights", "maintenance"],
  plumbing: ["Plumbing / water", "maintenance"],
  ac: ["AC & cooling", "maintenance"],
  civil: ["Civil work / paint / doors", "maintenance"],
  furniture: ["Furniture & fixtures", "maintenance"],
  generator: ["Generator / UPS", "maintenance"],
  it: ["Internet / IT / POS", "maintenance"],
  equipment: ["Store equipment", "maintenance"],
  safety: ["Safety", "maintenance"],
  store: ["Store maintenance (other)", "maintenance"],
  stationery: ["Stationery & office supplies", "admin"],
  packaging: ["Shopping bags / packaging", "admin"],
  rolls: ["Printer / barcode rolls", "admin"],
  cleaning: ["Cleaning supplies", "admin"],
  uniform: ["Uniforms", "admin"],
  other: ["Other", "admin"],
};
export const REQUEST_STATUS: Record<string, string> = { new: "New", assigned: "Assigned", done: "Done", rejected: "Not approved", cancelled: "Cancelled" };

export type RequestRow = {
  id: string;
  source: string;
  code: string;
  shop: string;
  category: string;
  categoryLabel: string;
  item: string;
  description: string;
  qty: number | null;
  priority: string;
  status: string;
  statusLabel: string;
  opened: string;
  raisedBy: string;
  assignee: string;
  due: string;
  closed: string;
  age: number;
  overdue: boolean;
  backlog: boolean;
  looksFixed: boolean;
  reopened: boolean;
  cameBack: boolean;
  walkSeen: number;
  walkLast: string;
  walkClosed: boolean;
  photos: number;
  vendor: string;
  estimate: number | null;
  cost: number | null;
  approval: string;
  approvalNote: string;
  reject: string;
  history: { at: string; name: string; action: string; note: string }[];
};
export type RequestPlace = { code: string; name: string; open: number; overdue: number; urgent: number; done: number; spend: number };
export type RetailRequests = {
  today: string;
  counts: { open: number; fresh: number; assigned: number; overdue: number; urgent: number; backlog: number; fixed: number; approvals: number; done: number; spend: number };
  places: RequestPlace[];
  rows: RequestRow[];
};

// Reads are pinned to <cwd>/data so Turbopack does not trace the whole project for a dynamic path.
const DATA_DIR = join(process.cwd(), "data");

function read(file: string) {
  try {
    const rel = file.replace(/^data[\\/]/, "");
    return JSON.parse(readFileSync(join(DATA_DIR, rel), "utf8").replace(/^\uFEFF/, "")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function placeName(code: string, fallback = "") {
  return PLACES.find((place) => place.code === code)?.name || fallback || code;
}

function person(value: unknown) {
  const name = String(value || "").trim();
  return name.includes("@") ? "" : name.slice(0, 60);
}

function scrub(value: unknown) {
  return String(value || "").replace(/(?:\+92|92|0)3\d{2}[\s-]?\d{7}/g, "").replace(/[<>]/g, "").trim().slice(0, 400);
}

function looksFixed(row: { status?: string; walk?: { status?: string } | null }) {
  return !!row.walk && (row.walk.status === "evidence" || row.walk.status === "closed") && OPEN.includes(String(row.status || ""));
}

function isBacklog(row: { source?: string; status?: string; created_at?: string; reopened_at?: string; walk?: { status?: string } | null }, before: string) {
  return !!before && row.source === "walk" && row.status === "new" && !row.reopened_at && String(row.created_at || "").slice(0, 10) < before && !looksFixed(row);
}

function isOverdue(row: { status?: string; due?: string; priority?: string; reopened_at?: string; created_at?: string; source?: string; walk?: { status?: string } | null }, sla: Record<string, number>, before: string, today: string) {
  if (!OPEN.includes(String(row.status || "")) || looksFixed(row) || isBacklog(row, before)) return false;
  if (row.status === "assigned") return !!row.due && String(row.due) < today;
  const made = String(row.reopened_at || row.created_at || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(made)) return false;
  return addDays(made, sla[String(row.priority || "normal")] || sla.normal || 3) < today;
}

function present(row: Record<string, unknown>, sla: Record<string, number>, before: string, today: string): RequestRow {
  const walk = (row.walk || null) as { status?: string; last_seen?: string; seen_count?: number; recurrence_of?: string } | null;
  const assignee = (row.assignee || null) as { name?: string } | null;
  const vendor = (row.vendor || null) as { name?: string } | null;
  const approval = (row.approval || null) as { state?: string; note?: string } | null;
  const photos = [row.photos, row.after_photos, row.bill_photos].reduce<number>((sum, list) => sum + (Array.isArray(list) ? list.length : 0), 0);
  const opened = String(row.created_at || "");
  return {
    id: String(row.id || ""),
    source: String(row.source || "shop"),
    code: String(row.store_code || ""),
    shop: placeName(String(row.store_code || ""), String(row.store_name || "")),
    category: String(row.category || "other"),
    categoryLabel: (REQUEST_CATEGORIES[String(row.category || "")] || REQUEST_CATEGORIES.other)[0],
    item: scrub(row.item),
    description: scrub(row.description),
    qty: row.qty == null || row.qty === "" ? null : Number(row.qty) || null,
    priority: String(row.priority || "normal"),
    status: String(row.status || "new"),
    statusLabel: REQUEST_STATUS[String(row.status || "")] || String(row.status || ""),
    opened: opened.slice(0, 10),
    raisedBy: person(row.created_name),
    assignee: person(assignee?.name),
    due: String(row.due || "").slice(0, 10),
    closed: String(row.closed_at || "").slice(0, 10),
    age: Math.max(0, Math.round((Date.parse(today) - Date.parse(opened.slice(0, 10) || today)) / 86400000)),
    overdue: isOverdue(row as Parameters<typeof isOverdue>[0], sla, before, today),
    backlog: isBacklog(row as Parameters<typeof isBacklog>[0], before),
    looksFixed: looksFixed(row as Parameters<typeof looksFixed>[0]),
    reopened: Number(row.reopened) > 0,
    cameBack: !!walk?.recurrence_of,
    walkSeen: Number(walk?.seen_count) || 0,
    walkLast: String(walk?.last_seen || "").slice(0, 10),
    walkClosed: walk?.status === "closed",
    photos,
    vendor: person(vendor?.name),
    estimate: row.est_cost_pkr == null ? null : Math.round(Number(row.est_cost_pkr) || 0),
    cost: row.cost_pkr == null ? null : Math.round(Number(row.cost_pkr) || 0),
    approval: String(approval?.state || ""),
    approvalNote: scrub(approval?.note),
    reject: scrub(row.reject_note),
    history: (Array.isArray(row.history) ? row.history : []).map((entry) => {
      const item = entry as { at?: string; name?: string; by?: string; action?: string; note?: string };
      return { at: String(item.at || "").slice(0, 16), name: person(item.name), action: scrub(item.action), note: scrub(item.note) };
    }),
  };
}

function fromDefect(row: Record<string, unknown>) {
  const text = scrub(row.text);
  return {
    id: "W-" + String(row.id || ""),
    source: "walk",
    defect_id: String(row.id || ""),
    store_code: String(row.store || ""),
    store_name: placeName(String(row.store || "")),
    category: WALK_CAT[String(row.category || "")] || "store",
    item: text.length > 120 ? text.slice(0, 119) + "…" : text,
    description: text.length > 120 ? text : "",
    qty: null,
    priority: PRIORITY[String(row.severity || "")] || "normal",
    status: "new",
    created_at: String(row.opened_at || row.date || ""),
    created_name: "Daily walk",
    photos: row.photo ? [1] : [],
    walk: { status: String(row.status || ""), last_seen: String(row.last_seen || row.date || ""), seen_count: Number(row.seen_count) || 0, recurrence_of: row.recurrence_of || null },
    history: [],
  };
}

async function loadRows(today: string, all: boolean, codes: string[] | null) {
  // SLA and backlog settings live in the app_config row "requests_config" (edited on /config).
  const cfg = (await readAppConfig<Record<string, unknown>>("requests_config")) || {};
  const slaRaw = (cfg.sla_days || {}) as Record<string, number>;
  const sla = { urgent: Number(slaRaw.urgent) || 1, normal: Number(slaRaw.normal) || 3, low: Number(slaRaw.low) || 7 };
  const before = /^\d{4}-\d{2}-\d{2}$/.test(String(cfg.backlog_before || "")) ? String(cfg.backlog_before) : "";
  // The request book is in Supabase (app_shop_requests). It throws when unreadable, so the page shows an error.
  const stored = (await listShopRequestDocs()) as Record<string, unknown>[];
  const defectFile = read("data/app/photo_walk_defects.json");
  const defects = (Array.isArray(defectFile?.defects) ? defectFile.defects : []) as Record<string, unknown>[];
  const taken = new Set(stored.map((row) => String(row.defect_id || "")).filter(Boolean));
  const byDefect = new Map(defects.map((row) => [String(row.id || ""), row]));
  const merged = stored.map((row) => {
    const defect = byDefect.get(String(row.defect_id || ""));
    if (!defect || String(row.id || "").startsWith("W-")) return row;
    const walk = (row.walk || {}) as Record<string, unknown>;
    return { ...row, walk: { ...walk, status: defect.status, last_seen: defect.last_seen || null, seen_count: defect.seen_count || 0 } };
  });
  const extra = defects.filter((row) => WALK_CAT[String(row.category || "")] && WALK_OPEN.includes(String(row.status || "")) && !taken.has(String(row.id || "")) && PLACES.some((place) => place.code === String(row.store || ""))).map(fromDefect);
  const rows = [...merged, ...extra].map((row) => present(row, sla, before, today)).filter((row) => !codes || codes.includes(row.code));
  const month = today.slice(0, 7);
  const open = rows.filter((row) => OPEN.includes(row.status));
  const counts = {
    open: open.length,
    fresh: rows.filter((row) => row.status === "new" && !row.backlog && !row.looksFixed).length,
    assigned: rows.filter((row) => row.status === "assigned" && !row.looksFixed).length,
    overdue: open.filter((row) => row.overdue).length,
    urgent: open.filter((row) => row.priority === "urgent" && !row.looksFixed).length,
    backlog: open.filter((row) => row.backlog).length,
    fixed: open.filter((row) => row.looksFixed).length,
    approvals: rows.filter((row) => row.approval === "pending").length,
    done: rows.filter((row) => row.status === "done" && row.closed.slice(0, 7) === month).length,
    spend: rows.filter((row) => row.status === "done" && row.closed.slice(0, 7) === month).reduce((sum, row) => sum + (row.cost || 0), 0),
  };
  const places = PLACES.filter((place) => !codes || codes.includes(place.code)).map((place) => {
    const mine = rows.filter((row) => row.code === place.code);
    return {
      code: place.code,
      name: place.name,
      open: mine.filter((row) => OPEN.includes(row.status)).length,
      overdue: mine.filter((row) => OPEN.includes(row.status) && row.overdue).length,
      urgent: mine.filter((row) => OPEN.includes(row.status) && row.priority === "urgent").length,
      done: mine.filter((row) => row.status === "done" && row.closed.slice(0, 7) === month).length,
      spend: mine.filter((row) => row.status === "done" && row.closed.slice(0, 7) === month).reduce((sum, row) => sum + (row.cost || 0), 0),
    };
  });
  const cutoff = addDays(today, -60);
  const listed = all ? rows : rows.filter((row) => OPEN.includes(row.status) || (row.closed || row.opened) >= cutoff);
  const pile = (row: RequestRow) => (row.looksFixed ? 2 : row.backlog ? 1 : 0);
  const rank = { urgent: 0, normal: 1, low: 2 } as Record<string, number>;
  const live = listed.filter((row) => OPEN.includes(row.status)).sort((a, b) => pile(a) - pile(b) || Number(b.overdue) - Number(a.overdue) || (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1) || a.opened.localeCompare(b.opened));
  const closed = listed.filter((row) => !OPEN.includes(row.status)).sort((a, b) => b.closed.localeCompare(a.closed));
  return { counts, places, rows: [...live, ...closed] };
}

const held = new Map<string, { at: number; data: Awaited<ReturnType<typeof loadRows>> & { today: string } }>();

/** Drops the 60-second memo so the next read shows a save made just now. Call it after any write to the book. */
export function forgetRequests() {
  held.clear();
}

/** The request book. With `codes`, only requests and places at those shops (a regional manager's scope). */
export async function getRetailRequests(all = false, codes: string[] | null = null): Promise<RetailRequests> {
  const today = pktToday();
  const key = `${all}|${codes ? [...codes].sort().join(",") : "*"}`;
  const hit = held.get(key);
  if (hit && Date.now() - hit.at < 60_000) return { ...hit.data, today };
  const data = await loadRows(today, all, codes);
  held.set(key, { at: Date.now(), data: { today, ...data } });
  return { today, ...data };
}

export function requestPlaces() {
  return PLACES;
}

export const REQUEST_FILTERS = [
  { id: "", label: "All" },
  { id: "open", label: "Open" },
  { id: "new", label: "New, nobody on it" },
  { id: "assigned", label: "Assigned" },
  { id: "overdue", label: "Overdue" },
  { id: "urgent", label: "Urgent" },
  { id: "backlog", label: "Backlog to sort" },
  { id: "fixed", label: "Looks fixed" },
  { id: "approval", label: "Cost to approve" },
  { id: "done", label: "Done" },
  { id: "rejected", label: "Not approved" },
] as const;

export function requestMatch(row: RequestRow, filter: { status?: string; shop?: string; cat?: string; src?: string; q?: string }) {
  const live = OPEN.includes(row.status);
  if (filter.shop && row.code !== filter.shop) return false;
  if (filter.cat && row.category !== filter.cat) return false;
  if (filter.src === "walk" && row.source !== "walk") return false;
  if (filter.src === "shop" && row.source === "walk") return false;
  if (filter.q) {
    const hay = `${row.item} ${row.description} ${row.id} ${row.shop} ${row.assignee} ${row.vendor}`.toLowerCase();
    if (!hay.includes(filter.q.toLowerCase())) return false;
  }
  switch (filter.status) {
    case "open": return live;
    case "new": return row.status === "new" && !row.backlog && !row.looksFixed;
    case "assigned": return row.status === "assigned" && !row.looksFixed;
    case "overdue": return row.overdue;
    case "backlog": return row.backlog;
    case "urgent": return live && row.priority === "urgent" && !row.looksFixed;
    case "fixed": return row.looksFixed;
    case "done": return row.status === "done";
    case "rejected": return row.status === "rejected" || row.status === "cancelled";
    case "approval": return row.approval === "pending";
    default: return true;
  }
}
