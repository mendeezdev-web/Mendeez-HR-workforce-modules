// Creative Studio: finished photo ads the designer saved. Server-only.
// The list lives in one app_config document (no table of its own); each ad's picture is a file in the studio's
// storage next to its frame. The newest STUDIO_ADS_KEEP ads are kept.
import { STUDIO_ADS_KEEP, STUDIO_ADS_KEY, STUDIO_AD_SIZES, STUDIO_ID, STUDIO_PATH } from "@/lib/constants";
import type { StudioAd } from "@/lib/types";
import { removeFiles } from "@/lib/api/storage";
import { readAppConfig, writeAppConfig } from "@/lib/live/app-config";

function clean(raw: unknown): StudioAd[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (a): a is StudioAd =>
      !!a && typeof a === "object" && STUDIO_ID.test(String((a as StudioAd).id)) && STUDIO_ID.test(String((a as StudioAd).project_id)) && STUDIO_ID.test(String((a as StudioAd).frame_id)) && STUDIO_PATH.test(String((a as StudioAd).path)),
  );
}

/** Every saved photo ad, oldest first. Throws when the list cannot be read. */
export async function listAds(): Promise<StudioAd[]> {
  const doc = await readAppConfig<{ ads?: unknown }>(STUDIO_ADS_KEY, { fresh: true });
  return clean(doc?.ads);
}

export async function listProjectAds(projectId: string): Promise<StudioAd[]> {
  return (await listAds()).filter((a) => a.project_id === projectId);
}

/** Records a saved ad whose picture is already stored at `path`. */
export async function addAd(input: { id: string; projectId: string; frameId: string; path: string; size: string; headline: string; by: string }): Promise<StudioAd> {
  const size = STUDIO_AD_SIZES.find((s) => s.key === input.size)?.key ?? STUDIO_AD_SIZES[0].key;
  const ad: StudioAd = { id: input.id, project_id: input.projectId, frame_id: input.frameId, path: input.path, size, headline: input.headline.replace(/\s+/g, " ").trim().slice(0, 120), created_by: input.by, created_at: new Date().toISOString() };
  const all = [...(await listAds()), ad];
  const dropped = all.slice(0, Math.max(0, all.length - STUDIO_ADS_KEEP));
  await writeAppConfig(STUDIO_ADS_KEY, { ads: all.slice(-STUDIO_ADS_KEEP) }, input.by);
  if (dropped.length) await removeFiles(dropped.map((a) => a.path)).catch(() => undefined);
  return ad;
}

/** Removes saved ads that match, with their files. */
async function removeWhere(match: (a: StudioAd) => boolean, by: string): Promise<void> {
  const all = await listAds();
  const gone = all.filter(match);
  if (!gone.length) return;
  await writeAppConfig(STUDIO_ADS_KEY, { ads: all.filter((a) => !match(a)) }, by);
  await removeFiles(gone.map((a) => a.path));
}

export async function removeAd(id: string, by: string): Promise<void> {
  await removeWhere((a) => a.id === id, by);
}

/** When a frame is deleted, its saved ads go with it. */
export async function removeFrameAds(frameId: string, by: string): Promise<void> {
  await removeWhere((a) => a.frame_id === frameId, by);
}
