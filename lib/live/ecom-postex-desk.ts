// PostEx live read for the E-com Ops board ("Do this now" and the courier cards).
//
// Port of the PostEx part of finance-dashboard/tools/refresh_ecom_ops.mjs (which wrote data/ecom_ops_postex.json hourly and
// went stale whenever the laptop or the Action did not run). Here every number is read from PostEx itself:
//   - GET /get-all-order for the board window (one call): status, booking time, COD, PostEx fee + tax, return fee.
//   - GET /track-order/<cn> for parcels still on the road (and returned ones GTech has not posted): the step history
//     (failed attempts and their reason, waiting at the hub, return started). Re-read every 30 minutes.
//   - GET /payment-status/<cn> for delivered parcels: whether PostEx has paid it to us (settlement date, receipt no.).
//     A settled parcel is never asked again; an unsettled one is asked again after 3 hours.
// The per-parcel reads run behind the page (a few at a time). The board uses what has been read so far and says how many
// are still waiting, so a number is never guessed.
// Each per-parcel answer is also saved in app_postex_detail (scripts/sql/ecom-desk.sql), and every server loads what the
// others saved. So a restart or a second server does not ask PostEx for thousands of parcels again, and a settled
// parcel is asked once in total. Without the table the reads are kept in this server's memory only, as before.
//
// READ-ONLY: GET requests only. POSTEX_API_TOKEN stays on the server and is never logged. Customer names, phones and
// addresses in PostEx answers are dropped; event messages keep no long digit runs.
// The calls themselves (10-day pieces, retries on timeouts and 5xx) are in lib/api/postex.ts.
import { DETAIL_CONCURRENCY, POSTEX_DETAIL_KEEP_DAYS, POSTEX_DETAIL_RETRY_MS, POSTEX_DETAIL_SYNC_MS, ECOM_POSTEX_DESK_FAIL_TTL_MS, ECOM_POSTEX_DESK_STALE_OK_MS, HIST_TTL_MS, LIST_CONCURRENCY, LIST_TTL_MS, PAY_RECHECK_MS, hist, pay } from "@/lib/constants";
import type { DeskParcel, DeskPostexRead, PostexDetailRow, PxEvent, PxHistory, PxPay } from "@/lib/types";
import { dbSelect, dbUpsert } from "@/lib/api/db";
import { keepRunning, postexConfigured, postexGet, postexMissing, postexOrders, postexWhy } from "@/lib/api/postex";

let list: { at: number; ttl: number; from: string; data: DeskPostexRead } | null = null;
let listInflight: Promise<DeskPostexRead> | null = null;

let detailInflight: Promise<void> | null = null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const r2 = (x: number) => Math.round(x * 100) / 100;
const pktStamp = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
export function postexDeskConfigured() {
  return postexConfigured();
}

/** PKT local time text ("2026-12-01 10:11:12" or "2026-12-01T10:11:12") to epoch ms. */
export function pxTime(s: string | null | undefined): number {
  if (!s) return NaN;
  const t = String(s).trim().replace(" ", "T");
  if (/[zZ]|[+-]\d\d:\d\d$/.test(t)) return Date.parse(t);
  return Date.parse((t.length === 10 ? t + "T00:00:00" : t.slice(0, 19)) + "+05:00");
}

// Same order-number parser as refresh_ecom_ops.mjs: "MND219227", "mnd-219227, x" -> "MND-219227".
export function pxRef(v: unknown) {
  const t = String(v ?? "").replace(/\s+/g, "").split(",")[0].toUpperCase();
  const m = t.match(/^MND-?(\d{4,})/);
  return m ? "MND-" + m[1] : "";
}

async function readList(from: string): Promise<DeskPostexRead> {
  if (!postexConfigured()) return { live: false, reason: postexMissing() };
  try {
    const today = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
    const rows = await postexOrders(from, today, LIST_CONCURRENCY);
    const seen = new Map<string, DeskParcel>();
    for (const x of rows) {
      const cn = String(x.trackingNumber ?? "").trim();
      if (!cn) continue;
      seen.set(cn, {
        cn,
        ref: pxRef(x.orderRefNumber),
        st: String(x.transactionStatus ?? "").trim(),
        at: String(x.transactionDate ?? "").trim().replace(" ", "T").slice(0, 19),
        cod: Math.round(num(x.invoicePayment)),
        fee: r2(num(x.transactionFee) + num(x.transactionTax)),
        rfee: r2(num(x.reversalFee) + num(x.reversalTax)),
      });
    }
    return { live: true, at: pktStamp(), from, parcels: [...seen.values()] };
  } catch (e) {
    const why = postexWhy(e);
    console.warn("[ecom-postex-desk] PostEx list read failed:", why);
    return { live: false, reason: why };
  }
}

