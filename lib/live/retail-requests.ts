import { OPEN_REQUEST_STATUSES, PLACES, retailRequestsHeld } from "@/lib/constants";
import type { RequestRow, RetailRequests } from "@/lib/types";
import { assembleBook, requestSettings } from "@/lib/request-rules";
import { readAppConfig } from "@/lib/live/app-config";
import { defectDocs } from "@/lib/records/photo-walks";
import { listShopRequestDocs } from "@/lib/records/shop-requests";
import { pktToday } from "@/lib/services/dates";

export async function loadRows(today: string, all: boolean, codes: string[] | null) {
  // SLA and backlog settings live in the app_config row "requests_config" (edited on /config).
  const cfg = (await readAppConfig<Record<string, unknown>>("requests_config")) || {};
  const { sla, before } = requestSettings(cfg);
  // The request book is in Supabase (app_shop_requests). It throws when unreadable, so the page shows an error.
  const stored = (await listShopRequestDocs()) as Record<string, unknown>[];
  const defects = await defectDocs();
  return assembleBook(stored, defects, sla, before, today, all, codes);
}

/** Drops the 60-second memo so the next read shows a save made just now. Call it after any write to the book. */
export function forgetRequests() {
  retailRequestsHeld.clear();
}

/** The request book. With `codes`, only requests and places at those shops (a regional manager's scope). */
export async function getRetailRequests(all = false, codes: string[] | null = null): Promise<RetailRequests> {
  const today = pktToday();
  const key = `${all}|${codes ? [...codes].sort().join(",") : "*"}`;
  const hit = retailRequestsHeld.get(key);
  if (hit && Date.now() - hit.at < 60_000) return { ...hit.data, today };
  const data = await loadRows(today, all, codes);
  retailRequestsHeld.set(key, { at: Date.now(), data: { today, ...data } });
  return { today, ...data };
}

export function requestPlaces() {
  return PLACES;
}

export function requestMatch(row: RequestRow, filter: { status?: string; shop?: string; cat?: string; src?: string; q?: string }) {
  const live = OPEN_REQUEST_STATUSES.includes(row.status);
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
