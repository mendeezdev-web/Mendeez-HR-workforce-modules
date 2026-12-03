const FRESH_MS = 10 * 60_000; // shared across all visitors: Meta is called at most once per 10 minutes
const GRAPH = "https://graph.facebook.com/v23.0";

/** The reason a live Meta card shows when the token is missing. Every Meta read checks this first. */
export const META_TOKEN_MISSING = "META_ACCESS_TOKEN is not set";

export type MetaCampaign = {
  name: string;
  status: string;
  spend: number;
  purchases: number;
  revenue: number;
  roas: number;
};
export type MetaPeriod = { spend: number; purchases: number; revenue: number; roas: number; campaigns: MetaCampaign[] };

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
  const hit = arr.find((a) => {
    const t = String((a as { action_type?: string }).action_type || "");
    return t === "purchase" || t === "omni_purchase" || t === "offsite_conversion.fb_pixel_purchase";
  }) as { value?: unknown } | undefined;
  return n(hit?.value);
}

/** Removes the access token from any text before it reaches a log or a page. */
export function scrubMeta(text: string) {
  return text.replace(/access_token=[^&\s"']+/g, "access_token=***");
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
    if (!resp.ok) throw new Error(`Meta ${what} answered HTTP ${resp.status}`);
    const body = (await resp.json()) as { data?: Record<string, unknown>[]; paging?: { next?: string } };
    out.push(...(body.data || []));
    next = body.paging?.next || null;
  }
  if (next) throw new Error(`Meta ${what} has more rows than this build reads`);
  return out;
}

/**
 * The Mendeez ad accounts to read. META_AD_ACCOUNT_ID is always included; other active accounts named Mendeez
 * are added from /me/adaccounts, minus META_AD_ACCOUNT_EXCLUDE. Throws "missing-account" when none is found.
 */
export async function metaAccounts(): Promise<{ id: string; name: string }[]> {
  const primary = String(process.env.META_AD_ACCOUNT_ID || "").trim().replace(/^act_/, "");
  const exclude = new Set(
    String(process.env.META_AD_ACCOUNT_EXCLUDE || "")
      .split(",")
      .map((s) => s.trim().replace(/^act_/, ""))
      .filter(Boolean),
  );
  let found: { id: string; name: string }[] = [];
  try {
    const data = await graphRows("/me/adaccounts", { fields: "id,name,account_status", limit: "100" }, 4);
    found = data
      .map((a) => ({
        id: String(a.id || "").replace(/^act_/, ""),
        name: String(a.name || ""),
        status: n(a.account_status),
      }))
      .filter((a) => a.id && !exclude.has(a.id))
      .filter((a) => a.id === primary || (a.status === 1 && /mendeez/i.test(a.name)))
      .map((a) => ({ id: a.id, name: a.name }));
  } catch {
    found = [];
  }
  if (primary && !found.some((a) => a.id === primary)) found.unshift({ id: primary, name: "" });
  if (!found.length) throw new Error("missing-account");
  return found;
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
  if (cache && Date.now() - cache.at < FRESH_MS) return { month: cache.month, week: cache.week };
  const list = await metaAccounts();
  const monthRows: Record<string, unknown>[] = [];
  const weekRows: Record<string, unknown>[] = [];
  for (const ac of list) {
    monthRows.push(
      ...(await graphRows(
        `/act_${ac.id}/insights`,
        { level: "campaign", date_preset: "this_month", fields: "campaign_name,spend,actions,action_values", limit: "100" },
      )),
    );
    weekRows.push(
      ...(await graphRows(
        `/act_${ac.id}/insights`,
        { level: "campaign", date_preset: "last_7d", fields: "campaign_name,spend,actions,action_values", limit: "100" },
      )),
    );
  }
  const month = period(monthRows);
  const week = period(weekRows);
  cache = { at: Date.now(), month, week };
  return { month, week };
}
