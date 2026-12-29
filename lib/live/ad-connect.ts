// Live TikTok, Snapchat and Google Ads figures, read straight from each platform's Marketing API once it is connected.
//
// Connecting: a person with the Marketing screen presses "Connect" on Marketing, signs in to the platform and approves
// read access. The platform sends them back to /api/oauth/<channel>/callback with a one-time code, which is swapped
// here for a token. The token is sealed (lib/services/secret-box.ts) and kept in app_config (AD_TOKENS_KEY); it is
// never shown on a page. The app's own ID and secret come from Vercel: TIKTOK_APP_ID / TIKTOK_APP_SECRET,
// SNAP_CLIENT_ID / SNAP_CLIENT_SECRET, and for Google GOOGLE_ADS_CLIENT_ID / GOOGLE_ADS_CLIENT_SECRET plus
// GOOGLE_ADS_DEVELOPER_TOKEN (and GOOGLE_ADS_LOGIN_CUSTOMER_ID, the manager account, when the account sits under one).
// Until they are set, the buttons say what is missing.
//
// Figures: this month to today, and the 7 days before today (Meta's this_month and last_7d), in the account's currency.
// TikTok's long-term token does not expire; Snapchat's and Google's access tokens are short and are renewed from the
// stored refresh token each time. Server-only.
import { AD_CHANNELS, AD_TOKENS_KEY } from "@/lib/constants";
import type { AdChannelId, AdChannelPeriod } from "@/lib/types";
import { addDays, daysOf, type AdDay, type DayRange } from "@/lib/marketing/channel-math";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { onOldKey, openSealed, resealed, seal } from "@/lib/services/secret-box";
import { supermetricsDaily, supermetricsFigures } from "@/lib/live/supermetrics";

type StoredToken = { sealed: string; by: string; at: string; account?: string };
type TokenDoc = Partial<Record<AdChannelId, StoredToken>>;

export type AdConnection = {
  id: AdChannelId;
  label: string;
  /** the app ID and secret are in Vercel */
  appReady: boolean;
  /** which Vercel settings are still missing */
  missing: string[];
  connected: boolean;
  by: string;
  at: string;
  /** the stored token can no longer be opened (its key changed, see secret-box.ts): connect again */
  broken: boolean;
};

const TIKTOK_API = "https://business-api.tiktok.com/open_api/v1.3";
const SNAP_AUTH = "https://accounts.snapchat.com/login/oauth2";
const SNAP_API = "https://adsapi.snapchat.com/v1";
const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
// Google retires an Ads API version about a year after it comes out. The newest that answers is used and remembered;
// GOOGLE_ADS_API_VERSION (e.g. v23) puts one first.
const GOOGLE_ADS_VERSIONS = ["v24", "v23", "v22", "v21"];

const env = (k: string) => (process.env[k] || "").trim();
const APP_KEYS: Record<AdChannelId, [id: string, secret: string, ...more: string[]]> = {
  tiktok: ["TIKTOK_APP_ID", "TIKTOK_APP_SECRET"],
  snapchat: ["SNAP_CLIENT_ID", "SNAP_CLIENT_SECRET"],
  google: ["GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_DEVELOPER_TOKEN"],
};
const app = (id: AdChannelId) => ({ id: env(APP_KEYS[id][0]), secret: env(APP_KEYS[id][1]), keys: APP_KEYS[id] as string[] });
const channel = (id: AdChannelId) => AD_CHANNELS.find((c) => c.id === id)!;
export const isAdChannel = (v: string): v is AdChannelId => AD_CHANNELS.some((c) => c.id === v);

/** The address the platform sends people back to. It must be entered exactly like this in the platform's app. */
export function callbackUrl(origin: string, id: AdChannelId) {
  return `${origin}/api/oauth/${id}/callback`;
}

