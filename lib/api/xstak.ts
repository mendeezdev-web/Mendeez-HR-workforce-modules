// XStak order engine API: the one place that talks to it. Used for the Dex courier orders.
//
// READ-ONLY: one POST for the token, then GET requests only. The client secret and the token stay on the server and
// are never logged or put in an error message. Both addresses come from the environment (XSTAK_TOKEN_URL,
// XSTAK_ORDERS_BASE), so the host can change without a code change.
//
// Two steps, as XStak described them (2026-12-15, corrected 2026-12-16):
//   1. POST XSTAK_TOKEN_URL with the service account -> access_token (lives 300 s).
//   2. GET <orders base>/orders/sales_orders?order_status=&location_id=&start_date=&end_date=&size=&page=
//      with the header "Token: <access_token>". Status is an OMS status such as ORDER_DELIVERED.
//
// Checked against the live server on 2026-12-16. The orders base is https://x-unc.xstak.com/oe/v2 (the
// oe-unc-stage-local address first given was XStak's test server and answered HTTP 400). The Mendeez "Ecommerce"
// location in OMS is location_id 2021 (1139 returns nothing). The answer is { orders: [...], page: { number, size,
// total_pages, total_elements } } (an empty page spells it totalPages / totalElements). Each order has order_id
// (MND-...), date_time, status, total_amount_pkr, discount_pkr, shipping_price_pkr, payment_method, location_id,
// products[] (sku, quantity, item_total_pkr, price, item_name), booking (tracking_number, courier_code,
// brand_courier_name, active_courier_trackings_status) and customer (name, phone, email, shipping, billing).
import { TRIES, XSTAK_MAX_PAGES, XSTAK_TOKEN_MARGIN_MS, XSTAK_PAGE_SIZE, XSTAK_TIMEOUT_MS } from "@/lib/constants";

const env = (k: string) => process.env[k]?.trim() ?? "";

export const xstakConfigured = () => Boolean(env("XSTAK_TOKEN_URL") && env("XSTAK_ORDERS_BASE") && env("XSTAK_CLIENT_ID") && env("XSTAK_CLIENT_SECRET") && env("XSTAK_COMPANY_CODE"));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let token: { value: string; until: number } | null = null;
let tokenInflight: Promise<string> | null = null;

/** A short reason for a failed XStak read that is safe to show on a page (never contains a secret). */
export function xstakWhy(e: unknown): string {
  if (!(e instanceof Error)) return "XStak did not answer";
  if (e.name === "TimeoutError" || e.name === "AbortError") return "XStak took too long to answer";
  const http = e.message.match(/HTTP (\d+)/);
  if (http) return `XStak answered HTTP ${http[1]}`;
  if (/unexpected answer/.test(e.message)) return "XStak sent an answer the dashboard could not read";
  if (/not set/.test(e.message)) return "The XStak keys are not set";
  return "XStak did not answer";
}

