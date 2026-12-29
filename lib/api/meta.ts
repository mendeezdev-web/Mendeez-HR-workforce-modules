import { FRESH_MS_10_MIN, GRAPH, META_TOKEN_MISSING, PURCHASE_ACTION_TYPES } from "@/lib/constants";
import type { MetaPeriod } from "@/lib/types";
import { rupeeRate } from "@/lib/live/ad-money";

let cache: { at: number; month: MetaPeriod; week: MetaPeriod } | null = null;

export function metaToken() {
  return (process.env.META_ACCESS_TOKEN || "").trim();
}

export function metaConfigured() {
  return Boolean(metaToken());
}

/** null when Meta can be called, otherwise the plain reason it cannot. */
export function metaGate(): string | null {
  return metaConfigured() ? null : META_TOKEN_MISSING;
}

function n(v: unknown) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

/** Purchase count or purchase value from a Graph `actions` / `action_values` list. */
export function purchases(arr: unknown) {
  if (!Array.isArray(arr)) return 0;
  // Meta lists several purchase-like types for the same sales, in no fixed order. They are not added up (that would
  // count a sale twice); one is picked by a fixed preference, so the figure cannot change between two pulls.
  for (const want of PURCHASE_ACTION_TYPES) {
    const hit = arr.find((a) => String((a as { action_type?: string }).action_type || "") === want) as { value?: unknown } | undefined;
    if (hit) return n(hit.value);
  }
  return 0;
}

