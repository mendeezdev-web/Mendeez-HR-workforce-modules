// Creative Studio: video clips. Turns a finished frame into a short clip through a video service (Higgsfield, or
// Seedance direct at BytePlus), then copies the finished video into the studio's own storage. Server-only.
//
// A clip takes minutes, longer than one request may run. So it is asked for in one request (startClip) and the
// screen then asks checkClip every few seconds until it is done or failed.
import {
  STUDIO_CAMERAS,
  STUDIO_CLIP_GIVE_UP_MS,
  STUDIO_CLIP_MAX_BYTES,
  STUDIO_MOVES,
  STUDIO_TAKES,
  STUDIO_VIDEO_MODELS,
  STUDIO_VIDEO_RESOLUTIONS,
  STUDIO_VIDEO_SECONDS,
} from "@/lib/constants";
import type { StudioClip, StudioVideoState } from "@/lib/types";
import { byteplusConfigured, byteplusStatus, byteplusSubmit } from "@/lib/api/byteplus";
import { higgsfieldConfigured, higgsfieldPrepare, higgsfieldStatus } from "@/lib/api/higgsfield";
import { getFile, putFile } from "@/lib/api/storage";
import { VideoApiError } from "@/lib/api/video-types";
import { addClip, getClip, getFrame, listClips, StudioError, studioId, updateClip, videoLimitUsd, videoSpentUsd } from "@/lib/records/studio";
import { dbSelect, eq } from "@/lib/api/db";

type VideoModel = (typeof STUDIO_VIDEO_MODELS)[number];

function configured(provider: VideoModel["provider"]) {
  return provider === "higgsfield" ? higgsfieldConfigured() : byteplusConfigured();
}

/** The video models that can be used now: those whose service has a key. */
export function videoModels(): VideoModel[] {
  return STUDIO_VIDEO_MODELS.filter((m) => configured(m.provider));
}

/** Clips, usable models and this month's spend for the Studio page. Null when the clips table is not set up yet. */
export async function videoState(projectId: string): Promise<StudioVideoState> {
  try {
    const [clips, spentUsd] = await Promise.all([listClips(projectId), videoSpentUsd()]);
    return { clips, models: videoModels().map((m) => m.key), spentUsd, limitUsd: videoLimitUsd() };
  } catch {
    return null;
  }
}

/** The price used when the service gives none: the model's 720p price per second, half of it at 480p. */
function fallbackUsd(model: VideoModel, seconds: number, resolution: string) {
  return Math.round(model.usdPerSecond * seconds * (resolution === "480p" ? 0.5 : 1) * 1000) / 1000;
}

/** The words for the video model: how the model moves, how the camera moves, and what must not change. */
export function clipPrompt(movement: string, camera: string, note: string): string {
  const move = STUDIO_MOVES.find((m) => m.key === movement) ?? STUDIO_MOVES[0];
  const cam = STUDIO_CAMERAS.find((c) => c.key === camera) ?? STUDIO_CAMERAS[0];
  return [
    "A fashion video clip that starts exactly from this picture.",
    move.say,
    cam.say,
    note.trim() ? `Also: ${note.trim().slice(0, 400)}.` : "",
    "Keep the person's face, hair and body, and the outfit's colour, print, cut and details exactly as in the picture for the whole clip.",
    "Real, natural movement at normal speed, realistic fabric movement, one continuous shot with no cuts. No text, captions, logos or watermark.",
  ]
    .filter(Boolean)
    .join(" ");
}

export function videoProblem(e: unknown): string {
  if (e instanceof StudioError || e instanceof VideoApiError) return e.message;
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return "The video service took too long to answer. Try again.";
  return "The clip could not be started. Try again.";
}

