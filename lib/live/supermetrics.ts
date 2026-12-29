// Supermetrics as a live source for the ad channels that have no direct connection (lib/live/ad-connect.ts). It uses the
// Supermetrics API (api.supermetrics.com) with the API key from the company's Supermetrics account (Team settings →
// API keys; needs a plan with API access). The key is pasted on Marketing > Ad accounts, sealed, and never shown again.
//
// Each channel is one Supermetrics query: a data source ID (ds_id), the ad account, and the three field IDs for spend,
// purchases and purchase value, with no dimensions, so Supermetrics answers with one row of totals. The IDs differ per
// data source; the defaults below can be changed on the page (copy them from Supermetrics' Query Manager).
// One document in app_config (SUPERMETRICS_KEY). Server-only.
import { AD_CHANNELS, SUPERMETRICS_KEY } from "@/lib/constants";
import type { AdChannelId, AdChannelPeriod } from "@/lib/types";
import { daysOf, type AdDay, type DayRange } from "@/lib/marketing/channel-math";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { onOldKey, openSealed, resealed, seal } from "@/lib/services/secret-box";

/** `currency` is typed in by a person: this query does not return it. Blank = not stated, and the figures are refused. */
export type SupermetricsSource = { on: boolean; ds_id: string; ds_user: string; spend: string; purchases: string; revenue: string; currency: string };
type Doc = { key?: { sealed: string; by: string; at: string }; sources?: Partial<Record<AdChannelId, SupermetricsSource>> };

export const SUPERMETRICS_DEFAULTS: Record<AdChannelId, SupermetricsSource> = {
  tiktok: { on: true, ds_id: "TIK", ds_user: "", spend: "cost", purchases: "complete_payment", revenue: "complete_payment_value", currency: "" },
  snapchat: { on: true, ds_id: "SCM", ds_user: "", spend: "spend", purchases: "conversion_purchases", revenue: "conversion_purchases_value", currency: "" },
  google: { on: true, ds_id: "AW", ds_user: "", spend: "Cost", purchases: "Conversions", revenue: "ConversionValue", currency: "" },
};

const API = "https://api.supermetrics.com/enterprise/v2/query/data/json";

async function readDoc() {
  return readAppConfigRow<Doc>(SUPERMETRICS_KEY);
}

async function change(by: string, edit: (doc: Doc) => void) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await readDoc();
    const doc: Doc = { ...(row?.value || {}) };
    edit(doc);
    if (doc.key) doc.key = { ...doc.key, sealed: resealed(doc.key.sealed) };
    if (await writeAppConfigIf(SUPERMETRICS_KEY, doc, by, row?.updated_at ?? null)) return;
  }
  throw new Error("busy");
}

export type SupermetricsState = { connected: boolean; broken: boolean; by: string; at: string; sources: Record<AdChannelId, SupermetricsSource> };

/** The key's state and each channel's query settings (defaults filled in). Never throws. */
export async function supermetricsState(): Promise<SupermetricsState> {
  const doc = (await readDoc().catch(() => null))?.value || {};
  const sources = Object.fromEntries(AD_CHANNELS.map((c) => [c.id, { ...SUPERMETRICS_DEFAULTS[c.id], ...(doc.sources?.[c.id] || {}) }])) as Record<AdChannelId, SupermetricsSource>;
  return { connected: !!doc.key, broken: !!doc.key && openSealed(doc.key.sealed) == null, by: doc.key?.by || "", at: doc.key?.at || "", sources };
}

export async function saveSupermetricsKey(apiKey: string, by: string) {
  await change(by, (doc) => {
    doc.key = { sealed: seal(apiKey), by, at: new Date().toISOString() };
  });
}

export async function removeSupermetricsKey(by: string) {
  await change(by, (doc) => {
    delete doc.key;
  });
}

export async function saveSupermetricsSource(id: AdChannelId, source: SupermetricsSource, by: string) {
  await change(by, (doc) => {
    doc.sources = { ...(doc.sources || {}), [id]: source };
  });
}