async function newToken(): Promise<string> {
  if (!xstakConfigured()) throw new Error("An XStak key (XSTAK_TOKEN_URL, XSTAK_ORDERS_BASE, XSTAK_CLIENT_ID, XSTAK_CLIENT_SECRET, XSTAK_COMPANY_CODE) is not set");
  const res = await fetch(env("XSTAK_TOKEN_URL"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientId: env("XSTAK_CLIENT_ID"),
      clientSecret: env("XSTAK_CLIENT_SECRET"),
      grantType: "client_credentials",
      companyCode: env("XSTAK_COMPANY_CODE"),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(XSTAK_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`XStak token HTTP ${res.status}`);
  const j = (await res.json().catch(() => null)) as { access_token?: unknown; expires_in?: unknown } | null;
  const value = typeof j?.access_token === "string" ? j.access_token : "";
  if (!value) throw new Error("XStak token: unexpected answer");
  const life = Number(j?.expires_in) > 0 ? Number(j?.expires_in) * 1000 : 300_000;
  token = { value, until: Date.now() + life - XSTAK_TOKEN_MARGIN_MS };
  return value;
}

/** The current token. A new one is asked for when the old one is close to its end; concurrent callers share one call. */
export function xstakToken(): Promise<string> {
  if (token && Date.now() < token.until) return Promise.resolve(token.value);
  tokenInflight ??= newToken().finally(() => {
    tokenInflight = null;
  });
  return tokenInflight;
}

/**
 * GET one path under the orders base. Retries on 429, 5xx, timeouts and dropped connections (2 s, then 4 s). A 401
 * drops the token and asks once more with a new one. Any other 4xx is final. The error never includes a secret.
 */
export async function xstakGet(path: string): Promise<unknown> {
  const base = env("XSTAK_ORDERS_BASE").replace(/\/+$/, "");
  if (!base) throw new Error("XSTAK_ORDERS_BASE is not set");
  let last: unknown = new Error("XStak unreachable");
  for (let attempt = 0; attempt < TRIES; attempt++) {
    if (attempt) await sleep(2000 * attempt);
    let res: Response;
    try {
      res = await fetch(base + path, { method: "GET", headers: { Token: await xstakToken() }, cache: "no-store", signal: AbortSignal.timeout(XSTAK_TIMEOUT_MS) });
    } catch (e) {
      last = e;
      continue;
    }
    if (res.status === 401) {
      token = null;
      last = new Error("XStak HTTP 401");
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      last = new Error(`XStak HTTP ${res.status}`);
      continue;
    }
    if (!res.ok) throw new Error(`XStak HTTP ${res.status}`);
    try {
      return await res.json();
    } catch {
      last = new Error("XStak: unexpected answer (not JSON)");
    }
  }
  throw last;
}

/** The order rows in one page, whichever of the common wrappers XStak uses. null = a shape this does not know. */
function rowsOf(j: unknown): Record<string, unknown>[] | null {
  if (Array.isArray(j)) return j as Record<string, unknown>[];
  if (!j || typeof j !== "object") return null;
  const o = j as Record<string, unknown>;
  for (const k of ["data", "orders", "sales_orders", "content", "results", "items"]) {
    const v = o[k];
    if (Array.isArray(v)) return v as Record<string, unknown>[];
    if (v && typeof v === "object") {
      const inner = rowsOf(v);
      if (inner) return inner;
    }
  }
  return null;
}

/** How many pages XStak says there are, from either spelling it uses. null when the answer does not say. */
function totalPages(j: unknown): number | null {
  const page = j && typeof j === "object" ? (j as { page?: Record<string, unknown> }).page : undefined;
  const n = Number(page?.total_pages ?? page?.totalPages);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Every sales order in one status between two PKT days (inclusive), as XStak sends it. Reads page after page until
 * the last page XStak names, or a page that comes back short. `locationId` falls back to XSTAK_LOCATION_ID.
 */
export async function xstakOrders(status: string, from: string, to: string, locationId = env("XSTAK_LOCATION_ID")): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (let page = 1; page <= XSTAK_MAX_PAGES; page++) {
    const q = new URLSearchParams({ order_status: status });
    if (locationId) q.set("location_id", locationId);
    q.set("start_date", `${from}T00:00:00+05:00`);
    q.set("end_date", `${to}T23:59:59+05:00`);
    q.set("size", String(XSTAK_PAGE_SIZE));
    q.set("page", String(page));
    const answer = await xstakGet("/orders/sales_orders?" + q);
    const rows = rowsOf(answer);
    if (!rows) throw new Error("XStak sales_orders: unexpected answer");
    out.push(...rows);
    const pages = totalPages(answer);
    // The server may serve fewer than asked (it caps a page at 1,000), so "short" means short of what it served.
    if (!rows.length || (pages != null ? page >= pages : rows.length < XSTAK_PAGE_SIZE)) break;
  }
  return out;
}