/** Every PostEx parcel booked since `from` (PKT day). Cached 5 minutes; concurrent callers share one read. Never rejects. */
export function readDeskPostex(from: string): Promise<DeskPostexRead> {
  if (list && list.from === from && Date.now() - list.at < list.ttl) return Promise.resolve(list.data);
  if (!listInflight) {
    listInflight = readList(from)
      .then((data) => {
        // a failed read keeps serving the last good list for up to 30 minutes, marked by its own time stamp, and is
        // tried again after FAIL_TTL_MS (not on every request)
        if (!data.live && list?.data.live && list.from === from && Date.now() - list.at < ECOM_POSTEX_DESK_STALE_OK_MS) {
          list = { ...list, ttl: Date.now() - list.at + ECOM_POSTEX_DESK_FAIL_TTL_MS };
          return list.data;
        }
        list = { at: Date.now(), ttl: data.live ? LIST_TTL_MS : ECOM_POSTEX_DESK_FAIL_TTL_MS, from, data };
        return data;
      })
      .finally(() => {
        listInflight = null;
      });
    keepRunning(listInflight);
  }
  return listInflight;
}

async function readHistory(cn: string): Promise<PxHistory> {
  const r = await postexGet("/track-order/" + encodeURIComponent(cn));
  const dist = (r.dist ?? {}) as { transactionStatusHistory?: Record<string, unknown>[] };
  const ev: PxEvent[] = (dist.transactionStatusHistory ?? [])
    .map((e) => ({
      c: String(e.transactionStatusMessageCode ?? ""),
      m: String(e.transactionStatusMessage ?? "").replace(/\d{6,}/g, "#").slice(0, 80),
      at: String(e.updatedAt ?? "").replace(" ", "T").slice(0, 19),
    }))
    .sort((a, b) => a.at.localeCompare(b.at));
  // codes: 0013 attempt made: <reason>; 0038 waiting for delivery at the hub; 0004 en route for delivery;
  // 0039/0040 waiting for return / return initiated, 0037 return to, 0032 en route to merchant
  const att = ev.filter((e) => e.c === "0013");
  const retStart = ev.find((e) => /^(0039|0040|0037|0032)$/.test(e.c));
  return {
    last: ev[ev.length - 1] ?? null,
    attempts: att.length,
    att_at: att.length ? att[att.length - 1].at : "",
    att_reason: att.length ? att[att.length - 1].m.replace(/^Attempt Made:\s*/i, "") : "",
    ret_at: retStart ? retStart.at : "",
    events: ev.slice(-8),
  };
}

async function readPay(cn: string): Promise<PxPay> {
  const r = await postexGet("/payment-status/" + encodeURIComponent(cn));
  const d = (r.dist ?? {}) as Record<string, unknown>;
  const settle = d.settle === true || String(d.settle).toLowerCase() === "true";
  return { settle, sdate: settle ? String(d.settlementDate ?? "").slice(0, 10) : "", cpr: settle ? String(d.cpr1 || d.cpr2 || "").slice(0, 30) : "" };
}

// ---- the saved copy of the per-parcel reads --------------------------------------------------------------------------
const store = { syncedAt: 0, newest: 0, offUntil: 0, queue: [] as PostexDetailRow[] };

function storeFailed(what: string, e: unknown) {
  store.offUntil = Date.now() + POSTEX_DETAIL_RETRY_MS;
  console.warn(`[ecom-postex-desk] saved parcel reads ${what} failed (run scripts/sql/ecom-desk.sql):`, e instanceof Error ? e.message.slice(0, 120) : "failed");
}

/** Puts stored rows into the in-memory maps. A row replaces what is in memory only when it was read later. */
export function mergeDetailRows(rows: PostexDetailRow[]): number {
  let newest = 0;
  for (const r of rows) {
    const at = Number(r.read_at);
    if (!r.cn || !Number.isFinite(at) || !r.doc || typeof r.doc !== "object") continue;
    newest = Math.max(newest, at);
    if (r.kind === "hist") {
      if ((hist.get(r.cn)?.at ?? 0) < at) hist.set(r.cn, { at, st: r.st ?? "", h: r.doc as PxHistory });
    } else if (r.kind === "pay") {
      if ((pay.get(r.cn)?.at ?? 0) < at) pay.set(r.cn, { at, p: r.doc as PxPay });
    }
  }
  return newest;
}

