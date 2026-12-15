// The CEO room's Creative tab: what the designer is building in the Studio, the week's creative pipeline, and what
// has been posted. Read-only: it shows work, it does not approve or block it. Server-only. No cost, margin or sales.
import { CEO_CREATIVE_POSTED, CEO_CREATIVE_VIDEOS, STUDIO_CLIPS, STUDIO_FRAMES, STUDIO_PROJECTS, STUDIO_TAKES } from "@/lib/constants";
import type { CeoPipelineView, CeoStudioVideo, CeoStudioView, StudioClip, StudioProject, WeekJob } from "@/lib/types";
import { dbSelect } from "@/lib/api/db";
import { getCreativeWeek } from "@/lib/live/creative-jobs";
import { listModels, studioUsage, videoLimitUsd } from "@/lib/records/studio";
import { listAds } from "@/lib/records/studio-ads";

function pktDay(ms = Date.now()) {
  return new Date(ms + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

/** The first moment of this month in Pakistan time, as an ISO time. */
function monthStartIso() {
  const pkt = new Date(Date.now() + 5 * 3600 * 1000);
  return new Date(Date.UTC(pkt.getUTCFullYear(), pkt.getUTCMonth(), 1) - 5 * 3600 * 1000).toISOString();
}

/** The Studio as the CEO sees it. Throws when the studio tables cannot be read. */
export async function ceoStudio(): Promise<CeoStudioView> {
  const [projects, frames, takes, models, usage] = await Promise.all([
    dbSelect<StudioProject>(STUDIO_PROJECTS, "select=id,title,note,created_by,created_at&archived=is.false&order=created_at.desc"),
    dbSelect<{ id: string; project_id: string; chosen_take: string | null }>(STUDIO_FRAMES, "select=id,project_id,chosen_take&order=position.asc,created_at.asc"),
    dbSelect<{ id: string; frame_id: string; path: string; created_at: string }>(STUDIO_TAKES, "select=id,frame_id,path,created_at&order=created_at.asc"),
    listModels(),
    studioUsage(),
  ]);
  // Clips are a later add-on: without their table the rest still shows.
  const clips = await dbSelect<Pick<StudioClip, "project_id" | "path" | "take_path" | "status" | "cost_usd" | "created_at">>(
    STUDIO_CLIPS,
    "select=project_id,path,take_path,status,cost_usd,created_at&order=created_at.asc",
  ).catch(() => null);

  // Saved photo ads: without their list the rest still shows.
  const ads = await listAds().catch(() => []);

  const takeById = new Map(takes.map((t) => [t.id, t]));
  const videos: CeoStudioVideo[] = projects.map((p) => {
    const own = frames.filter((f) => f.project_id === p.id);
    const frameIds = new Set(own.map((f) => f.id));
    const ownTakes = takes.filter((t) => frameIds.has(t.frame_id));
    const ownClips = (clips || []).filter((c) => c.project_id === p.id);
    const pictures = own.flatMap((f) => (f.chosen_take && takeById.get(f.chosen_take) ? [takeById.get(f.chosen_take)!.path] : []));
    const ownAds = ads.filter((a) => a.project_id === p.id && frameIds.has(a.frame_id));
    const lastWork = [p.created_at, ...ownTakes.map((t) => t.created_at), ...ownClips.map((c) => c.created_at), ...ownAds.map((a) => a.created_at)].sort().pop() as string;
    return {
      id: p.id,
      title: p.title,
      note: p.note,
      by: p.created_by,
      started: p.created_at,
      lastWork,
      frames: own.length,
      pictured: pictures.length,
      clipsDone: ownClips.filter((c) => c.status === "done").length,
      clipsMaking: ownClips.filter((c) => c.status !== "done" && c.status !== "failed").length,
      pictures,
      clips: ownClips.filter((c) => c.status === "done" && c.path).map((c) => ({ path: c.path, poster: c.take_path })),
      ads: ownAds.map((a) => ({ path: a.path, size: a.size, headline: a.headline })).reverse(),
    };
  });
  videos.sort((a, b) => b.lastWork.localeCompare(a.lastWork));

  const since = monthStartIso();
  const monthClips = (clips || []).filter((c) => c.created_at >= since && c.status !== "failed");
  return {
    videos: videos.slice(0, CEO_CREATIVE_VIDEOS),
    totalVideos: videos.length,
    models: models.map((m) => ({ name: m.name, image: m.images[0] ?? null })),
    picturesThisMonth: usage.used,
    pictureLimit: usage.limit,
    adsThisMonth: ads.filter((a) => a.created_at >= since).length,
    video: clips ? { clipsThisMonth: monthClips.length, spentUsd: Math.round(monthClips.reduce((s, c) => s + (Number(c.cost_usd) || 0), 0) * 100) / 100, limitUsd: videoLimitUsd() } : null,
  };
}

function what(j: WeekJob) {
  return j.title || [j.design, j.desc].filter(Boolean).join(" · ") || "Untitled";
}

/** This week's creative plan by stage, and what has been posted. Null when the plan's feed is not available. */
export async function ceoPipeline(): Promise<CeoPipelineView | null> {
  const week = await getCreativeWeek({ editor: false });
  if (!week) return null;
  const today = pktDay();
  const live = week.jobs.filter((j) => !j.dropped && j.status !== "skipped");
  const count = (s: string) => live.filter((j) => j.status === s).length;
  const stage: Record<string, number> = { todo: 0, shot: 1, made: 2 };
  const open = live
    .filter((j) => j.status !== "posted")
    .sort((a, b) => (stage[b.status] ?? 0) - (stage[a.status] ?? 0) || a.order - b.order)
    .map((j) => ({ id: j.id, what: what(j), format: j.format, channel: j.channel, status: j.status, due: j.due, late: !!j.due && j.due < today, image: j.live?.image ?? null }));

  const when = (j: WeekJob) => (j.posted_at || j.status_at || "").slice(0, 10);
  const monthStart = today.slice(0, 8) + "01";
  const thisMonth = week.done.filter((j) => when(j) >= monthStart);
  const formats = new Map<string, number>();
  for (const j of thisMonth) formats.set(j.format || "other", (formats.get(j.format || "other") || 0) + 1);
  return {
    week: week.week,
    counts: { todo: count("todo"), shot: count("shot"), made: count("made"), posted: count("posted") },
    open,
    posted: week.done.slice(0, CEO_CREATIVE_POSTED).map((j) => ({ id: j.id, what: what(j), format: j.format, channel: j.channel, on: when(j), link: j.links[j.links.length - 1] ?? null, image: j.live?.image ?? null })),
    postedThisWeek: week.done.filter((j) => when(j) >= week.week).length,
    postedThisMonth: thisMonth.length,
    byFormat: [...formats.entries()].map(([format, n]) => ({ format, count: n })).sort((a, b) => b.count - a.count),
  };
}
