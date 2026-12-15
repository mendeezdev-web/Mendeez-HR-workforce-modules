// Meta Ad Library API (read-only): the ads a Facebook Page is running now. Server-only.
//
// What Meta gives through this API: ads about politics and social issues everywhere, but ordinary commercial ads ONLY
// when they were shown in the United Kingdom or the European Union. An ad shown only in Pakistan is on the Ad Library
// website and not in the API. So this asks for a Page's ads that reached the UK or EU, which catches brands that also
// advertise to people there; for the rest the page links to the Ad Library website.
//
// Token: META_AD_LIBRARY_TOKEN, or META_ACCESS_TOKEN when that is not set. Meta gives Ad Library API access to a
// person who has confirmed their identity (facebook.com/ID) and accepted the Ad Library API terms.
import { AD_LIBRARY_COUNTRIES, COMPETITOR_ADS, GRAPH } from "@/lib/constants";
import type { AdLibraryAd } from "@/lib/types";
import { metaToken, scrubMeta } from "@/lib/api/meta";

/** A problem reading the Ad Library; the message is written for the person. */
export class AdLibraryError extends Error {}

function token() {
  return (process.env.META_AD_LIBRARY_TOKEN || "").trim() || metaToken();
}

export function adLibraryConfigured() {
  return Boolean(token());
}

/** The Ad Library website for a Page's ads in Pakistan: everything Meta shows publicly, to open in the browser. */
export function adLibraryLink(pageId: string | null, name: string) {
  const base = "https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=PK";
  return pageId ? `${base}&view_all_page_id=${pageId}` : `${base}&q=${encodeURIComponent(name)}&search_type=keyword_unordered`;
}

type Row = {
  id?: string;
  ad_delivery_start_time?: string;
  ad_creative_bodies?: string[];
  ad_creative_link_titles?: string[];
  publisher_platforms?: string[];
};

/** The Page's active ads that reached the UK or EU, longest-running first (an ad kept running is usually one that works). */
export async function pageAds(pageId: string, now = Date.now()): Promise<AdLibraryAd[]> {
  const key = token();
  if (!key) throw new AdLibraryError("The Meta token is not set, so the Ad Library cannot be read.");
  const url = new URL(`${GRAPH}/ads_archive`);
  url.searchParams.set("search_page_ids", JSON.stringify([pageId]));
  url.searchParams.set("ad_reached_countries", JSON.stringify(AD_LIBRARY_COUNTRIES));
  url.searchParams.set("ad_type", "ALL");
  url.searchParams.set("ad_active_status", "ACTIVE");
  url.searchParams.set("fields", "id,ad_delivery_start_time,ad_creative_bodies,ad_creative_link_titles,publisher_platforms");
  url.searchParams.set("limit", "50");
  url.searchParams.set("access_token", key);
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new AdLibraryError("Meta did not answer. Try again.");
  }
  const body = (await res.json().catch(() => ({}))) as { data?: Row[]; error?: { message?: string; code?: number; error_subcode?: number } };
  if (!res.ok || body.error) {
    const e = body.error || {};
    if (e.code === 190) throw new AdLibraryError("The Meta token has expired or was withdrawn.");
    if (e.code === 10 || e.code === 200 || e.error_subcode === 2332002 || e.error_subcode === 2332004) {
      throw new AdLibraryError("This Meta token may not use the Ad Library API. Its owner must confirm their identity at facebook.com/ID and accept the Ad Library API terms.");
    }
    if (e.code === 4 || e.code === 17 || e.code === 613) throw new AdLibraryError("Meta says too many requests were made. Try again in an hour.");
    throw new AdLibraryError(`Meta refused the request: ${scrubMeta(e.message || `HTTP ${res.status}`).slice(0, 200)}`);
  }
  const ads = (body.data || [])
    .filter((r) => r.id)
    .map((r) => {
      const started = (r.ad_delivery_start_time || "").slice(0, 10);
      const days = started ? Math.max(0, Math.floor((now - Date.parse(started)) / 86_400_000)) : 0;
      return {
        id: r.id as string,
        text: (r.ad_creative_bodies?.[0] || "").replace(/\s+/g, " ").trim().slice(0, 400),
        title: (r.ad_creative_link_titles?.[0] || "").replace(/\s+/g, " ").trim().slice(0, 120),
        started,
        days,
        platforms: (r.publisher_platforms || []).map((p) => p.toLowerCase()).slice(0, 6),
      };
    });
  // The same words are often run as many ads; one of each is enough to learn from.
  const seen = new Set<string>();
  const unique = ads.filter((a) => {
    const k = a.text || a.title || a.id;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return unique.sort((a, b) => b.days - a.days).slice(0, COMPETITOR_ADS);
}
