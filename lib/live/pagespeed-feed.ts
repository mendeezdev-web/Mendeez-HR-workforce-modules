import { CACHE_TTL_S, PAGESPEED_FEED_CALL_TIMEOUT_MS, PAGESPEED_FEED_RETRY_MS, SPEED_URL, STRATEGIES, failures } from "@/lib/constants";
import type { Psi, SiteSpeed, SpeedRow, Strategy } from "@/lib/types";
import { cached } from "@/lib/services/cache";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";
import { userMessage } from "@/lib/services/errors";

// Site speed: Google PageSpeed Insights v5, live. One Lighthouse lab run plus CrUX field data per strategy (mobile, desktop).
// PAGESPEED_API_KEY is optional: used when set. Without it the shared public quota applies and can run out.
// Cached per URL and strategy for 6 hours. A failed call is not cached; it is retried after 10 minutes.
// One strategy failing shows its error in its own panel. Both failing returns null with the reason.

const pktOf = (ms: number) => new Date(ms + 5 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");

// Turns one PageSpeed response into the rows the report shows (labels are the row names).
function rowOf(j: Psi): SpeedRow {
  const row: SpeedRow = {};
  const score = j.lighthouseResult?.categories?.performance?.score;
  if (typeof score === "number") row["Performance score (0-100)"] = Math.round(score * 100);
  const audits = j.lighthouseResult?.audits ?? {};
  const lab: [string, string, number][] = [
    ["Largest Contentful Paint, lab (ms)", "largest-contentful-paint", 0],
    ["First Contentful Paint, lab (ms)", "first-contentful-paint", 0],
    ["Total Blocking Time, lab (ms)", "total-blocking-time", 0],
    ["Speed Index, lab (ms)", "speed-index", 0],
    ["Cumulative Layout Shift, lab", "cumulative-layout-shift", 3],
  ];
  for (const [label, id, digits] of lab) {
    const v = audits[id]?.numericValue;
    if (typeof v === "number") row[label] = Number(v.toFixed(digits));
  }
  const le = j.loadingExperience;
  row["Field data, real users"] = le?.overall_category ?? "No field data for this URL";
  const metrics = le?.metrics ?? {};
  const lcp = metrics.LARGEST_CONTENTFUL_PAINT_MS?.percentile;
  if (typeof lcp === "number") row["Field LCP, p75 (ms)"] = Math.round(lcp);
  const inp = metrics.INTERACTION_TO_NEXT_PAINT?.percentile;
  if (typeof inp === "number") row["Field INP, p75 (ms)"] = Math.round(inp);
  const cls = metrics.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile;
  if (typeof cls === "number") row["Field CLS, p75"] = Number((cls / 100).toFixed(2));
  const fetched = j.lighthouseResult?.fetchTime ? Date.parse(j.lighthouseResult.fetchTime) : NaN;
  if (!Number.isNaN(fetched)) row["Tested at (PKT)"] = pktOf(fetched);
  return row;
}

async function callPageSpeed(strategy: Strategy): Promise<SpeedRow> {
  const params = new URLSearchParams({ url: SPEED_URL, strategy, category: "performance" });
  const key = process.env.PAGESPEED_API_KEY?.trim();
  if (key) params.set("key", key);
  const res = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params.toString()}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(PAGESPEED_FEED_CALL_TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => null)) as Psi | null;
  if (!res.ok || !body || body.error || !body.lighthouseResult) {
    throw new Error(body?.error?.message?.slice(0, 200) || `PageSpeed did not return a result (HTTP ${res.status})`);
  }
  return rowOf(body);
}

async function strategyRow(strategy: Strategy): Promise<SpeedRow> {
  const key = `site-speed:${strategy}:${SPEED_URL}`;
  const last = failures.get(key);
  if (last && Date.now() - last.at < PAGESPEED_FEED_RETRY_MS) return { error: last.reason };
  try {
    const row = await cached<SpeedRow>(key, CACHE_TTL_S, () => callPageSpeed(strategy));
    failures.delete(key);
    return row;
  } catch (e) {
    const reason = userMessage(e, "request failed");
    failures.set(key, { at: Date.now(), reason });
    console.warn(`[site-speed] ${strategy} not pulled:`, reason);
    return { error: reason };
  }
}

// Site speed for the e-com report: live PageSpeed for mobile and desktop. Null when both strategies fail.
export async function getSiteSpeed(): Promise<SiteSpeed | null> {
  const [mobile, desktop] = await Promise.all(STRATEGIES.map((s) => strategyRow(s)));
  if (mobile.error && desktop.error) {
    markFallback("site-speed", `PageSpeed did not answer (mobile: ${mobile.error}; desktop: ${desktop.error}).`);
    return null;
  }
  clearFallback("site-speed");
  return {
    refreshed_at: pktOf(Date.now()),
    url: SPEED_URL,
    source: "Google PageSpeed Insights v5, live (Lighthouse lab run plus CrUX field data for the URL). Mobile is the conversion lever. Cached 6 hours per strategy.",
    mobile,
    desktop,
  };
}