/** The platform's sign-in page for this channel. */
export function authorizeUrl(id: AdChannelId, origin: string, state: string): string {
  const a = app(id);
  if (app(id).keys.some((k) => !env(k))) throw new Error("app-not-set");
  const redirect = callbackUrl(origin, id);
  if (id === "google") {
    const q = new URLSearchParams({ client_id: a.id, redirect_uri: redirect, response_type: "code", scope: "https://www.googleapis.com/auth/adwords", access_type: "offline", prompt: "consent", include_granted_scopes: "true", state });
    return `${GOOGLE_AUTH}?${q}`;
  }
  if (id === "tiktok") {
    return `https://business-api.tiktok.com/portal/auth?app_id=${encodeURIComponent(a.id)}&state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirect)}`;
  }
  const q = new URLSearchParams({ response_type: "code", client_id: a.id, redirect_uri: redirect, scope: "snapchat-marketing-api", state });
  return `${SNAP_AUTH}/authorize?${q}`;
}

async function readTokens() {
  return readAppConfigRow<TokenDoc>(AD_TOKENS_KEY);
}

async function changeTokens(by: string, edit: (doc: TokenDoc) => void) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await readTokens();
    const doc: TokenDoc = { ...(row?.value || {}) };
    edit(doc);
    // Every save moves the other channels' tokens to the new key too.
    for (const c of AD_CHANNELS) {
      const t = doc[c.id];
      if (t) doc[c.id] = { ...t, sealed: resealed(t.sealed) };
    }
    if (await writeAppConfigIf(AD_TOKENS_KEY, doc, by, row?.updated_at ?? null)) return;
  }
  throw new Error("busy");
}

async function tiktokJson(path: string, init: RequestInit & { token?: string }) {
  const res = await fetch(TIKTOK_API + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.token ? { "Access-Token": init.token } : {}) },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => null)) as { code?: number; message?: string; data?: Record<string, unknown> } | null;
  if (!res.ok || !body || body.code !== 0) throw new Error(`TikTok: ${body?.message || `HTTP ${res.status}`}`);
  return body.data || {};
}

async function snapToken(form: Record<string, string>, url = `${SNAP_AUTH}/access_token`, who = "Snapchat") {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => null)) as { access_token?: string; refresh_token?: string; error?: string; error_description?: string } | null;
  if (!res.ok || !body?.access_token) throw new Error(`${who}: ${body?.error_description || body?.error || `HTTP ${res.status}`}`);
  return body;
}

/** Swaps the one-time code from the platform for a token and stores it sealed. Throws a plain message. */
export async function finishConnect(id: AdChannelId, code: string, origin: string, by: string): Promise<void> {
  const a = app(id);
  if (a.keys.some((k) => !env(k))) throw new Error("app-not-set");
  let secret = "";
  if (id === "tiktok") {
    const data = await tiktokJson("/oauth2/access_token/", { method: "POST", body: JSON.stringify({ app_id: a.id, secret: a.secret, auth_code: code }) });
    secret = String(data.access_token || "");
    const ids = (Array.isArray(data.advertiser_ids) ? data.advertiser_ids : []).map(String);
    if (ids.length && !ids.includes(channel("tiktok").accountId)) throw new Error(`that login cannot see the Mendeez TikTok account (${channel("tiktok").accountId})`);
  } else if (id === "snapchat") {
    const t = await snapToken({ grant_type: "authorization_code", client_id: a.id, client_secret: a.secret, code, redirect_uri: callbackUrl(origin, id) });
    secret = String(t.refresh_token || "");
  } else {
    const t = await snapToken({ grant_type: "authorization_code", client_id: a.id, client_secret: a.secret, code, redirect_uri: callbackUrl(origin, id) }, GOOGLE_TOKEN, "Google");
    secret = String(t.refresh_token || "");
    if (!secret) throw new Error("Google gave no refresh token: remove the dashboard's access at myaccount.google.com/permissions and connect again");
  }
  if (!secret) throw new Error("the platform did not give a token");
  await changeTokens(by, (doc) => {
    doc[id] = { sealed: seal(secret), by, at: new Date().toISOString(), account: channel(id).accountId };
  });
  forgetLiveAdFigures();
}

export async function disconnect(id: AdChannelId, by: string): Promise<void> {
  await changeTokens(by, (doc) => {
    delete doc[id];
  });
  forgetLiveAdFigures();
}

/** Each channel's connection state, for the buttons. Never throws. */
export async function adConnections(): Promise<AdConnection[]> {
  const doc = (await readTokens().catch(() => null))?.value || {};
  return AD_CHANNELS.map((c) => {
    const a = app(c.id);
    const t = doc[c.id];
    const missing = a.keys.filter((k) => !env(k));
    return { id: c.id, label: c.label, appReady: !missing.length, missing, connected: !!t, by: t?.by || "", at: t?.at || "", broken: !!t && openSealed(t.sealed) == null };
  });
}

