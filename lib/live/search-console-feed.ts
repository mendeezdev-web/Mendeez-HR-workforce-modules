import { createSign } from "node:crypto";
import { cached, TTL } from "@/lib/services/cache";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";

// SEO: Google Search Console (searchanalytics.query), live. Read-only: the webmasters.readonly scope.
// Needs two env values:
//   GSC_SERVICE_ACCOUNT_JSON  the full service-account key file (JSON) as one string
//   GSC_SITE_URL              the Search Console property, e.g. sc-domain:mendeez.com or https://mendeez.com/
// The service account must be added as a user on that property in Search Console.
// Not connected: null with the reason. Results are cached for an hour; the access token for 50 minutes.
// Status: written but not verified against Google. No credentials exist yet, so this has not run against the live API.

const NOT_CONNECTED = "Search Console is not connected (GSC_SERVICE_ACCOUNT_JSON and GSC_SITE_URL are not set).";
const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API_BASE = "https://www.googleapis.com/webmasters/v3/sites";
const WINDOW_DAYS = 28;
const LAG_DAYS = 3; // Search Console data trails by a few days
const DAY_MS = 86_400_000;
const CALL_TIMEOUT_MS = 30_000;

export type SeoGsc = {
  as_of: string;
  window: string;
  source: string;
  note: string;
  totals: { clicks: number; impressions: number; ctr_pct: number; position: number };
  top_queries?: { q: string; clicks: number; impressions: number; ctr_pct: number; position: number }[];
  top_pages?: { path: string; clicks: number; impressions: number; ctr_pct: number; position: number }[];
};

type ServiceAccount = { client_email: string; private_key: string };
type GscRow = { keys?: string[]; clicks: number; impressions: number; ctr: number; position: number };
type GscResponse = { rows?: GscRow[]; error?: { message?: string } };

function serviceAccount(raw: string): ServiceAccount {
  let parsed: { client_email?: string; private_key?: string } | null = null;
  try {
    parsed = JSON.parse(raw) as { client_email?: string; private_key?: string };
  } catch {
    parsed = null;
  }
  if (!parsed?.client_email || !parsed.private_key) {
    throw new Error("GSC_SERVICE_ACCOUNT_JSON is not a service-account key (client_email and private_key missing)");
  }
  return { client_email: parsed.client_email, private_key: parsed.private_key.replace(/\\n/g, "\n") };
}

const b64url = (s: string) => Buffer.from(s).toString("base64url");

// RS256 JWT for the OAuth2 jwt-bearer grant, signed with node:crypto.
function signAssertion(sa: ServiceAccount): string {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }));
  const unsigned = `${head}.${claims}`;
  const sig = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key).toString("base64url");
  return `${unsigned}.${sig}`;
}

async function accessToken(sa: ServiceAccount): Promise<string> {
  return cached("seo:gsc-token", 50 * 60, async () => {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signAssertion(sa) }).toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string; error_description?: string };
    if (!res.ok || !body.access_token) {
      throw new Error(`Google sign-in failed: ${body.error_description || body.error || `HTTP ${res.status}`}`);
    }
    return body.access_token;
  });
}

async function search(token: string, siteUrl: string, body: Record<string, unknown>): Promise<GscRow[]> {
  const res = await fetch(`${API_BASE}/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  const j = (await res.json().catch(() => ({}))) as GscResponse;
  if (!res.ok) throw new Error(`Search Console query failed: ${j.error?.message?.slice(0, 160) || `HTTP ${res.status}`}`);
  return j.rows ?? [];
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const pct = (ctr: number) => Math.round(ctr * 10000) / 100;
const pos = (p: number) => Math.round(p * 10) / 10;
const metrics = (r: GscRow) => ({ clicks: Math.round(r.clicks), impressions: Math.round(r.impressions), ctr_pct: pct(r.ctr), position: pos(r.position) });
const pathOf = (url: string) => {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};
const byClicks = (rows: GscRow[]) => [...rows].sort((a, b) => b.clicks - a.clicks);

async function fetchSeo(sa: ServiceAccount, siteUrl: string): Promise<SeoGsc> {
  const token = await accessToken(sa);
  const end = new Date(Date.now() - LAG_DAYS * DAY_MS);
  const start = new Date(end.getTime() - (WINDOW_DAYS - 1) * DAY_MS);
  const range = { startDate: ymd(start), endDate: ymd(end) };
  const [totals, queries, pages] = await Promise.all([
    search(token, siteUrl, range), // no dimensions: one row with the property totals
    search(token, siteUrl, { ...range, dimensions: ["query"], rowLimit: 25 }),
    search(token, siteUrl, { ...range, dimensions: ["page"], rowLimit: 15 }),
  ]);
  const t: GscRow = totals[0] ?? { clicks: 0, impressions: 0, ctr: 0, position: 0 };
  return {
    as_of: ymd(new Date()),
    window: `${range.startDate} to ${range.endDate} (${WINDOW_DAYS} days)`,
    source:
      "Google Search Console searchanalytics.query, live (mendeez property). Not verified against Google yet: no Search Console credentials exist, so this path has not run against the live API.",
    note: "GSC anonymizes low-volume queries, so the query rows add up to less than the totals. CTR and position are GSC averages.",
    totals: metrics(t),
    top_queries: byClicks(queries)
      .slice(0, 15)
      .map((r) => ({ q: r.keys?.[0] ?? "(unknown)", ...metrics(r) })),
    top_pages: byClicks(pages)
      .slice(0, 15)
      .map((r) => ({ path: pathOf(r.keys?.[0] ?? ""), ...metrics(r) })),
  };
}

// SEO for the e-com report: live Search Console. Null with the reason when not connected or when the call fails.
export async function getSeoGsc(): Promise<SeoGsc | null> {
  const siteUrl = process.env.GSC_SITE_URL?.trim();
  const rawKey = process.env.GSC_SERVICE_ACCOUNT_JSON?.trim();
  if (!siteUrl || !rawKey) {
    markFallback("seo-gsc", NOT_CONNECTED);
    return null;
  }
  try {
    const data = await cached("seo:gsc", TTL.config, () => fetchSeo(serviceAccount(rawKey), siteUrl));
    clearFallback("seo-gsc");
    return data;
  } catch (e) {
    const reason = e instanceof Error ? e.message.slice(0, 200) : "request failed";
    console.warn("[seo-gsc] not pulled:", reason);
    markFallback("seo-gsc", `Search Console did not answer (${reason}), so SEO is not shown.`);
    return null;
  }
}
