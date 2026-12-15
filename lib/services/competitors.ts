// Competitor watch for the creative team: reads our own and the competitors' public Instagram posts, compares how
// often and how well each posts, and has the AI write ideas for models, posts and videos from the comparison.
// It also reads the ads each competitor is running from Meta's Ad Library (lib/api/ad-library.ts explains its limit).
// Server-only. The list of accounts and the last scan are documents in app_config. Facebook Page posts are not read:
// Meta gives other Pages' posts only to apps it has approved for "Page Public Content Access".
import { COMPETITOR_DAYS, COMPETITOR_SCAN_KEY, COMPETITORS_KEY, COMPETITORS_MAX, FB_PAGE_ID, IG_USERNAME } from "@/lib/constants";
import type { Competitor, CompetitorAds, CompetitorIdeas, CompetitorScan, CreativeIdea, IgAccount, IgPost } from "@/lib/types";
import { adLibraryConfigured, AdLibraryError, pageAds } from "@/lib/api/ad-library";
import { geminiConfigured, geminiGenerate, type GeminiImage } from "@/lib/api/gemini";
import { igProfile, InstagramError, ourInstagram, type RawIgProfile } from "@/lib/api/instagram";
import { metaConfigured } from "@/lib/api/meta";
import { readAppConfig, writeAppConfig } from "@/lib/live/app-config";
import { listModels } from "@/lib/records/studio";

/** A problem the person can fix; the message is shown as it is. */
export class CompetitorError extends Error {}