/** Asks a video service for a clip of the frame's chosen picture. Returns the clip as stored (status queued). */
export async function startClip(
  input: { frameId: string; model: string; seconds: number; resolution: string; movement: string; camera: string; note: string },
  by: string,
): Promise<StudioClip> {
  const model = STUDIO_VIDEO_MODELS.find((m) => m.key === input.model);
  if (!model) throw new StudioError("Pick a video model.");
  if (!configured(model.provider)) throw new StudioError(model.provider === "higgsfield" ? "The Higgsfield key (HIGGSFIELD_API_KEY) is not set." : "The BytePlus key (ARK_API_KEY) is not set.");
  const seconds = (STUDIO_VIDEO_SECONDS as readonly number[]).includes(input.seconds) ? input.seconds : 5;
  if (seconds < model.minSeconds || seconds > model.maxSeconds) throw new StudioError(`${model.label} makes clips of ${model.minSeconds} to ${model.maxSeconds} seconds.`);
  const resolution = (STUDIO_VIDEO_RESOLUTIONS as readonly string[]).includes(input.resolution) ? input.resolution : "720p";

  const frame = await getFrame(input.frameId);
  if (!frame) throw new StudioError("That frame is gone.");
  if (!frame.chosen_take) throw new StudioError("Make the new picture for this frame first. The clip starts from it.");
  const takes = await dbSelect<{ path: string }>(STUDIO_TAKES, `select=path&id=${eq(frame.chosen_take)}&limit=1`);
  const takePath = takes[0]?.path;
  const picture = takePath ? await getFile(takePath) : null;
  if (!takePath || !picture) throw new StudioError("The chosen picture for this frame is missing. Make it again.");

  const limit = videoLimitUsd();
  const spent = await videoSpentUsd();
  const prompt = clipPrompt(input.movement, input.camera, input.note);
  const job = { image: picture.data, contentType: picture.contentType, prompt, seconds, resolution };
  const tooMuch = (usd: number) => new StudioError(`This clip (about $${usd.toFixed(2)}) would pass this month's video limit of $${limit}. $${spent.toFixed(2)} is used.`);

  const id = studioId();
  let cost = fallbackUsd(model, seconds, resolution);
  let requestId = "";
  let statusUrl = "";
  if (model.provider === "higgsfield") {
    // Refuse before anything is sent when even the list price does not fit; then check Higgsfield's own price.
    if (spent + cost > limit) throw tooMuch(cost);
    const prepared = await higgsfieldPrepare(model.model, job);
    if (prepared.usd != null) cost = prepared.usd;
    if (spent + cost > limit) throw tooMuch(cost);
    ({ requestId, statusUrl } = await prepared.submit(id));
  } else {
    if (spent + cost > limit) throw tooMuch(cost);
    ({ requestId } = await byteplusSubmit(model.model, job));
  }

  return addClip({
    id,
    project_id: frame.project_id,
    frame_id: frame.id,
    take_path: takePath,
    provider: model.provider,
    model: model.key,
    request_id: requestId,
    status_url: statusUrl,
    prompt,
    movement: input.movement,
    camera: input.camera,
    seconds,
    resolution,
    cost_usd: cost,
    created_by: by,
  });
}

async function download(url: string): Promise<Buffer> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("not https");
  const res = await fetch(parsed, { cache: "no-store", signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`download ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length === 0 || bytes.length > STUDIO_CLIP_MAX_BYTES) throw new Error("bad size");
  return bytes;
}

/**
 * Where the clip stands now. While it is being made this asks the video service; when the service is done, the video
 * is copied into the studio's storage and the clip becomes "done". Safe to call from several screens at once.
 */
export async function checkClip(id: string): Promise<StudioClip | null> {
  const clip = await getClip(id);
  if (!clip || clip.status === "done" || clip.status === "failed") return clip;

  // "saving" means another check is copying the video. Leave it alone unless that check died (3 minutes with no change).
  const stale = Date.now() - new Date(clip.updated_at).getTime() > 3 * 60 * 1000;
  if (clip.status === "saving" && !stale) return clip;

  let job;
  try {
    job = clip.provider === "higgsfield" ? await higgsfieldStatus(clip.request_id) : await byteplusStatus(clip.request_id);
  } catch (e) {
    // The service could not be asked just now. The clip keeps its status and the next check tries again.
    console.warn("[studio] clip status failed:", e instanceof Error ? e.message : e);
    return clip;
  }

  if (job.state === "failed") return (await updateClip(id, { status: "failed", error: job.error })) ?? clip;
  if (job.state !== "done") {
    if (Date.now() - new Date(clip.created_at).getTime() > STUDIO_CLIP_GIVE_UP_MS) {
      return (await updateClip(id, { status: "failed", error: "The video service did not finish this clip in 30 minutes." })) ?? clip;
    }
    if (clip.status !== job.state) return (await updateClip(id, { status: job.state }, "status=in.(queued,running)")) ?? clip;
    return clip;
  }

  // Only one check may copy the video: the one whose update finds the clip still waiting.
  const mine = await updateClip(id, { status: "saving" }, clip.status === "saving" ? `status=eq.saving&updated_at=eq.${encodeURIComponent(clip.updated_at)}` : "status=in.(queued,running)");
  if (!mine) return getClip(id);
  try {
    const bytes = await download(job.videoUrl);
    const path = `frames/${clip.project_id}/${clip.frame_id}/clip-${clip.id}.mp4`;
    await putFile(path, bytes, "video/mp4", 180_000);
    return (await updateClip(id, { status: "done", path, error: "" })) ?? mine;
  } catch (e) {
    console.warn("[studio] clip save failed:", e instanceof Error ? e.message : e);
    // Back to waiting, so the next check tries the copy again while the service still keeps the video.
    return (await updateClip(id, { status: "running" })) ?? mine;
  }
}
