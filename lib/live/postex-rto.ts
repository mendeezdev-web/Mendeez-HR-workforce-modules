// PostEx live read for the returns feeds (rto_by_channel, rto_report, courier_summary) and the Campaigns' delivered factor.
//
// READ-ONLY: GET requests only. The legacy builders do the same reads: finance-dashboard/tools/build_ecom_recon.mjs and
// refresh_ecom_ops.mjs use GET /get-all-order (one calendar month at a time) with header `token`. No POST/PUT/DELETE here.
// Secrets: POSTEX_API_TOKEN is read from the server env only. It is never logged or returned to the client.
//
// This module only READS PostEx and keeps the parcels in memory (tracking number, order reference, status, date, COD).
// Customer names, phones, addresses and cities in the response are dropped and never stored. The joins and the courier
// card are built in lib/live/rto-builder.ts.
//
// Errors are caught here and reported as { live: false, reason }. The callers show the feed as not live; there is no snapshot.
// A failed read keeps serving the last good read for up to STALE_OK_MS, marked by its own time stamp; a month that fails
// to re-read keeps its last good rows. The calls themselves (10-day pieces, retries, timeouts) are in lib/api/postex.ts.
import { keepRunning, mapLimit, postexOrders, postexToken, postexWhy } from "@/lib/api/postex";

export const PX_FIRST_MONTH = "2024-12"; // legacy START; PostEx parcels from 2024-12-19
export const PX_FROM = "2024-12-19";
const PKT_OFFSET_MS = 5 * 3600e3;
const LIVE_TTL_MS = 15 * 60_000; // the assembled live read (the "about 15 minutes" cache)
const FAIL_TTL_MS = 2 * 60_000; // after a failure, retry sooner but not on every request
const OPEN_MONTH_TTL_MS = 15 * 60_000; // the current month still moves
const CLOSED_MONTH_TTL_MS = 12 * 3600e3; // a closed month changes only when a late status lands
const STALE_OK_MS = 60 * 60_000;
const MONTH_CONCURRENCY = 2; // months at once; each month reads its 10-day pieces 2 at a time (4 PostEx calls at most)

export type PostexParcel = { cn: string; ref: string; st: string; date: string; cod: number };

export type PostexRow = {
  first: string;
  last: string;
  dispatched: number;
  delivered: number;
  returned: number;
  return_rate: number | null;
  recent_return_rate: number | null;
  cod_collected: number;
};

export type PostexRead =
  | { live: true; at: string; from: string; to: string; recent_months: string[]; row: PostexRow; parcels: PostexParcel[] }
  | { live: false; reason: string };

const monthCache = new Map<string, { at: number; ttl: number; rows: PostexParcel[] }>();
let read: { at: number; ttl: number; data: PostexRead } | null = null;
let inflight: Promise<PostexRead> | null = null;

const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const pktNow = () => new Date(Date.now() + PKT_OFFSET_MS);
const pktStamp = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ");