/** "@Outfitters_PK", "https://instagram.com/outfitters_pk/" -> "outfitters_pk". "" when it is not a username. */
export function cleanUsername(raw: string): string {
  const name = raw.trim().toLowerCase().replace(/^https?:\/\/(www\.)?instagram\.com\//, "").replace(/^@/, "").replace(/[/?#].*$/, "");
  return IG_USERNAME.test(name) ? name : "";
}

/**
 * A Facebook Page id from what the person typed: the id itself, or a link that carries it (an Ad Library link has
 * view_all_page_id=..., an old-style profile link has id=...). "" when there is none in it.
 */
export function cleanPageId(raw: string): string {
  const text = raw.trim();
  if (FB_PAGE_ID.test(text)) return text;
  const found = text.match(/[?&](?:view_all_page_id|id)=([0-9]{5,20})(?:&|#|$)/);
  return found ? found[1] : "";
}

/** The competitors to compare with. Reads the earlier shape too (a plain list of usernames). */
export async function competitorList(): Promise<Competitor[]> {
  const doc = await readAppConfig<{ accounts?: unknown; usernames?: unknown }>(COMPETITORS_KEY, { fresh: true });
  if (Array.isArray(doc?.accounts)) {
    return doc.accounts
      .map((a) => ({ username: String((a as Competitor)?.username || ""), pageId: FB_PAGE_ID.test(String((a as Competitor)?.pageId || "")) ? String((a as Competitor).pageId) : null }))
      .filter((a) => IG_USERNAME.test(a.username));
  }
  if (Array.isArray(doc?.usernames)) return doc.usernames.filter((u): u is string => typeof u === "string" && IG_USERNAME.test(u)).map((username) => ({ username, pageId: null }));
  return [];
}

/** Adds a competitor, or gives one already on the list its Facebook Page. */
export async function addCompetitor(rawUsername: string, rawPage: string, by: string): Promise<void> {
  const username = cleanUsername(rawUsername);
  if (!username) throw new CompetitorError("Type the Instagram username, like outfitters_pk.");
  const pageId = rawPage.trim() ? cleanPageId(rawPage) : "";
  if (rawPage.trim() && !pageId) throw new CompetitorError("That is not a Facebook Page id. Open the brand in the Meta Ad Library and paste the link from the address bar: it has view_all_page_id= in it.");
  const list = await competitorList();
  const have = list.find((c) => c.username === username);
  if (have) {
    if (!pageId || have.pageId === pageId) return;
    have.pageId = pageId;
  } else {
    if (list.length >= COMPETITORS_MAX) throw new CompetitorError(`The list keeps at most ${COMPETITORS_MAX} accounts. Remove one first.`);
    list.push({ username, pageId: pageId || null });
  }
  await writeAppConfig(COMPETITORS_KEY, { accounts: list }, by);
}

export async function removeCompetitor(username: string, by: string): Promise<void> {
  const list = await competitorList();
  await writeAppConfig(COMPETITORS_KEY, { accounts: list.filter((c) => c.username !== username) }, by);
}

/** The last scan, or null when there has been none. */
export async function lastScan(): Promise<CompetitorScan | null> {
  return readAppConfig<CompetitorScan>(COMPETITOR_SCAN_KEY, { fresh: true });
}

/** Why a scan cannot run now, or "". */
export function scanGate(): string {
  return metaConfigured() ? "" : "Instagram cannot be read yet: the Meta token (META_ACCESS_TOKEN) is not set. It needs the instagram_basic and pages_show_list permissions.";
}

function round(n: number, places = 0) {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

/** The numbers for one account, from its posts of the last COMPETITOR_DAYS days. */
export function summarise(raw: RawIgProfile, now = Date.now()): IgAccount {
  const since = now - COMPETITOR_DAYS * 86_400_000;
  const posts: IgPost[] = raw.media
    .filter((m) => m.timestamp && m.permalink && Date.parse(m.timestamp) >= since)
    .map((m) => ({
      permalink: m.permalink as string,
      caption: (m.caption || "").replace(/\s+/g, " ").trim().slice(0, 300),
      kind: m.media_product_type === "REELS" || m.media_type === "VIDEO" ? "reel" : m.media_type === "CAROUSEL_ALBUM" ? "carousel" : "photo",
      likes: typeof m.like_count === "number" ? m.like_count : null,
      comments: Number(m.comments_count) || 0,
      at: (m.timestamp as string).slice(0, 10),
      image: m.thumbnail_url || (m.media_type === "VIDEO" ? null : m.media_url || null),
    }));
  const liked = posts.filter((p) => p.likes != null);
  const avgLikes = liked.length ? liked.reduce((s, p) => s + (p.likes as number), 0) / liked.length : null;
  const avgComments = posts.length ? posts.reduce((s, p) => s + p.comments, 0) / posts.length : 0;
  const score = (p: IgPost) => (p.likes ?? 0) + p.comments;
  return {
    username: raw.username,
    name: raw.name,
    followers: raw.followers,
    posts: posts.length,
    perWeek: round((posts.length / COMPETITOR_DAYS) * 7, 1),
    reels: posts.filter((p) => p.kind === "reel").length,
    carousels: posts.filter((p) => p.kind === "carousel").length,
    photos: posts.filter((p) => p.kind === "photo").length,
    avgLikes: avgLikes == null ? null : round(avgLikes),
    avgComments: round(avgComments, 1),
    per1k: avgLikes == null || !raw.followers ? null : round(((avgLikes + avgComments) / raw.followers) * 1000, 1),
    top: [...posts].sort((a, b) => score(b) - score(a)).slice(0, 3),
  };
}

function describe(a: IgAccount, label: string): string {
  const lines = [
    `${label} @${a.username}: ${a.followers} followers; last ${COMPETITOR_DAYS} days: ${a.posts} posts (${a.perWeek} a week): ${a.reels} reels, ${a.carousels} carousels, ${a.photos} photos; average ${a.avgLikes ?? "hidden"} likes and ${a.avgComments} comments a post; ${a.per1k ?? "unknown"} reactions per 1,000 followers.`,
  ];
  a.top.forEach((p, i) => lines.push(`  Best post ${i + 1}: ${p.kind}, ${p.likes ?? "hidden"} likes, ${p.comments} comments, ${p.at}. Caption: ${p.caption || "(none)"}`));
  return lines.join("\n");
}

const IDEAS_SYSTEM = `You are the creative strategist for Mendeez, a Pakistani fashion brand with its own shops and an online store. The team makes its content with AI: it keeps a small library of AI fashion models (consistent faces), makes still posts, and makes short video clips (reels) from a reference shot.
You are given numbers and the best recent Instagram posts of Mendeez and of its competitors, some best posts as pictures, and for some competitors the words of the ads they are running now.
Write practical ideas the designer can start today. Learn from what works for competitors (formats, hooks, settings, styling, pacing, how often they post) but never copy a competitor's post, slogan, or a real person's face. Every idea must say which observation it comes from. Base every statement on the data given; do not invent numbers.
Answer in plain, simple English, as JSON only, in this shape:
{"summary": "3 to 4 sentences: how Mendeez compares and the main thing to change",
 "gaps": ["up to 4 short points where competitors are ahead or doing something Mendeez is not"],
 "models": [{"title": "...", "make": "the AI model to add to the library: age, look, styling, mood", "why": "the observation behind it"}],
 "posts": [{"title": "...", "make": "the still post or carousel to make: what is shown, setting, text on it, caption angle", "why": "..."}],
 "videos": [{"title": "...", "make": "the reel: the shots in order, how the model moves, how the camera moves, length", "why": "..."}]}
Give 3 models, 5 posts and 5 videos.`;

function ideaList(v: unknown): CreativeIdea[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => ({ title: String((x as CreativeIdea)?.title || "").slice(0, 120), make: String((x as CreativeIdea)?.make || "").slice(0, 700), why: String((x as CreativeIdea)?.why || "").slice(0, 400) }))
    .filter((x) => x.title && x.make)
    .slice(0, 8);
}

/** A competitor's best post as a picture for the AI to look at, or null when it cannot be fetched. */
async function picture(url: string): Promise<GeminiImage | null> {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || !/(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(parsed.hostname)) return null;
    const res = await fetch(parsed, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
    const type = (res.headers.get("content-type") || "").split(";")[0];
    if (!res.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    return bytes.length > 0 && bytes.length < 4 * 1024 * 1024 ? { mediaType: type, data: bytes.toString("base64") } : null;
  } catch {
    return null;
  }
}

/** The AI's ideas from one scan's numbers. Throws when the AI does not answer in the asked shape. */
export async function writeIdeas(us: IgAccount | null, accounts: IgAccount[], ads: CompetitorAds[] = []): Promise<CompetitorIdeas> {
  const models = await listModels().catch(() => []);
  // The single best post of each competitor (up to six) goes along as a picture.
  const best = accounts.flatMap((a) => (a.top[0]?.image ? [{ who: a.username, url: a.top[0].image }] : [])).slice(0, 6);
  const seen: { who: string; image: GeminiImage }[] = [];
  for (const b of best) {
    const image = await picture(b.url);
    if (image) seen.push({ who: b.who, image });
  }
  const user = [
    us ? describe(us, "MENDEEZ (us)") : "MENDEEZ (us): our own Instagram numbers could not be read.",
    "",
    ...accounts.map((a) => describe(a, "COMPETITOR")),
    "",
    ...ads
      .filter((a) => a.ads.length)
      .map((a) => `ADS of @${a.username} running now (longest-running first; an ad kept running for long is usually one that sells):\n${a.ads.slice(0, 5).map((ad) => `  Running ${ad.days} days on ${ad.platforms.join(", ") || "Meta"}: ${[ad.title, ad.text].filter(Boolean).join(" | ") || "(no words)"}`).join("\n")}`),
    "",
    `Mendeez's AI model library now: ${models.length ? models.map((m) => `${m.name}${m.description ? ` (${m.description})` : ""}`).join("; ") : "empty"}.`,
    seen.length ? `The pictures, in order, are the best post of: ${seen.map((s) => `@${s.who}`).join(", ")}.` : "",
  ].join("\n");
  const text = await geminiGenerate({ system: IDEAS_SYSTEM, user, images: seen.map((s) => s.image), maxTokens: 3500, json: true, timeoutMs: 100_000 });
  const parsed = JSON.parse(text) as Record<string, unknown>;
  const ideas: CompetitorIdeas = {
    summary: String(parsed.summary || "").slice(0, 1200),
    gaps: Array.isArray(parsed.gaps) ? parsed.gaps.map((g) => String(g).slice(0, 300)).filter(Boolean).slice(0, 6) : [],
    models: ideaList(parsed.models),
    posts: ideaList(parsed.posts),
    videos: ideaList(parsed.videos),
  };
  if (!ideas.summary && !ideas.posts.length && !ideas.videos.length) throw new Error("empty-ideas");
  return ideas;
}

/** Reads our account and every competitor now, writes ideas from the comparison, and saves both as the last scan. */
export async function runScan(by: string): Promise<CompetitorScan> {
  const gate = scanGate();
  if (gate) throw new CompetitorError(gate);
  const list = await competitorList();
  if (!list.length) throw new CompetitorError("Add at least one competitor's Instagram username first.");
  let me;
  try {
    me = await ourInstagram();
  } catch (e) {
    throw new CompetitorError(e instanceof InstagramError ? e.message : "Our Instagram account could not be read. Try again.");
  }

  const read = async (username: string) => summarise(await igProfile(me.id, username));
  const us = await read(me.username).catch(() => null);
  const accounts: IgAccount[] = [];
  const failed: CompetitorScan["failed"] = [];
  const ads: CompetitorAds[] = [];
  for (const { username, pageId } of list) {
    try {
      accounts.push(await read(username));
    } catch (e) {
      failed.push({ username, error: e instanceof InstagramError ? e.message : "Could not be read. Try again." });
    }
    // Ads need the competitor's Facebook Page. A problem reading them never stops the rest of the scan.
    if (!pageId) ads.push({ username, pageId: null, ads: [], error: "No Facebook Page is saved for this account, so its ads were not looked up." });
    else if (!adLibraryConfigured()) ads.push({ username, pageId, ads: [], error: "The Meta token is not set." });
    else {
      try {
        ads.push({ username, pageId, ads: await pageAds(pageId), error: "" });
      } catch (e) {
        ads.push({ username, pageId, ads: [], error: e instanceof AdLibraryError ? e.message : "The ads could not be read. Try again." });
      }
    }
  }
  if (!accounts.length) throw new CompetitorError(`No competitor could be read. ${failed[0]?.error ?? ""}`.trim());

  let ideas: CompetitorIdeas | null = null;
  let ideasError = "";
  if (!geminiConfigured()) ideasError = "The AI key (GEMINI_API_KEY) is not set, so no ideas were written.";
  else {
    try {
      ideas = await writeIdeas(us, accounts, ads);
    } catch (e) {
      console.warn("[competitors] ideas failed:", e instanceof Error ? e.message : e);
      ideasError = "The AI did not write ideas this time. The numbers below are from this scan; scan again for ideas.";
    }
  }
  const scan: CompetitorScan = { at: new Date().toISOString(), by, us, accounts, failed, ads, ideas, ideasError };
  await writeAppConfig(COMPETITOR_SCAN_KEY, scan, by);
  return scan;
}
