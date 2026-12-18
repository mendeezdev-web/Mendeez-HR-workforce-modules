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
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { openSealed, seal } from "@/lib/services/secret-box";

export type SupermetricsSource = { on: boolean; ds_id: string; ds_user: string; spend: string; purchases: string; revenue: string };
type Doc = { key?: { sealed: string; by: string; at: string }; sources?: Partial<Record<AdChannelId, SupermetricsSource>> };

export const SUPERMETRICS_DEFAULTS: Record<AdChannelId, SupermetricsSource> = {
  tiktok: { on: true, ds_id: "TIK", ds_user: "", spend: "cost", purchases: "complete_payment", revenue: "complete_payment_value" },
  snapchat: { on: true, ds_id: "SCM", ds_user: "", spend: "spend", purchases: "conversion_purchases", revenue: "conversion_purchases_value" },
  google: { on: true, ds_id: "AW", ds_user: "", spend: "Cost", purchases: "Conversions", revenue: "ConversionValue" },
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

async function query(apiKey: string, src: SupermetricsSource, account: string, from: string, to: string): Promise<AdChannelPeriod> {
  const body: Record<string, unknown> = {
    api_key: apiKey,
    ds_id: src.ds_id,
    ds_accounts: account,
    start_date: from,
    end_date: to,
    fields: [src.spend, src.purchases, src.revenue].join(","),
    max_rows: 10,
  };
  if (src.ds_user) body.ds_user = src.ds_user;
  const res = await fetch(`${API}?json=${encodeURIComponent(JSON.stringify(body))}`, { cache: "no-store", signal: AbortSignal.timeout(60_000) });
  const out = (await res.json().catch(() => null)) as { data?: unknown[][]; error?: { message?: string; description?: string } } | null;
  if (!res.ok || !out || out.error) throw new Error(`Supermetrics: ${out?.error?.description || out?.error?.message || `HTTP ${res.status}`}`);
  const rows = Array.isArray(out.data) ? out.data : [];
  // the first row is the field names; the rest are values (one row of totals when there are no dimensions)
  const sum = (i: number) => rows.slice(1).reduce((a, r) => a + (Number(r?.[i]) || 0), 0);
  return { spend: sum(0), purchases: sum(1), revenue: sum(2) };
}

/**
 * Month to today and the 7 days before today through Supermetrics, or null when no key is saved or the channel is
 * switched off. Throws a plain message when Supermetrics refuses.
 */
export async function supermetricsFigures(id: AdChannelId, today: string, weekFrom: string, weekTo: string): Promise<{ month: AdChannelPeriod; week: AdChannelPeriod } | null> {
  const doc = (await readDoc())?.value || {};
  if (!doc.key) return null;
  const src = { ...SUPERMETRICS_DEFAULTS[id], ...(doc.sources?.[id] || {}) };
  if (!src.on) return null;
  const apiKey = openSealed(doc.key.sealed);
  if (!apiKey) throw new Error("the stored Supermetrics key can no longer be read: save it again");
  const account = AD_CHANNELS.find((c) => c.id === id)!.accountId;
  const [month, week] = await Promise.all([query(apiKey, src, account, today.slice(0, 8) + "01", today), query(apiKey, src, account, weekFrom, weekTo)]);
  return { month, week };
}