// One calendar month. Keeps only what the feeds need: tracking number, order reference, status, date, COD.
async function monthRows(ym: string, today: string): Promise<PostexParcel[]> {
  const hit = monthCache.get(ym);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.rows;

  const [y, m] = ym.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const end = lastDay < today ? lastDay : today;
  let dist: Record<string, unknown>[];
  try {
    dist = await postexOrders(`${ym}-01`, end, 2);
  } catch (e) {
    // a month read before keeps its rows until a re-read works; a month never read fails the whole read
    if (hit) {
      console.warn(`[postex-rto] ${ym} re-read failed, keeping the rows from ${new Date(hit.at).toISOString()}:`, postexWhy(e));
      return hit.rows;
    }
    throw e;
  }

  const rows: PostexParcel[] = [];
  for (const raw of dist) {
    const cn = String(raw.trackingNumber ?? "").trim();
    const date = String(raw.transactionDate ?? "").slice(0, 10);
    if (!cn || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const ref = String(raw.orderRefNumber ?? "").split(",")[0].trim(); // the Shopify order reference (MND-...)
    rows.push({ cn, ref, st: String(raw.transactionStatus ?? "").trim(), date, cod: Math.round(num(raw.invoicePayment)) });
  }

  const isOpen = ym >= today.slice(0, 7);
  monthCache.set(ym, { at: Date.now(), ttl: isOpen ? OPEN_MONTH_TTL_MS : CLOSED_MONTH_TTL_MS, rows });
  return rows;
}

function monthsFrom(start: string, end: string): string[] {
  const out: string[] = [];
  let [y, m] = start.split("-").map(Number);
  for (;;) {
    const ym = `${y}-${String(m).padStart(2, "0")}`;
    out.push(ym);
    if (ym >= end) break;
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

const UNSHIPPED = /^(Unbooked|Cancelled)$/;

// Same definitions as build_ecom_recon.mjs: "shipped" = not Unbooked/Cancelled; return rate = returned / (delivered + returned).
function buildRow(parcels: PostexParcel[], recentMonths: string[]): PostexRow {
  const shipped = parcels.filter((p) => !UNSHIPPED.test(p.st));
  const delivered = shipped.filter((p) => p.st === "Delivered");
  const returned = shipped.filter((p) => p.st === "Return");
  const recent = shipped.filter((p) => recentMonths.includes(p.date.slice(0, 7)));
  const rd = recent.filter((p) => p.st === "Delivered").length;
  const rr = recent.filter((p) => p.st === "Return").length;
  const dates = shipped.map((p) => p.date).sort();
  return {
    first: dates[0] ?? "",
    last: dates[dates.length - 1] ?? "",
    dispatched: shipped.length,
    delivered: delivered.length,
    returned: returned.length,
    return_rate: delivered.length + returned.length ? Math.round((1000 * returned.length) / (delivered.length + returned.length)) / 10 : null,
    recent_return_rate: rd + rr >= 30 ? Math.round((1000 * rr) / (rd + rr)) / 10 : null,
    cod_collected: delivered.reduce((s, p) => s + p.cod, 0),
  };
}

async function computeRead(): Promise<PostexRead> {
  if (!postexToken()) return { live: false, reason: "POSTEX_API_TOKEN is not set" };
  try {
    const now = pktNow();
    const today = now.toISOString().slice(0, 10);
    const currentYm = today.slice(0, 7);
    const months = monthsFrom(PX_FIRST_MONTH, currentYm);
    const byMonth = await mapLimit(months, MONTH_CONCURRENCY, (ym) => monthRows(ym, today));

    const seen = new Map<string, PostexParcel>();
    for (const rows of byMonth) for (const p of rows) seen.set(p.cn, p); // a CN appears once (latest pull wins)
    const parcels = [...seen.values()];

    const recentMonths = months.filter((ym) => ym < currentYm).slice(-3);
    return {
      live: true,
      at: pktStamp(now),
      from: PX_FROM,
      to: today,
      recent_months: recentMonths,
      row: buildRow(parcels, recentMonths),
      parcels,
    };
  } catch (e) {
    const why = postexWhy(e);
    console.warn("[postex-rto] live PostEx read failed:", why);
    return { live: false, reason: why };
  }
}

// Shared by concurrent callers. Never rejects, so a caller's deadline race cannot leave an unhandled rejection behind.
// A caller that gives up early still leaves the read running; the next caller joins it instead of starting another.
export function readPostex(): Promise<PostexRead> {
  if (read && Date.now() - read.at < read.ttl) return Promise.resolve(read.data);
  if (!inflight) {
    inflight = computeRead()
      .then((data) => {
        // a failed read keeps serving the last good one for up to an hour; it is tried again after FAIL_TTL_MS
        if (!data.live && read?.data.live && Date.now() - read.at < STALE_OK_MS) {
          read = { ...read, ttl: Date.now() - read.at + FAIL_TTL_MS };
          return read.data;
        }
        read = { at: Date.now(), ttl: data.live ? LIVE_TTL_MS : FAIL_TTL_MS, data };
        return data;
      })
      .finally(() => {
        inflight = null;
      });
    keepRunning(inflight);
  }
  return inflight;
}