/** Removes the access token from any text before it reaches a log or a page. */
export function scrubMeta(text: string) {
  return text.replace(/access_token=[^&\s"']+/g, "access_token=***");
}

/** A refusal from the Graph API: Meta's own error code and wording, token already removed. */
export class MetaError extends Error {
  constructor(message: string, readonly code: number, readonly detail: string) {
    super(message);
  }
}

/** One plain sentence saying why Meta figures are missing, from whatever getMeta threw. */
export function metaProblem(e: unknown): string {
  if (e instanceof AdMoneyError) return `${e.message}.`;
  if (e instanceof Error && e.message === "missing-account") return "The Meta token is set, but META_AD_ACCOUNT_ID is blank and no Mendeez ad account was found.";
  if (e instanceof MetaError) {
    if (e.code === 190) return "Meta rejected the saved token: it is expired, withdrawn, or was pasted wrongly. Save a working META_ACCESS_TOKEN where this site is hosted, then redeploy.";
    if (e.code === 10 || e.code === 200 || e.code === 100) return `Meta refused the request: the token may not read this ad account (needs ads_read).${e.detail ? ` Meta said: ${e.detail}` : ""}`;
    if (e.code === 4 || e.code === 17 || e.code === 80000 || e.code === 80004) return "Meta is limiting requests for this ad account right now. Try again in a few minutes.";
    return `${e.message}.${e.detail ? ` Meta said: ${e.detail}` : ""}`;
  }
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return "Meta did not answer within 30 seconds. Reload to try again.";
  return "Meta could not be reached from the server. Reload to try again.";
}

/**
 * Every page of a Graph list (read-only GET). Throws when a call fails or when the list is longer than `maxPages`,
 * so a card never shows a silently truncated total. Error text carries the endpoint and HTTP status, never the URL.
 */
export async function graphRows(path: string, params: Record<string, string>, maxPages = 20): Promise<Record<string, unknown>[]> {
  const token = metaToken();
  if (!token) throw new Error("missing-meta");
  const url = new URL(GRAPH + path);
  for (const [k, v] of Object.entries({ limit: "500", ...params })) url.searchParams.set(k, v);
  url.searchParams.set("access_token", token);
  const what = path.split("/").pop() || path;
  const out: Record<string, unknown>[] = [];
  let next: string | null = url.toString();
  for (let page = 0; next && page < maxPages; page++) {
    const resp: Response = await fetch(next, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
    if (!resp.ok) {
      const err = ((await resp.json().catch(() => ({}))) as { error?: { message?: string; code?: number } }).error || {};
      throw new MetaError(`Meta ${what} answered HTTP ${resp.status}`, err.code || 0, scrubMeta(String(err.message || "")).slice(0, 200));
    }
    const body = (await resp.json()) as { data?: Record<string, unknown>[]; paging?: { next?: string } };
    out.push(...(body.data || []));
    next = body.paging?.next || null;
  }
  if (next) throw new Error(`Meta ${what} has more rows than this build reads`);
  return out;
}

/**
 * The Mendeez ad accounts to read. META_AD_ACCOUNT_ID is always included; other active accounts named Mendeez
 * are added from /me/adaccounts, minus META_AD_ACCOUNT_EXCLUDE. Throws "missing-account" when none is found. `currency` is blank when
 * Meta did not say: metaRate() then asks the account itself, and refuses if there is still no answer.
 */
export async function metaAccounts(): Promise<{ id: string; name: string; currency: string }[]> {
  const primary = String(process.env.META_AD_ACCOUNT_ID || "").trim().replace(/^act_/, "");
  const exclude = new Set(
    String(process.env.META_AD_ACCOUNT_EXCLUDE || "")
      .split(",")
      .map((s) => s.trim().replace(/^act_/, ""))
      .filter(Boolean),
  );
  let found: { id: string; name: string; currency: string }[] = [];
  try {
    const data = await graphRows("/me/adaccounts", { fields: "id,name,account_status,currency", limit: "100" }, 4);
    found = data
      .map((a) => ({
        id: String(a.id || "").replace(/^act_/, ""),
        name: String(a.name || ""),
        currency: String(a.currency || ""),
        status: n(a.account_status),
      }))
      .filter((a) => a.id && !exclude.has(a.id))
      .filter((a) => a.id === primary || (a.status === 1 && /mendeez/i.test(a.name)))
      .map((a) => ({ id: a.id, name: a.name, currency: a.currency }));
  } catch {
    found = [];
  }
  if (primary && !found.some((a) => a.id === primary)) found.unshift({ id: primary, name: "", currency: "" });
  if (!found.length) throw new Error("missing-account");
  return found;
}

const currencyOf = new Map<string, string>();

/** Rupees per unit of this ad account's own currency. Throws a plain sentence when it cannot be converted. */
export async function metaRate(account: { id: string; name: string; currency: string }): Promise<number> {
  let code = account.currency || currencyOf.get(account.id) || "";
  if (!code) {
    const token = metaToken();
    if (!token) throw new Error("missing-meta");
    const url = new URL(`${GRAPH}/act_${account.id}`);
    url.searchParams.set("fields", "currency");
    url.searchParams.set("access_token", token);
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new MetaError(`Meta account answered HTTP ${res.status}`, 0, "");
    code = String(((await res.json()) as { currency?: string }).currency || "");
  }
  if (code) currencyOf.set(account.id, code);
  try {
    return (await rupeeRate(code)).rate;
  } catch (e) {
    throw new AdMoneyError(`Meta${account.name ? ` (${account.name})` : ""}: ${e instanceof Error ? e.message : "no exchange rate"}`);
  }
}

/** An account whose money cannot be turned into rupees. The message is written for the page. */
export class AdMoneyError extends Error {}

/** Insight rows with spend and purchase value turned into rupees, so rows of two accounts can be added. Counts are untouched. */
export function rowsInRupees(rows: Record<string, unknown>[], rate: number): Record<string, unknown>[] {
  if (rate === 1) return rows;
  return rows.map((r) => ({
    ...r,
    spend: n(r.spend) * rate,
    ...(r.cpc == null ? {} : { cpc: n(r.cpc) * rate }),
    action_values: Array.isArray(r.action_values) ? r.action_values.map((a) => ({ ...(a as object), value: n((a as { value?: unknown }).value) * rate })) : r.action_values,
  }));
}

function period(data: Record<string, unknown>[]): MetaPeriod {
  let spend = 0;
  let buy = 0;
  let revenue = 0;
  const campaigns = data.map((row) => {
    const s = n(row.spend);
    const p = purchases(row.actions);
    const r = purchases(row.action_values);
    spend += s;
    buy += p;
    revenue += r;
    return {
      name: String(row.campaign_name || ""),
      status: "",
      spend: s,
      purchases: p,
      revenue: r,
      roas: s > 0 ? r / s : 0,
    };
  });
  campaigns.sort((a, b) => b.spend - a.spend);
  return { spend, purchases: buy, revenue, roas: spend > 0 ? revenue / spend : 0, campaigns: campaigns.slice(0, 20) };
}

/** Month-to-date and last-7-day campaign totals for the Marketing overview. Throws when the token or account is missing. */
export async function getMeta() {
  if (cache && Date.now() - cache.at < FRESH_MS_10_MIN) return { month: cache.month, week: cache.week };
  const list = await metaAccounts();
  const monthRows: Record<string, unknown>[] = [];
  const weekRows: Record<string, unknown>[] = [];
  for (const ac of list) {
    const rate = await metaRate(ac);
    monthRows.push(
      ...rowsInRupees(await graphRows(
        `/act_${ac.id}/insights`,
        { level: "campaign", date_preset: "this_month", fields: "campaign_name,spend,actions,action_values", limit: "100" },
      ), rate),
    );
    weekRows.push(
      ...rowsInRupees(await graphRows(
        `/act_${ac.id}/insights`,
        { level: "campaign", date_preset: "last_7d", fields: "campaign_name,spend,actions,action_values", limit: "100" },
      ), rate),
    );
  }
  const month = period(monthRows);
  const week = period(weekRows);
  cache = { at: Date.now(), month, week };
  return { month, week };
}
