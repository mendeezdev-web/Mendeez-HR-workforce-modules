// Campaigns for the e-com report. Port of the legacy Campaigns view (finance-dashboard/ecom-report/index.html).
// Every feed is read live. Meta cards come from the Meta Marketing API (lib/live/meta-*.ts) and need META_ACCESS_TOKEN.
// Any card whose source is not live returns null and records the plain reason with markFallback; the view shows it.
// Nothing here reads a bundled or saved file.
import { CHANNEL_REASONS, FALLBACK_KEYS } from "@/lib/constants";
import type { MergnFile, OtherChannelFile, PoasTrend, ThinkActions } from "@/lib/types";
import { markFallback } from "@/lib/live/fallback-state";
import { getStockAdsGuard } from "./stock-ads-guard";
import { loadPoasTrend } from "./ecom-cockpit";
import { buildAdsDaily } from "./meta-ads-daily";
import { loadMetaCore } from "./meta-campaigns";
import { loadMetaCreatives, loadMetaPerfReport } from "./meta-ads";

function notConnected<T>(key: string, reason: string): T | null {
  markFallback(key, reason);
  return null;
}

/** Every feed the campaigns view reads. A null feed comes with its reason in fallbackFor(FALLBACK_KEYS[name]). */
export async function loadCampaigns() {
  const core = await loadMetaCore();
  const [creatives, perf, stock] = await Promise.all([loadMetaCreatives(), loadMetaPerfReport(), getStockAdsGuard()]);
  const trend: PoasTrend | null = loadPoasTrend();
  return {
    meta: core?.file ?? null,
    adsDaily: core ? buildAdsDaily(core) : null,
    creatives,
    perf,
    google: notConnected<OtherChannelFile>(FALLBACK_KEYS.google, CHANNEL_REASONS.google),
    snapchat: notConnected<OtherChannelFile>(FALLBACK_KEYS.snapchat, CHANNEL_REASONS.snapchat),
    tiktok: notConnected<OtherChannelFile>(FALLBACK_KEYS.tiktok, CHANNEL_REASONS.tiktok),
    mergn: notConnected<MergnFile>(FALLBACK_KEYS.mergn, CHANNEL_REASONS.mergn),
    think: notConnected<ThinkActions>(
      FALLBACK_KEYS.think,
      "The think log needs a saved history of the daily calls and what the agency did after each one. This app does not keep that history yet.",
    ),
    stock,
    trend,
  };
}