// ---- live figures ----------------------------------------------------------------------------------------------------

const pktDay = (shift = 0) => new Date(Date.now() + 5 * 3_600_000 + shift * 86_400_000).toISOString().slice(0, 10);

async function tiktokPeriod(token: string, from: string, to: string): Promise<AdChannelPeriod> {
  const q = new URLSearchParams({
    advertiser_id: channel("tiktok").accountId,
    report_type: "BASIC",
    data_level: "AUCTION_ADVERTISER",
    dimensions: JSON.stringify(["advertiser_id"]),
    metrics: JSON.stringify(["spend", "complete_payment", "complete_payment_roas"]),
    start_date: from,
    end_date: to,
  });
  const data = await tiktokJson(`/report/integrated/get/?${q}`, { method: "GET", token });
  const m = ((Array.isArray(data.list) ? data.list[0] : null) as { metrics?: Record<string, string> } | null)?.metrics || {};
  const spend = Number(m.spend) || 0;
  return { spend, purchases: Number(m.complete_payment) || 0, revenue: spend * (Number(m.complete_payment_roas) || 0) };
}

/** The TikTok ad account's own currency; blank when TikTok does not say. */
async function tiktokCurrency(token: string): Promise<string> {
  const q = new URLSearchParams({ advertiser_ids: JSON.stringify([channel("tiktok").accountId]), fields: JSON.stringify(["advertiser_id", "currency"]) });
  const data = await tiktokJson(`/advertiser/info/?${q}`, { method: "GET", token });
  return String((Array.isArray(data.list) ? (data.list[0] as { currency?: string } | undefined) : undefined)?.currency || "");
}

/** One row per day. TikTok gives at most 30 days of daily rows per request. A day it leaves out had no spend. */
async function tiktokDaily(token: string, range: DayRange): Promise<Record<string, AdDay>> {
  const out = zeroDays(range);
  for (const part of chunks(range, 30)) {
    const q = new URLSearchParams({
      advertiser_id: channel("tiktok").accountId,
      report_type: "BASIC",
      data_level: "AUCTION_ADVERTISER",
      dimensions: JSON.stringify(["advertiser_id", "stat_time_day"]),
      metrics: JSON.stringify(["spend", "complete_payment", "complete_payment_roas"]),
      start_date: part.from,
      end_date: part.to,
      page_size: "100",
    });
    const data = await tiktokJson(`/report/integrated/get/?${q}`, { method: "GET", token });
    for (const r of (Array.isArray(data.list) ? data.list : []) as { dimensions?: { stat_time_day?: string }; metrics?: Record<string, string> }[]) {
      const day = String(r.dimensions?.stat_time_day || "").slice(0, 10);
      if (!(day in out)) continue;
      const spend = Number(r.metrics?.spend) || 0;
      out[day] = { spend, orders: Number(r.metrics?.complete_payment) || 0, revenue: spend * (Number(r.metrics?.complete_payment_roas) || 0) };
    }
  }
  return out;
}

/** The range cut into parts of at most `size` days. */
function chunks(range: DayRange, size: number): DayRange[] {
  const out: DayRange[] = [];
  for (let from = range.from; from <= range.to; from = addDays(from, size)) {
    const end = addDays(from, size - 1);
    out.push({ from, to: end > range.to ? range.to : end });
  }
  return out;
}

/** Every day of the range at zero: the start of a read that lists only the days with spend. */
const zeroDays = (range: DayRange): Record<string, AdDay> => Object.fromEntries(daysOf(range).map((d) => [d, { spend: 0, orders: 0, revenue: 0 }]));

/** Minutes the zone is ahead of UTC at that moment. */
function zoneOffset(zone: string, at: Date): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(at).map((x) => [x.type, x.value]));
  return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - at.getTime()) / 60_000);
}

