// Stock-aware ad-spend guard for the e-com Cockpit. Live port of finance-dashboard/tools/build_stock_ads_guard.mjs.
// Three signals:
//   1) PUBLISH GAP   - in-stock products not live on the site        <- getCatalogTriage() (GTech stock x Shopify, read-only)
//   2) OVERSELL      - products live online with 0 network stock      <- getOmniSync()      (read-only)
//   3) WEAK LANDINGS - paid clicks sent to non-shoppable pages        <- Meta ad-level insights + ad creative links (read-only GET)
//
// No snapshot fallback. Each section is live or null, and the feed says which section is not live and why:
//   - publish gap / oversell: null when their live sources both fail.
//   - weak landings: needs META_ACCESS_TOKEN. Without it the section is null.
// Aggregates only: units, links and spend. No cost or margin.
import { cached, SERVE_STALE, TTL } from "@/lib/services/cache";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";
import { getCatalogTriage } from "@/lib/live/catalog-triage";
import { getOmniSync } from "@/lib/live/site-health-snapshot";
import { metaAccounts, metaRows, metaToken, reasonOf } from "@/lib/live/new-customers";

const KEY = "marketing:stock-ads-guard";
const KEY_STOCK = "marketing:stock-ads-guard:stock";
const KEY_WEAK = "marketing:stock-ads-guard:weak";
const GRAPH = "https://graph.facebook.com/v23.0";
const WINDOW_DAYS = 7;
const PURCH = ["purchase", "omni_purchase", "offsite_conversion.fb_pixel_purchase"];

// ---- output shape (the same shape the legacy builder wrote to data/marketing/stock_ads_guard.json) ----------------------

export type WeakAd = { name: string; campaign: string | null; landing: string; spend_7d: number; status: string | null };

export type LandingRow = {
  landing: string;
  kind: "shoppable" | "weak" | "unverified" | "other";
  ads: number;
  spend_7d: number;
  purchases_7d: number;
  revenue_7d: number;
  roas_7d: number | null;
  cvr_pct: number | null;
};

export type StockAdsGuardFeed = {
  generated: string;
  available: boolean;
  reason: string | null;
  publish_gap: { products: number; with_stock: number; photo_ready: number; est_value_rs: number } | null;
  oversell: { count: number; online_live_pct: number | null } | null;
  weak_landings: {
    spend_7d: number;
    count: number;
    ads: WeakAd[];
    unverified_count: number;
    unverified_spend_7d: number;
    window: string | null;
  } | null;
  landing_table: LandingRow[] | null;
  note: string;
};

// ---- helpers ------------------------------------------------------------------------------------------------------------

const pktNow = () => new Date(Date.now() + 5 * 3600e3);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => ymd(new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5));
const stamp = () => pktNow().toISOString().slice(0, 16).replace("T", " ");
const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const ri = (x: number) => (Number.isFinite(x) ? Math.round(x) : null);
const r2 = (x: number) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);

