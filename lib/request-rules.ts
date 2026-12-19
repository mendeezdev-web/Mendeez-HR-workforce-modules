// The shop request book's rules, as the Admin and IT desk and Retail > Shop requests use them: when a request counts as
// overdue, backlog or "looks fixed", how a stored request or a walk finding becomes a row, and how the rows are counted,
// grouped by place and ordered. Pure (no I/O) so the cutover parity test can run it on the same data as the live
// dashboard's api/_lib/requests.js (lib/parity/requests-parity.test.ts).
import { OPEN_REQUEST_STATUSES, PLACES, PRIORITY, REQUEST_CATEGORIES, REQUEST_STATUS, WALK_CAT, WALK_OPEN } from "@/lib/constants";
import type { RequestRow, RetailRequests } from "@/lib/types";
import { addDays } from "@/lib/services/dates";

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

export function looksFixed(row: { status?: string; walk?: { status?: string } | null }) {
  return !!row.walk && (row.walk.status === "evidence" || row.walk.status === "closed") && OPEN_REQUEST_STATUSES.includes(String(row.status || ""));
}

export function isBacklog(row: { source?: string; status?: string; created_at?: string; reopened_at?: string; walk?: { status?: string } | null }, before: string) {
  return !!before && row.source === "walk" && row.status === "new" && !row.reopened_at && String(row.created_at || "").slice(0, 10) < before && !looksFixed(row);
}

export function isOverdue(row: { status?: string; due?: string; priority?: string; reopened_at?: string; created_at?: string; source?: string; walk?: { status?: string } | null }, sla: Record<string, number>, before: string, today: string) {
  if (!OPEN_REQUEST_STATUSES.includes(String(row.status || "")) || looksFixed(row) || isBacklog(row, before)) return false;
  if (row.status === "assigned") return !!row.due && String(row.due) < today;
  const made = String(row.reopened_at || row.created_at || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(made)) return false;
  return addDays(made, sla[String(row.priority || "normal")] || sla.normal || 3) < today;
}

export function present(row: Record<string, unknown>, sla: Record<string, number>, before: string, today: string): RequestRow {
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

export function fromDefect(row: Record<string, unknown>) {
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

/** The clock (days allowed per priority) and the backlog date from the app_config document "requests_config". */
export function requestSettings(cfg: Record<string, unknown>) {
  const raw = (cfg.sla_days || {}) as Record<string, number>;
  const sla = { urgent: Number(raw.urgent) || 1, normal: Number(raw.normal) || 3, low: Number(raw.low) || 7 };
  const before = /^\d{4}-\d{2}-\d{2}$/.test(String(cfg.backlog_before || "")) ? String(cfg.backlog_before) : "";
  return { sla, before };
}

/**
 * The book for one reader: stored requests plus the walk findings nobody has acted on, as rows, with the counts, the
 * per-place table and the order the screen shows. `defects` are the daily walk's findings, `codes` the places this
 * reader may see (null = all), `all` keeps closed requests older than 60 days.
 */
export function assembleBook(
  stored: Record<string, unknown>[],
  defects: Record<string, unknown>[],
  sla: Record<string, number>,
  before: string,
  today: string,
  all: boolean,
  codes: string[] | null,
): Omit<RetailRequests, "today"> {
  const taken = new Set(stored.map((row) => String(row.defect_id || "")).filter(Boolean));
  const byDefect = new Map(defects.map((row) => [String(row.id || ""), row]));
  const merged = stored.map((row) => {
    const defect = byDefect.get(String(row.defect_id || ""));
    if (!defect || String(row.id || "").startsWith("W-")) return row;
    const walk = (row.walk || {}) as Record<string, unknown>;
    return { ...row, walk: { ...walk, status: defect.status, last_seen: defect.last_seen || null, seen_count: defect.seen_count || 0 } };
  });
  const extra = defects.filter((row) => WALK_CAT[String(row.category || "")] && WALK_OPEN.includes(String(row.status || "")) && !taken.has(String(row.id || "")) && PLACES.some((place) => place.code === String(row.store || ""))).map(fromDefect);
  // The dates the live dashboard orders and cuts by: when it was made (to the second), and when it was closed or last touched.
  const made = new Map<string, string>();
  const touched = new Map<string, string>();
  for (const row of [...merged, ...extra] as Record<string, unknown>[]) {
    made.set(String(row.id || ""), String(row.created_at || ""));
    touched.set(String(row.id || ""), String(row.closed_at || row.updated_at || ""));
  }
  const rows = [...merged, ...extra].map((row) => present(row, sla, before, today)).filter((row) => !codes || codes.includes(row.code));
  const month = today.slice(0, 7);
  const open = rows.filter((row) => OPEN_REQUEST_STATUSES.includes(row.status));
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
      open: mine.filter((row) => OPEN_REQUEST_STATUSES.includes(row.status)).length,
      overdue: mine.filter((row) => OPEN_REQUEST_STATUSES.includes(row.status) && row.overdue).length,
      urgent: mine.filter((row) => OPEN_REQUEST_STATUSES.includes(row.status) && row.priority === "urgent").length,
      done: mine.filter((row) => row.status === "done" && row.closed.slice(0, 7) === month).length,
      spend: mine.filter((row) => row.status === "done" && row.closed.slice(0, 7) === month).reduce((sum, row) => sum + (row.cost || 0), 0),
    };
  });
  const cutoff = addDays(today, -60);
  const listed = all ? rows : rows.filter((row) => OPEN_REQUEST_STATUSES.includes(row.status) || (touched.get(row.id) || made.get(row.id) || "").slice(0, 10) >= cutoff);
  const pile = (row: RequestRow) => (row.looksFixed ? 2 : row.backlog ? 1 : 0);
  const rank = { urgent: 0, normal: 1, low: 2 } as Record<string, number>;
  const live = listed.filter((row) => OPEN_REQUEST_STATUSES.includes(row.status)).sort((a, b) => pile(a) - pile(b) || Number(b.overdue) - Number(a.overdue) || (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1) || (made.get(a.id) || "").localeCompare(made.get(b.id) || ""));
  const closed = listed.filter((row) => !OPEN_REQUEST_STATUSES.includes(row.status)).sort((a, b) => (touched.get(b.id) || "").localeCompare(touched.get(a.id) || ""));
  return { counts, places, rows: [...live, ...closed] };
}
