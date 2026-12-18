// TikTok and Snapchat ad figures. Once a channel is connected on Marketing (lib/live/ad-connect.ts) its figures are read
// live from the platform. Otherwise, or when the live read fails, the last stored snapshot is shown: a daily pull through
// Supermetrics posts those to /api/cron/ad-channels, kept in app_config with the date they were pulled.
import { AD_CHANNEL_OLD_DAYS, AD_CHANNELS, AD_CHANNELS_KEY, USD_TO_PKR } from "@/lib/constants";
import { readAppConfig, readAppConfigRow, writeAppConfig } from "@/lib/live/app-config";
import type { AdChannelId, AdChannelPeriod, AdChannelSnapshot, AdChannelsDoc } from "@/lib/types";
import { liveAdFigures } from "@/lib/live/ad-connect";

export type AdChannelView = {
  id: AdChannelId;
  label: string;
  /** null when nothing has been stored for this channel yet. */
  asOf: string | null;
  old: boolean;
  converted: boolean;
  /** Figures in PKR (USD accounts converted at USD_TO_PKR). */
  month: AdChannelPeriod;
  week: AdChannelPeriod;
  /** read just now (the channel is connected, directly or through Supermetrics) */
  live: boolean;
  /** where the live figures came from */
  source: "direct" | "supermetrics" | "";
  /** the channel is connected but the live read failed; the stored snapshot (if any) is shown instead */
  liveError: string;
};

const ZERO: AdChannelPeriod = { spend: 0, purchases: 0, revenue: 0 };

function pktToday() {
  return new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
}

function toPkr(p: AdChannelPeriod, rate: number): AdChannelPeriod {
  return { spend: p.spend * rate, purchases: p.purchases, revenue: p.revenue * rate };
}

/** Every channel, in display order: live when connected, else the stored snapshot. Never throws. */
export async function adChannelViews(): Promise<AdChannelView[]> {
  const doc = (await readAppConfig<AdChannelsDoc>(AD_CHANNELS_KEY)) || {};
  const today = Date.parse(pktToday());
  return Promise.all(
    AD_CHANNELS.map(async (c): Promise<AdChannelView> => {
      let liveError = "";
      try {
        const live = await liveAdFigures(c.id);
        if (live) {
          const rate = live.currency === "USD" ? USD_TO_PKR : 1;
          return { id: c.id, label: c.label, asOf: pktToday(), old: false, converted: rate !== 1, month: toPkr(live.month, rate), week: toPkr(live.week, rate), live: true, source: live.source, liveError: "" };
        }
      } catch (e) {
        liveError = (e instanceof Error ? e.message : "the live read failed").slice(0, 200);
        console.warn(`[ad-channels] ${c.id} live read failed:`, liveError);
      }
      const s = doc[c.id];
      if (!s) return { id: c.id, label: c.label, asOf: null, old: false, converted: false, month: ZERO, week: ZERO, live: false, source: "", liveError };
      const rate = s.currency === "USD" ? USD_TO_PKR : 1;
      return {
        id: c.id,
        label: c.label,
        asOf: s.asOf,
        old: (today - Date.parse(s.asOf)) / 86_400_000 > AD_CHANNEL_OLD_DAYS,
        converted: rate !== 1,
        month: toPkr(s.month, rate),
        week: toPkr(s.week, rate),
        live: false,
        source: "",
        liveError,
      };
    }),
  );
}

function period(v: unknown, where: string): AdChannelPeriod {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out = { spend: Number(o.spend), purchases: Number(o.purchases), revenue: Number(o.revenue) };
  for (const [k, n] of Object.entries(out)) {
    if (!Number.isFinite(n) || n < 0) throw new Error(`${where}.${k} must be a number, zero or more`);
  }
  return out;
}

/**
 * Checks and stores the channels in `body.channels`; channels not named keep what they had. Throws a plain message
 * on the first thing that is wrong, and then stores nothing.
 */
export async function saveAdChannels(body: unknown, by: string): Promise<AdChannelId[]> {
  const given = ((body && typeof body === "object" ? body : {}) as { channels?: Record<string, unknown> }).channels;
  if (!given || typeof given !== "object") throw new Error("channels is missing");
  const fresh: AdChannelsDoc = {};
  for (const [id, raw] of Object.entries(given)) {
    const known = AD_CHANNELS.find((c) => c.id === id);
    if (!known) throw new Error(`unknown channel "${id}"`);
    const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (String(o.accountId) !== known.accountId) throw new Error(`${id}.accountId is not the Mendeez account`);
    if (o.currency !== "PKR" && o.currency !== "USD") throw new Error(`${id}.currency must be PKR or USD`);
    const asOf = String(o.asOf || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || Number.isNaN(Date.parse(asOf)) || asOf > pktToday()) throw new Error(`${id}.asOf must be a date, today or earlier`);
    const snap: AdChannelSnapshot = { accountId: known.accountId, currency: o.currency, asOf, month: period(o.month, `${id}.month`), week: period(o.week, `${id}.week`) };
    fresh[known.id] = snap;
  }
  const ids = Object.keys(fresh) as AdChannelId[];
  if (!ids.length) throw new Error("channels is empty");
  const before = (await readAppConfigRow<AdChannelsDoc>(AD_CHANNELS_KEY))?.value || {};
  await writeAppConfig(AD_CHANNELS_KEY, { ...before, ...fresh }, by);
  return ids;
}