/** A wall-clock time in the zone, written with the zone's offset (Snapchat wants hour-aligned times in the account's zone). */
function zoned(zone: string, day: string, hour = 0): string {
  const guess = new Date(`${day}T${String(hour).padStart(2, "0")}:00:00Z`);
  const off = zoneOffset(zone, guess);
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  return `${day}T${String(hour).padStart(2, "0")}:00:00${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

async function snapGet(path: string, token: string) {
  const res = await fetch(SNAP_API + path, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !body || body.request_status === "ERROR") throw new Error(`Snapchat: ${String(body?.debug_message || body?.display_message || `HTTP ${res.status}`)}`);
  return body;
}

type SnapStats = Record<string, number>;
const snapRow = (s: SnapStats) => ({ spend: (Number(s.spend) || 0) / 1e6, purchases: Number(s.conversion_purchases) || 0, revenue: (Number(s.conversion_purchases_value) || 0) / 1e6 });

/** Signs in with the stored key and reads the account's own time zone and currency (blank when Snapchat does not say). */
async function snapSession(refresh: string, by: string) {
  const a = app("snapchat");
  const t = await snapToken({ grant_type: "refresh_token", refresh_token: refresh, client_id: a.id, client_secret: a.secret });
  if (t.refresh_token && t.refresh_token !== refresh) {
    await changeTokens(by, (doc) => {
      if (doc.snapchat) doc.snapchat = { ...doc.snapchat, sealed: seal(t.refresh_token!) };
    }).catch(() => undefined);
  }
  const token = t.access_token!;
  const acct = channel("snapchat").accountId;
  const info = await snapGet(`/adaccounts/${acct}`, token);
  const row = ((info.adaccounts as { adaccount?: { timezone?: string; currency?: string } }[] | undefined)?.[0]?.adaccount) || {};
  const zone = row.timezone || "Asia/Karachi";
  const currency = String(row.currency || "");
  // the account's own today and the hour now, so the end is never in the future
  const now = new Date();
  const local = new Date(now.getTime() + zoneOffset(zone, now) * 60_000);
  const today = local.toISOString().slice(0, 10);
  const hour = local.getUTCHours();
  const back = (n: number) => new Date(Date.parse(today + "T00:00:00Z") - n * 86_400_000).toISOString().slice(0, 10);
  const total = async (start: string, end: string): Promise<AdChannelPeriod> => {
    const q = new URLSearchParams({ granularity: "TOTAL", fields: "spend,conversion_purchases,conversion_purchases_value", start_time: start, end_time: end });
    const body = await snapGet(`/adaccounts/${acct}/stats?${q}`, token);
    const stats = ((body.total_stats as { total_stat?: { stats?: Record<string, number> } }[] | undefined)?.[0]?.total_stat?.stats) || {};
    return snapRow(stats);
  };
  return { token, acct, zone, currency, today, hour, back, total };
}

async function snapFigures(refresh: string, by: string): Promise<{ currency: string; month: AdChannelPeriod; week: AdChannelPeriod }> {
  const { zone, currency, today, hour, back, total: period } = await snapSession(refresh, by);
  const monthStart = today.slice(0, 8) + "01";
  const [month, week] = await Promise.all([
    hour > 0 || today !== monthStart ? period(zoned(zone, monthStart), zoned(zone, today, hour)) : Promise.resolve({ spend: 0, purchases: 0, revenue: 0 }),
    period(zoned(zone, back(7)), zoned(zone, today)),
  ]);
  return { currency, month, week };
}

/** One row per day. Snapchat gives at most a month of daily rows per request; today is a total up to this hour. */
async function snapDaily(refresh: string, by: string, range: DayRange): Promise<{ currency: string; days: Record<string, AdDay> }> {
  const s = await snapSession(refresh, by);
  const days = zeroDays({ from: range.from, to: range.to > s.today ? s.today : range.to });
  const lastFull = range.to < s.today ? range.to : s.back(1);
  if (range.from <= lastFull) {
    for (const part of chunks({ from: range.from, to: lastFull }, 30)) {
      const q = new URLSearchParams({ granularity: "DAY", fields: "spend,conversion_purchases,conversion_purchases_value", start_time: zoned(s.zone, part.from), end_time: zoned(s.zone, addDays(part.to, 1)) });
      const body = await snapGet(`/adaccounts/${s.acct}/stats?${q}`, s.token);
      const list = (body.timeseries_stats as { timeseries_stat?: { timeseries?: { start_time?: string; stats?: SnapStats }[] } }[] | undefined)?.[0]?.timeseries_stat?.timeseries;
      if (!Array.isArray(list)) throw new Error("Snapchat: the daily figures came back in a form this app does not know");
      for (const r of list) {
        const day = String(r.start_time || "").slice(0, 10);
        if (!(day in days)) continue;
        const t = snapRow(r.stats || {});
        days[day] = { spend: t.spend, orders: t.purchases, revenue: t.revenue };
      }
    }
  }
  if (range.to >= s.today && range.from <= s.today && s.hour > 0) {
    const t = await s.total(zoned(s.zone, s.today), zoned(s.zone, s.today, s.hour));
    days[s.today] = { spend: t.spend, orders: t.purchases, revenue: t.revenue };
  }
  return { currency: s.currency, days };
}

let googleVersion = "";

/** Signs in with the stored key; `search` runs one Google Ads query on the newest API version that answers. */
async function googleSession(refresh: string) {
  const a = app("google");
  const t = await snapToken({ grant_type: "refresh_token", refresh_token: refresh, client_id: a.id, client_secret: a.secret }, GOOGLE_TOKEN, "Google");
  const customer = channel("google").accountId;
  const manager = env("GOOGLE_ADS_LOGIN_CUSTOMER_ID").replace(/\D/g, "");
  const headers: Record<string, string> = { Authorization: `Bearer ${t.access_token}`, "developer-token": env("GOOGLE_ADS_DEVELOPER_TOKEN"), "Content-Type": "application/json" };
  if (manager) headers["login-customer-id"] = manager;
  const search = async (query: string) => {
    const preferred = env("GOOGLE_ADS_API_VERSION");
    const versions = [...new Set([googleVersion, preferred, ...GOOGLE_ADS_VERSIONS].filter(Boolean))];
    let last = "";
    for (const v of versions) {
      const res = await fetch(`https://googleads.googleapis.com/${v}/customers/${customer}/googleAds:search`, { method: "POST", headers, body: JSON.stringify({ query }), cache: "no-store", signal: AbortSignal.timeout(20_000) });
      if (res.status === 404) {
        last = `API version ${v} not found`;
        continue;
      }
      const body = (await res.json().catch(() => null)) as { results?: Record<string, Record<string, string | number>>[]; error?: { message?: string; details?: { errors?: { message?: string }[] }[] } } | null;
      if (!res.ok) throw new Error(`Google: ${body?.error?.details?.[0]?.errors?.[0]?.message || body?.error?.message || `HTTP ${res.status}`}`);
      googleVersion = v;
      return body?.results || [];
    }
    throw new Error(`Google: ${last || "no API version answered"}`);
  };
  const cur = await search("SELECT customer.currency_code FROM customer LIMIT 1");
  return { search, currency: String(cur[0]?.customer?.currencyCode || "") };
}