async function rowsOf(apiKey: string, src: SupermetricsSource, account: string, from: string, to: string, byDay: boolean): Promise<unknown[][]> {
  const body: Record<string, unknown> = {
    api_key: apiKey,
    ds_id: src.ds_id,
    ds_accounts: account,
    start_date: from,
    end_date: to,
    fields: [...(byDay ? ["Date"] : []), src.spend, src.purchases, src.revenue].join(","),
    max_rows: byDay ? 1000 : 10,
  };
  if (src.ds_user) body.ds_user = src.ds_user;
  const res = await fetch(`${API}?json=${encodeURIComponent(JSON.stringify(body))}`, { cache: "no-store", signal: AbortSignal.timeout(60_000) });
  const out = (await res.json().catch(() => null)) as { data?: unknown[][]; error?: { message?: string; description?: string } } | null;
  if (!res.ok || !out || out.error) throw new Error(`Supermetrics: ${out?.error?.description || out?.error?.message || `HTTP ${res.status}`}`);
  // the first row is the field names; the rest are values (one row of totals when there are no dimensions)
  return (Array.isArray(out.data) ? out.data : []).slice(1);
}

async function query(apiKey: string, src: SupermetricsSource, account: string, from: string, to: string): Promise<AdChannelPeriod> {
  const rows = await rowsOf(apiKey, src, account, from, to, false);
  const sum = (i: number) => rows.reduce((a, r) => a + (Number(r?.[i]) || 0), 0);
  return { spend: sum(0), purchases: sum(1), revenue: sum(2) };
}

/**
 * Month to today and the 7 days before today through Supermetrics, or null when no key is saved or the channel is
 * switched off. Throws a plain message when Supermetrics refuses.
 */
export async function supermetricsFigures(id: AdChannelId, today: string, weekFrom: string, weekTo: string): Promise<{ currency: string; month: AdChannelPeriod; week: AdChannelPeriod } | null> {
  const s = await openSource(id);
  if (!s) return null;
  const [month, week] = await Promise.all([query(s.apiKey, s.src, s.account, today.slice(0, 8) + "01", today), query(s.apiKey, s.src, s.account, weekFrom, weekTo)]);
  return { currency: s.src.currency, month, week };
}

/** One row per day through Supermetrics, or null when it is not set up for this channel. An empty answer leaves every day unknown. */
export async function supermetricsDaily(id: AdChannelId, range: DayRange): Promise<{ currency: string; days: Record<string, AdDay> } | null> {
  const s = await openSource(id);
  if (!s) return null;
  const rows = await rowsOf(s.apiKey, s.src, s.account, range.from, range.to, true);
  const days: Record<string, AdDay> = rows.length ? Object.fromEntries(daysOf(range).map((d) => [d, { spend: 0, orders: 0, revenue: 0 }])) : {};
  for (const r of rows) {
    const day = String(r?.[0] ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("Supermetrics: the daily rows did not start with a date");
    if (!(day in days)) continue;
    days[day] = { spend: days[day].spend + (Number(r[1]) || 0), orders: days[day].orders + (Number(r[2]) || 0), revenue: days[day].revenue + (Number(r[3]) || 0) };
  }
  return { currency: s.src.currency, days };
}

/** The key and query settings for a channel; null when no key is saved, or the channel is switched off. */
async function openSource(id: AdChannelId): Promise<{ apiKey: string; src: SupermetricsSource; account: string } | null> {
  const doc = (await readDoc())?.value || {};
  if (!doc.key) return null;
  const src = { ...SUPERMETRICS_DEFAULTS[id], ...(doc.sources?.[id] || {}) };
  if (!src.on) return null;
  const apiKey = openSealed(doc.key.sealed);
  if (!apiKey) throw new Error("the stored Supermetrics key can no longer be read: save it again");
  // Using the key moves it to TOKEN_SEAL_KEY; if the save fails the next use tries again.
  if (onOldKey(doc.key.sealed)) await change(doc.key.by, () => {}).catch(() => undefined);
  if (!src.currency) throw new Error("say which currency this ad account bills in (Marketing > Ad accounts > Query per channel): Supermetrics does not, so its figures are not added until then");
  return { apiKey, src, account: AD_CHANNELS.find((c) => c.id === id)!.accountId };
}
