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
//
// READ-ONLY: GET requests only. POSTEX_API_TOKEN stays on the server and is never logged. Customer names, phones and
// addresses in PostEx answers are dropped; event messages keep no long digit runs.

const PX_BASE = "https://api.postex.pk/services/integration/api/order/v1";
const LIST_TTL_MS = 5 * 60_000;
const FAIL_TTL_MS = 60_000;
const HIST_TTL_MS = 30 * 60_000;
const PAY_RECHECK_MS = 3 * 3600e3;
const REQUEST_TIMEOUT_MS = 60_000; // get-all-order for 60 days took 45 s on 2026-12-08, so the list is read in 10-day pieces
const LIST_CHUNK_DAYS = 10;
const LIST_CONCURRENCY = 3;
const DETAIL_CONCURRENCY = 6;

export type DeskParcel = {
  cn: string;
  ref: string; // Shopify order name (MND-123456) or "" for manual slips
  st: string; // PostEx transactionStatus
  at: string; // booking time, PKT "YYYY-MM-DDTHH:MM:SS"
  cod: number;
  fee: number; // PostEx fee + tax
  rfee: number; // return (reversal) fee + tax
};
export type PxEvent = { c: string; m: string; at: string };
export type PxHistory = {
  last: PxEvent | null;
  attempts: number;
  att_at: string;
  att_reason: string;
  ret_at: string;
  events: PxEvent[];
};
export type PxPay = { settle: boolean; sdate: string; cpr: string };

export type DeskPostexRead = { live: true; at: string; from: string; parcels: DeskParcel[] } | { live: false; reason: string };

let list: { at: number; ttl: number; from: string; data: DeskPostexRead } | null = null;
let listInflight: Promise<DeskPostexRead> | null = null;
const hist = new Map<string, { at: number; st: string; h: PxHistory }>();
const pay = new Map<string, { at: number; p: PxPay }>();
let detailInflight: Promise<void> | null = null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const r2 = (x: number) => Math.round(x * 100) / 100;
const pktStamp = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
const token = () => process.env.POSTEX_API_TOKEN?.trim() ?? "";

export function postexDeskConfigured() {
  return Boolean(token());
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

async function pxGet(path: string, timeoutMs = 20_000): Promise<Record<string, unknown>> {
  const tk = token();
  if (!tk) throw new Error("POSTEX_API_TOKEN is not set");
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(PX_BASE + path, { method: "GET", headers: { token: tk }, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      await sleep(2000 * (attempt + 1));
      continue;
    }
    if (!res.ok) throw new Error(`PostEx HTTP ${res.status}`);
    return (await res.json()) as Record<string, unknown>;
  }
  throw new Error("PostEx unreachable");
}

async function readList(from: string): Promise<DeskPostexRead> {
  if (!token()) return { live: false, reason: "POSTEX_API_TOKEN is not set" };
  try {
    const today = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
    const ranges: [string, string][] = [];
    for (let a = from; a <= today; ) {
      const endMs = Date.parse(a + "T00:00:00Z") + (LIST_CHUNK_DAYS - 1) * 864e5;
      const b = new Date(endMs).toISOString().slice(0, 10);
      ranges.push([a, b < today ? b : today]);
      a = new Date(endMs + 864e5).toISOString().slice(0, 10);
    }
    const pieces: Record<string, unknown>[][] = new Array(ranges.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(LIST_CONCURRENCY, ranges.length) }, async () => {
      while (next < ranges.length) {
        const i = next++;
        const [a, b] = ranges[i];
        const j = await pxGet(`/get-all-order?orderStatusId=0&startDate=${a}&endDate=${b}`, REQUEST_TIMEOUT_MS);
        if (String(j.statusCode) !== "200" || !Array.isArray(j.dist)) throw new Error("PostEx get-all-order: unexpected answer");
        pieces[i] = j.dist as Record<string, unknown>[];
      }
    }));
    const seen = new Map<string, DeskParcel>();
    for (const x of pieces.flat()) {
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
    console.warn("[ecom-postex-desk] PostEx list read failed:", e instanceof Error ? e.message.replace(/token\S*/gi, "") : "error");
    return { live: false, reason: e instanceof Error && /HTTP \d+/.test(e.message) ? `PostEx answered ${e.message.replace("PostEx ", "")}` : "PostEx did not answer" };
  }
}

/** Every PostEx parcel booked since `from` (PKT day). Cached 5 minutes; concurrent callers share one read. Never rejects. */
export function readDeskPostex(from: string): Promise<DeskPostexRead> {
  if (list && list.from === from && Date.now() - list.at < list.ttl) return Promise.resolve(list.data);
  if (!listInflight) {
    listInflight = readList(from)
      .then((data) => {
        // a failed read keeps serving the last good list for up to 30 minutes, marked by its own time stamp
        if (!data.live && list?.data.live && Date.now() - list.at < 30 * 60_000) return list.data;
        list = { at: Date.now(), ttl: data.live ? LIST_TTL_MS : FAIL_TTL_MS, from, data };
        return data;
      })
      .finally(() => {
        listInflight = null;
      });
  }
  return listInflight;
}

// Statuses whose step history matters to the team (refresh_ecom_ops.mjs ACTIVE list).
export const PX_ACTIVE = /In Stock|Transferred|Delivery En-Route|Attempted|Picked|Under Verification|Return In-Transit/;

async function readHistory(cn: string): Promise<PxHistory> {
  const r = await pxGet("/track-order/" + encodeURIComponent(cn));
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
  const r = await pxGet("/payment-status/" + encodeURIComponent(cn));
  const d = (r.dist ?? {}) as Record<string, unknown>;
  const settle = d.settle === true || String(d.settle).toLowerCase() === "true";
  return { settle, sdate: settle ? String(d.settlementDate ?? "").slice(0, 10) : "", cpr: settle ? String(d.cpr1 || d.cpr2 || "").slice(0, 30) : "" };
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
  if (!token()) return;
  if (!detailInflight) {
    const { h, pz } = work(parcels, wantHistory);
    if (!h.length && !pz.length) return;
    const jobs: (() => Promise<void>)[] = [
      ...h.map((p) => async () => {
        try {
          hist.set(p.cn, { at: Date.now(), st: p.st, h: await readHistory(p.cn) });
        } catch {
          /* next run */
        }
      }),
      ...pz.map((p) => async () => {
        try {
          pay.set(p.cn, { at: Date.now(), p: await readPay(p.cn) });
        } catch {
          /* next run */
        }
      }),
    ];
    let next = 0;
    const workers = Array.from({ length: Math.min(DETAIL_CONCURRENCY, jobs.length) }, async () => {
      while (next < jobs.length) await jobs[next++]();
    });
    detailInflight = Promise.all(workers)
      .then(() => undefined)
      .finally(() => {
        detailInflight = null;
      });
  }
  const running = detailInflight;
  if (!running) return;
  await Promise.race([running, sleep(waitMs)]);
}