/** One row per day. Google leaves out days with nothing to report. */
async function googleDaily(refresh: string, range: DayRange): Promise<{ currency: string; days: Record<string, AdDay> }> {
  const { search, currency } = await googleSession(refresh);
  const days = zeroDays(range);
  for (const r of await search(`SELECT segments.date, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM customer WHERE segments.date BETWEEN '${range.from}' AND '${range.to}'`)) {
    const day = String(r.segments?.date || "");
    if (day in days) days[day] = { spend: (Number(r.metrics?.costMicros) || 0) / 1e6, orders: Number(r.metrics?.conversions) || 0, revenue: Number(r.metrics?.conversionsValue) || 0 };
  }
  return { currency, days };
}

async function googleFigures(refresh: string): Promise<{ currency: string; month: AdChannelPeriod; week: AdChannelPeriod }> {
  const { search, currency } = await googleSession(refresh);
  const period = async (from: string, to: string): Promise<AdChannelPeriod> => {
    const rows = await search(`SELECT customer.currency_code, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM customer WHERE segments.date BETWEEN '${from}' AND '${to}'`);
    let spend = 0;
    let purchases = 0;
    let revenue = 0;
    for (const r of rows) {
      spend += (Number(r.metrics?.costMicros) || 0) / 1e6;
      purchases += Number(r.metrics?.conversions) || 0;
      revenue += Number(r.metrics?.conversionsValue) || 0;
    }
    return { spend, purchases, revenue };
  };
  const [month, week] = await Promise.all([period(pktDay().slice(0, 8) + "01", pktDay()), period(pktDay(-7), pktDay(-1))]);
  return { currency, month, week };
}

