// XStak order engine: each e-com order's courier booking and where it stands, for the courier cards on E-com Ops.
//
// PostEx has its own live API (ecom-postex-desk.ts). Dex courier and the other couriers booked in XStak have none, so
// before this their parcels only had Shopify's fulfilment status. XStak knows every booking: the courier, the tracking
// number, and whether the order is dispatched or delivered.
//
// XStak lists orders only for a named status (an unnamed status returns an empty list). Two names are known to work
// (checked 2026-12-16): DISPATCHED (with the courier, booking still open) and ORDER_DELIVERED. The other statuses
// (cancelled, returned) are not known yet; GTech's posted returns still mark a parcel returned on the board.
//
// Read-only. The feed is cached and saved, and the board waits for it only XSTAK_BOARD_WAIT_MS: XStak is slow (about
// 50 s for half a month of delivered orders), so a cold read keeps building behind the page.
import { SERVE_STALE, XSTAK_BOARD_WAIT_MS, XSTAK_CHUNK_DAYS, XSTAK_PARALLEL, XSTAK_STATUSES } from "@/lib/constants";
import type { XstakOrder } from "@/lib/types";
import { xstakConfigured, xstakOrders, xstakWhy } from "@/lib/api/xstak";
import { cached } from "@/lib/services/cache";

const DAY = 86_400_000;

const text = (v: unknown, max = 60) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** "MND-219727" from any spelling of the order number, the same key the board uses. */
export const xstakOrderKey = (v: unknown) => {
  const t = String(v ?? "").toUpperCase().replace(/\s/g, "");
  const m = t.match(/MND-?(\d{4,})/);
  return m ? "MND-" + m[1] : t;
};

/** from..to cut into pieces of XSTAK_CHUNK_DAYS days, so the pieces can be read side by side. */
function pieces(from: string, to: string): [string, string][] {
  const out: [string, string][] = [];
  for (let at = Date.parse(from + "T00:00:00Z"); at <= Date.parse(to + "T00:00:00Z"); at += XSTAK_CHUNK_DAYS * DAY) {
    const end = Math.min(at + (XSTAK_CHUNK_DAYS - 1) * DAY, Date.parse(to + "T00:00:00Z"));
    out.push([new Date(at).toISOString().slice(0, 10), new Date(end).toISOString().slice(0, 10)]);
  }
  return out;
}

/** Runs the jobs with at most `n` at a time. */
async function inParallel<T>(jobs: (() => Promise<T>)[], n: number): Promise<T[]> {
  const out: T[] = new Array(jobs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, jobs.length) }, async () => {
      while (next < jobs.length) {
        const i = next++;
        out[i] = await jobs[i]();
      }
    }),
  );
  return out;
}

function compact(row: Record<string, unknown>): XstakOrder | null {
  const order = xstakOrderKey(row.order_id);
  if (!order) return null;
  const booking = (row.booking || {}) as Record<string, unknown>;
  return {
    order,
    status: text(row.status, 40),
    tracking: text(booking.active_courier_trackings_status, 40),
    courier: text(booking.brand_courier_name || booking.courier_code, 60),
    cn: text(booking.tracking_number, 40),
    at: text(row.date_time, 30),
  };
}

async function build(from: string, to: string): Promise<{ at: string; orders: XstakOrder[] }> {
  const jobs = XSTAK_STATUSES.flatMap((status) => pieces(from, to).map(([a, b]) => () => xstakOrders(status, a, b)));
  const pages = await inParallel(jobs, XSTAK_PARALLEL);
  // An order read under both statuses (it moved while the pieces were read) keeps the delivered one.
  const byOrder = new Map<string, XstakOrder>();
  for (const rows of pages) {
    for (const raw of rows) {
      const o = compact(raw);
      if (!o) continue;
      const had = byOrder.get(o.order);
      if (!had || o.status === "ORDER_DELIVERED") byOrder.set(o.order, o);
    }
  }
  return { at: new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 16).replace("T", " "), orders: [...byOrder.values()] };
}

/** Every dispatched or delivered XStak order placed from `from` to today (PKT). Cached 10 minutes, kept stale an hour. */
export function getXstakOrders(from: string) {
  const today = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
  return cached(`xstak-orders:${from}:${today}`, 600, () => build(from, today), SERVE_STALE);
}

export type XstakRead = { live: true; at: string; byOrder: Map<string, XstakOrder> } | { live: false; reason: string };

/** For the board: the XStak orders if they can be had within XSTAK_BOARD_WAIT_MS, else why not (the read goes on). */
export async function readXstakForBoard(from: string): Promise<XstakRead> {
  if (!xstakConfigured()) return { live: false, reason: "the XStak keys are not set" };
  const read = getXstakOrders(from);
  const waited = await Promise.race([read.then((v) => ({ v })), new Promise<null>((r) => setTimeout(() => r(null), XSTAK_BOARD_WAIT_MS))]).catch((e: unknown) => ({ e }));
  if (!waited) {
    read.catch(() => undefined);
    return { live: false, reason: "still being read from XStak (it is slow); shown on the next refresh" };
  }
  if ("e" in waited) return { live: false, reason: xstakWhy(waited.e) };
  return { live: true, at: waited.v.at, byOrder: new Map(waited.v.orders.map((o) => [o.order, o])) };
}
