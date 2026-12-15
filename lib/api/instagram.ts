// Instagram through Meta's Graph API (read-only): our own account, and other business accounts' public posts through
// "business discovery", the official way to read a competitor's public profile. Server-only.
// Needs META_ACCESS_TOKEN with instagram_basic and pages_show_list (and pages_read_engagement), and our Instagram
// business account linked to a Facebook Page the token can see. INSTAGRAM_BUSINESS_ID skips the lookup of our account.
import { COMPETITOR_POSTS, GRAPH } from "@/lib/constants";
import { metaToken, scrubMeta } from "@/lib/api/meta";

/** A problem reading Instagram; the message is written for the person. */
export class InstagramError extends Error {}

type GraphError = { message?: string; code?: number; error_subcode?: number };

async function graph<T>(path: string, params: Record<string, string>): Promise<T> {
  const token = metaToken();
  if (!token) throw new InstagramError("The Meta token (META_ACCESS_TOKEN) is not set, so Instagram cannot be read.");
  const url = new URL(GRAPH + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("access_token", token);
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new InstagramError("Meta did not answer. Try again.");
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: GraphError };
  if (!res.ok || body.error) {
    const e = body.error || {};
    if (e.code === 190) throw new InstagramError("The Meta token has expired or was withdrawn. Make a new one.");
    if (e.code === 10 || e.code === 200 || (e.code === 100 && /permission/i.test(e.message || ""))) {
      throw new InstagramError("The Meta token is not allowed to read Instagram. It needs the instagram_basic and pages_show_list permissions.");
    }
    if (e.code === 4 || e.code === 17 || e.code === 32) throw new InstagramError("Meta says too many requests were made. Try again in an hour.");
    if (e.error_subcode === 2207013 || e.code === 110 || /cannot be found|does not exist/i.test(e.message || "")) {
      throw new InstagramError("Not found. The account may be private, a personal account, or spelled differently.");
    }
    throw new InstagramError(`Meta refused the request: ${scrubMeta(e.message || `HTTP ${res.status}`).slice(0, 200)}`);
  }
  return body;
}

let ours: { id: string; username: string } | null = null;

/** Our Instagram business account: its id (needed to look at any other account) and username. */
export async function ourInstagram(): Promise<{ id: string; username: string }> {
  if (ours) return ours;
  let id = (process.env.INSTAGRAM_BUSINESS_ID || "").trim();
  if (!id) {
    const pages = await graph<{ data?: { instagram_business_account?: { id?: string } }[] }>("/me/accounts", { fields: "instagram_business_account{id}", limit: "100" });
    id = (pages.data || []).map((p) => p.instagram_business_account?.id || "").find(Boolean) || "";
    if (!id) throw new InstagramError("No Instagram business account is linked to a Facebook Page this token can see. Link Instagram to the Page, or set INSTAGRAM_BUSINESS_ID.");
  }
  const me = await graph<{ username?: string }>(`/${id}`, { fields: "username" });
  if (!me.username) throw new InstagramError("Our Instagram account could not be read.");
  ours = { id, username: me.username };
  return ours;
}

export type RawIgProfile = {
  username: string;
  name: string;
  followers: number;
  media: { caption?: string; media_type?: string; media_product_type?: string; like_count?: number; comments_count?: number; timestamp?: string; permalink?: string; media_url?: string; thumbnail_url?: string }[];
};

/** A business account's public profile and its latest posts (our own account works too). */
export async function igProfile(ourId: string, username: string): Promise<RawIgProfile> {
  const fields = `business_discovery.username(${username}){username,name,followers_count,media.limit(${COMPETITOR_POSTS}){caption,media_type,media_product_type,like_count,comments_count,timestamp,permalink,media_url,thumbnail_url}}`;
  const body = await graph<{ business_discovery?: { username?: string; name?: string; followers_count?: number; media?: { data?: RawIgProfile["media"] } } }>(`/${ourId}`, { fields });
  const d = body.business_discovery;
  if (!d) throw new InstagramError("Not found. The account may be private, a personal account, or spelled differently.");
  return { username: d.username || username, name: d.name || "", followers: Number(d.followers_count) || 0, media: d.media?.data || [] };
}