/** source: "direct" = the platform's own API (connected here); "supermetrics" = through the Supermetrics API key. */
export type LiveAdFigures = { currency: string; month: AdChannelPeriod; week: AdChannelPeriod; at: string; source: "direct" | "supermetrics" };

const liveCache = new Map<AdChannelId, { t: number; v: LiveAdFigures }>();
const LIVE_MS = 5 * 60_000;

/** Forget the held figures (after a connection or a Supermetrics setting changes). */
export function forgetLiveAdFigures() {
  liveCache.clear();
}

// Figures stay in the account's own currency here; the page converts them (lib/live/ad-money.ts).

/** The stored key of a connected channel, opened. Null when the channel is not connected; throws when it cannot be used. */
async function connectedKey(id: AdChannelId): Promise<{ secret: string; by: string } | null> {
  const t = (await readTokens())?.value?.[id];
  if (!t) return null;
  const secret = openSealed(t.sealed);
  if (!secret) throw new Error("the stored key can no longer be read: press Connect again");
  // TikTok and Google tokens are never saved again on their own, so using one moves it to the new key. If the save
  // fails the old token still works, and the next use tries again.
  if (onOldKey(t.sealed)) await changeTokens(t.by, () => {}).catch(() => undefined);
  const gone = app(id).keys.filter((k) => !env(k));
  if (gone.length) throw new Error(`${gone.join(" and ")} missing in Vercel`);
  return { secret, by: t.by };
}

export type LiveAdDaily = { currency: string; days: Record<string, AdDay>; source: "direct" | "supermetrics" };

/**
 * One row per day for the range, in the account's own currency: from the channel's direct connection, otherwise through
 * Supermetrics when its key is saved. Null when neither is set up. Throws a plain message on failure.
 */
export async function liveAdDaily(id: AdChannelId, range: DayRange): Promise<LiveAdDaily | null> {
  const key = await connectedKey(id);
  if (!key) {
    const sm = await supermetricsDaily(id, range);
    return sm ? { ...sm, source: "supermetrics" } : null;
  }
  if (id === "tiktok") {
    const [currency, days] = await Promise.all([tiktokCurrency(key.secret), tiktokDaily(key.secret, range)]);
    return { currency, days, source: "direct" };
  }
  return { ...(id === "snapchat" ? await snapDaily(key.secret, key.by, range) : await googleDaily(key.secret, range)), source: "direct" };
}

/**
 * Live figures for a channel, kept 5 minutes: from its direct connection when there is one, otherwise through
 * Supermetrics when its API key is saved; null when neither. Throws a plain message on failure.
 */
export async function liveAdFigures(id: AdChannelId): Promise<LiveAdFigures | null> {
  const held = liveCache.get(id);
  if (held && Date.now() - held.t < LIVE_MS) return held.v;
  const key = await connectedKey(id);
  if (!key) {
    const sm = await supermetricsFigures(id, pktDay(), pktDay(-7), pktDay(-1));
    if (!sm) return null;
    const v: LiveAdFigures = { ...sm, at: new Date().toISOString(), source: "supermetrics" };
    liveCache.set(id, { t: Date.now(), v });
    return v;
  }
  const { secret, by } = key;
  let v: LiveAdFigures;
  if (id === "tiktok") {
    const [currency, month, week] = await Promise.all([tiktokCurrency(secret), tiktokPeriod(secret, pktDay().slice(0, 8) + "01", pktDay()), tiktokPeriod(secret, pktDay(-7), pktDay(-1))]);
    v = { currency, month, week, at: new Date().toISOString(), source: "direct" };
  } else if (id === "snapchat") {
    v = { ...(await snapFigures(secret, by)), at: new Date().toISOString(), source: "direct" };
  } else {
    v = { ...(await googleFigures(secret)), at: new Date().toISOString(), source: "direct" };
  }
  liveCache.set(id, { t: Date.now(), v });
  return v;
}