// Shoppable: a collection, a product, or the sale page. Weak: paid clicks to search or cart (CONFIRMED waste).
// Unverified: link blank or the bare homepage (not captured, or a catalog/DPA default) - NOT counted as waste.
const clean = (u: string | null | undefined) => String(u || "").replace(/[?#].*$/, "").replace(/\/$/, "");
const shoppable = (u: string) => /\/(collections|products)\//i.test(u) || /\/pages\/campaign/i.test(u);
const weakPage = (u: string) => /\/search/i.test(u) || /\/cart/i.test(u);
const unknownPage = (u: string) => !u || /^https?:\/\/(www\.)?mendeez\.com$/i.test(u);
const kindOf = (u: string): LandingRow["kind"] => (shoppable(u) ? "shoppable" : weakPage(u) ? "weak" : unknownPage(u) ? "unverified" : "other");

// Same rule as the legacy refresh: first mendeez.com link anywhere in a creative, query string dropped.
function mendeezLink(obj: unknown): string | null {
  const m = JSON.stringify(obj || {}).match(/https?:\/\/(?:www\.)?mendeez\.com\/[^"\\\s?#]*/);
  return m ? m[0].replace(/^https?:\/\/(?:www\.)?/, "https://") : null;
}

function pickAction(arr: unknown, types: string[]): number {
  if (!Array.isArray(arr)) return 0;
  for (const t of types) {
    const hit = arr.find((x) => String((x as { action_type?: string }).action_type) === t) as { value?: unknown } | undefined;
    if (hit) return num(hit.value);
  }
  return 0;
}

// Batch read by id (Graph ?ids=, up to 50 at a time). Read-only; errors never carry the token.
async function metaByIds(ids: string[], fields: string): Promise<Record<string, Record<string, unknown>>> {
  const token = metaToken();
  if (!token) throw new Error("META_ACCESS_TOKEN is not set");
  const out: Record<string, Record<string, unknown>> = {};
  const list = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < list.length; i += 50) {
    const url = new URL(GRAPH + "/");
    url.searchParams.set("ids", list.slice(i, i + 50).join(","));
    url.searchParams.set("fields", fields);
    url.searchParams.set("access_token", token);
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`Meta batch read answered HTTP ${res.status}`);
    Object.assign(out, (await res.json()) as Record<string, Record<string, unknown>>);
  }
  return out;
}

// ---- stock sections (GTech-derived, cached 5 minutes) -----------------------------------------------------------------

type StockParts = { publish_gap: StockAdsGuardFeed["publish_gap"]; oversell: StockAdsGuardFeed["oversell"] };

async function buildStock(): Promise<StockParts> {
  const [tri, omni] = await Promise.all([getCatalogTriage().catch(() => null), getOmniSync().catch(() => null)]);
  if (!tri && !omni) throw new Error("catalog triage and omni sync both returned nothing");
  return {
    publish_gap: tri
      ? {
          products: num(tri.unpublished_active),
          with_stock: num(tri.with_central_stock),
          photo_ready: num(tri.photo_ready_central),
          est_value_rs: num(tri.est_ecom_value_rs),
        }
      : null,
    oversell: omni
      ? { count: num(omni.health?.oversell), online_live_pct: omni.totals ? num(omni.totals.online_vs_sellable_pct) : null }
      : null,
  };
}

// ---- weak landings (Meta-derived, cached 30 minutes) ------------------------------------------------------------------

type WeakParts = {
  weak_landings: NonNullable<StockAdsGuardFeed["weak_landings"]>;
  landing_table: LandingRow[];
};

async function buildWeak(): Promise<WeakParts> {
  const asOf = ymd(pktNow());
  const to = addDays(asOf, -1); // today is partial
  const from = addDays(to, -(WINDOW_DAYS - 1));
  const accounts = await metaAccounts();
  if (!accounts.length) throw new Error("no Meta ad account (META_AD_ACCOUNT_ID is blank)");

  // 1) spend and funnel per ad over the window
  type Agg = { name: string; campaign: string | null; spend: number; purchases: number; revenue: number; clicks: number };
  const byAd = new Map<string, Agg>();
  for (const acct of accounts) {
    const rows = await metaRows(`/act_${acct.id}/insights`, {
      level: "ad",
      time_range: JSON.stringify({ since: from, until: to }),
      fields: "ad_id,ad_name,campaign_name,spend,inline_link_clicks,actions,action_values",
    });
    for (const r of rows) {
      const id = String(r.ad_id);
      const o = byAd.get(id) || { name: String(r.ad_name || id), campaign: r.campaign_name ? String(r.campaign_name) : null, spend: 0, purchases: 0, revenue: 0, clicks: 0 };
      o.spend += num(r.spend);
      o.purchases += pickAction(r.actions, PURCH);
      o.revenue += pickAction(r.action_values, PURCH);
      o.clicks += num(r.inline_link_clicks);
      byAd.set(id, o);
    }
  }
  const spending = [...byAd.entries()].filter(([, o]) => o.spend > 0);

  // 2) each spending ad's landing link, from its creative
  const adIds = spending.map(([id]) => id);
  const ads = await metaByIds(adIds, "id,name,effective_status,creative{id}");
  const creativeIds = Object.values(ads).map((a) => String((a.creative as { id?: string } | undefined)?.id || ""));
  const creatives = await metaByIds(creativeIds, "object_story_spec,asset_feed_spec");
  const linkOf = (adId: string) => {
    const cid = String((ads[adId]?.creative as { id?: string } | undefined)?.id || "");
    return mendeezLink(creatives[cid]);
  };
  const statusOf = (adId: string) => (ads[adId]?.effective_status ? String(ads[adId].effective_status) : null);

  // 3) weak rows and the landing table
  const weakRows: WeakAd[] = [];
  let unverified = 0;
  let unverifiedSpend = 0;
  const agg = new Map<string, LandingRow & { _clicks: number }>();
  for (const [id, o] of spending) {
    const u = clean(linkOf(id));
    const kind = kindOf(u);
    if (kind === "weak") weakRows.push({ name: o.name, campaign: o.campaign, landing: u, spend_7d: ri(o.spend) ?? 0, status: statusOf(id) });
    else if (kind === "unverified") {
      unverified++;
      unverifiedSpend += o.spend;
    }
    const key = u || "(no link captured — catalog/DPA or not in feed)";
    const row = agg.get(key) || { landing: key, kind: u ? kind : "unverified", ads: 0, spend_7d: 0, purchases_7d: 0, revenue_7d: 0, roas_7d: null, cvr_pct: null, _clicks: 0 };
    row.ads++;
    row.spend_7d += o.spend;
    row.purchases_7d += o.purchases;
    row.revenue_7d += o.revenue;
    row._clicks += o.clicks;
    agg.set(key, row);
  }
  weakRows.sort((a, b) => b.spend_7d - a.spend_7d);
  const landing_table: LandingRow[] = [...agg.values()]
    .map(({ _clicks, ...row }) => ({
      ...row,
      spend_7d: ri(row.spend_7d) ?? 0,
      purchases_7d: ri(row.purchases_7d) ?? 0,
      revenue_7d: ri(row.revenue_7d) ?? 0,
      roas_7d: row.spend_7d ? r2(row.revenue_7d / row.spend_7d) : null,
      cvr_pct: _clicks ? r2((100 * row.purchases_7d) / _clicks) : null,
    }))
    .sort((a, b) => b.spend_7d - a.spend_7d)
    .slice(0, 15);

  const spendWeak = weakRows.reduce((t, r) => t + r.spend_7d, 0);
  return {
    weak_landings: {
      spend_7d: ri(spendWeak) ?? 0,
      count: weakRows.length,
      ads: weakRows.slice(0, 10),
      unverified_count: unverified,
      unverified_spend_7d: ri(unverifiedSpend) ?? 0,
      window: `${from}..${to}`,
    },
    landing_table,
  };
}

// ---- entry point ---------------------------------------------------------------------------------------------------------

/**
 * The stock-aware ad-spend guard. Each section is live where its source answers, otherwise null for that section, and the
 * feed (and the banner) say which and why. Returns null only when no section can be read at all.
 */
export async function getStockAdsGuard(): Promise<StockAdsGuardFeed | null> {
  const reasons: string[] = [];

  // stock: publish gap + oversell
  let stock: StockParts = { publish_gap: null, oversell: null };
  try {
    stock = await cached(KEY_STOCK, TTL.stock, buildStock, SERVE_STALE);
  } catch (e) {
    reasons.push(`publish gap and oversell are not live (${reasonOf(e)})`);
  }

  // weak landings: needs the Meta token
  let weak: WeakParts | null = null;
  if (!metaToken()) {
    reasons.push("weak landings are not live (META_ACCESS_TOKEN is not set)");
  } else {
    try {
      weak = await cached(KEY_WEAK, TTL.ads, buildWeak, SERVE_STALE);
    } catch (e) {
      reasons.push(`weak landings are not live (${reasonOf(e)})`);
    }
  }

  if (reasons.length) markFallback(KEY, reasons.join("; ") + ".");
  else clearFallback(KEY);

  if (!stock.publish_gap && !stock.oversell && !weak) return null;

  return {
    generated: stamp(),
    available: true,
    reason: reasons.length ? reasons.join("; ") + "." : null,
    publish_gap: stock.publish_gap,
    oversell: stock.oversell,
    weak_landings: weak?.weak_landings ?? null,
    landing_table: weak?.landing_table ?? null,
    note:
      "Stock-aware ad-spend guard. Ads land on COLLECTION pages (not SKUs), so per-product broken-size flags are not sourceable; these are the clean signals. " +
      "publish_gap = in-stock products not live (found money); oversell = live online with 0 network stock (will cancel or be returned); " +
      "weak_landings = paid clicks CONFIRMED on /search or /cart (waste). unverified_count and unverified_spend_7d = ads whose link is blank or the bare homepage " +
      "(not captured in the feed, or a catalog/DPA default): verify manually, NOT counted as waste. Spend is ad performance only (no cost or margin). " +
      `Window: the last ${WINDOW_DAYS} days to yesterday (Pakistan time).`,
  };
}