// Loads what other servers (or this one before a restart) saved: everything on the first call, then only newer rows.
async function syncDetails(): Promise<void> {
  const now = Date.now();
  if (now < store.offUntil || now - store.syncedAt < POSTEX_DETAIL_SYNC_MS) return;
  store.syncedAt = now;
  try {
    // a read is saved some minutes after it was made, so each load reaches back over the last run as well
    const since = store.newest ? store.newest - HIST_TTL_MS : now - POSTEX_DETAIL_KEEP_DAYS * 864e5;
    const rows = await dbSelect<PostexDetailRow>("app_postex_detail", `select=cn,kind,read_at,st,doc&read_at=gt.${Math.floor(since)}&order=read_at.asc`);
    store.newest = Math.max(store.newest, mergeDetailRows(rows));
  } catch (e) {
    storeFailed("load", e);
  }
}

// Saves the reads made since the last flush. A failed save keeps the rows in memory (the board still has them).
async function flushDetails(): Promise<void> {
  if (!store.queue.length || Date.now() < store.offUntil) {
    if (store.queue.length > 5000) store.queue.length = 0;
    return;
  }
  const rows = store.queue.splice(0, store.queue.length);
  try {
    for (let i = 0; i < rows.length; i += 500) await dbUpsert("app_postex_detail", rows.slice(i, i + 500), "cn,kind");
  } catch (e) {
    storeFailed("save", e);
  }
}

export function historyOf(cn: string): PxHistory | null {
  return hist.get(cn)?.h ?? null;
}
export function payOf(cn: string): PxPay | null {
  return pay.get(cn)?.p ?? null;
}

/** Which parcels still need a history or payment read. `wantHistory` is the set of CNs the board needs a history for. */
function work(parcels: DeskParcel[], wantHistory: Set<string>) {
  const now = Date.now();
  const h = parcels.filter((p) => wantHistory.has(p.cn)).filter((p) => {
    const c = hist.get(p.cn);
    return !c || c.st !== p.st || now - c.at > HIST_TTL_MS;
  });
  const pz = parcels
    .filter((p) => p.st === "Delivered")
    .filter((p) => {
      const c = pay.get(p.cn);
      return !c || (!c.p.settle && now - c.at > PAY_RECHECK_MS);
    })
    .sort((a, b) => a.at.localeCompare(b.at)); // oldest first: those are the ones PostEx may owe
  return { h, pz };
}

export function detailProgress(parcels: DeskParcel[], wantHistory: Set<string>) {
  const delivered = parcels.filter((p) => p.st === "Delivered");
  return {
    histWanted: wantHistory.size,
    histRead: parcels.filter((p) => wantHistory.has(p.cn) && hist.has(p.cn)).length,
    payWanted: delivered.length,
    payRead: delivered.filter((p) => pay.has(p.cn)).length,
    running: Boolean(detailInflight),
  };
}

/**
 * Reads the missing histories and payment states behind the page. Waits at most `waitMs`, then returns; the reads go on
 * and the next board build uses them. One run at a time.
 */
export async function refreshDetails(parcels: DeskParcel[], wantHistory: Set<string>, waitMs: number): Promise<void> {
  if (!postexConfigured()) return;
  if (!detailInflight) {
    await syncDetails();
    const { h, pz } = work(parcels, wantHistory);
    if (!h.length && !pz.length) return;
    const jobs: (() => Promise<void>)[] = [
      ...h.map((p) => async () => {
        try {
          const h = await readHistory(p.cn);
          const at = Date.now();
          hist.set(p.cn, { at, st: p.st, h });
          store.queue.push({ cn: p.cn, kind: "hist", read_at: at, st: p.st, doc: h });
        } catch {
          /* next run */
        }
      }),
      ...pz.map((p) => async () => {
        try {
          const answer = await readPay(p.cn);
          const at = Date.now();
          pay.set(p.cn, { at, p: answer });
          store.queue.push({ cn: p.cn, kind: "pay", read_at: at, st: null, doc: answer });
        } catch {
          /* next run */
        }
      }),
    ];
    let next = 0;
    const workers = Array.from({ length: Math.min(DETAIL_CONCURRENCY, jobs.length) }, async () => {
      while (next < jobs.length) {
        await jobs[next++]();
        // save as the run goes, so a run that is cut short keeps what it read
        if (store.queue.length >= 200) await flushDetails();
      }
    });
    detailInflight = Promise.all(workers)
      .then(() => flushDetails())
      .finally(() => {
        detailInflight = null;
      });
    // the reads go on after the page is sent (on Vercel only if handed to after())
    keepRunning(detailInflight);
  }
  const running = detailInflight;
  if (!running) return;
  await Promise.race([running, sleep(waitMs)]);
}
