// Creative Studio records: models, video projects, storyboard frames and the AI pictures ("takes") made for them.
// Server-only. Tables come from scripts/sql/creative-studio.sql; the pictures are files (lib/api/storage.ts).
// Never holds cost, margin or sales.
import {
  STUDIO_CLIPS,
  STUDIO_FRAMES,
  STUDIO_FRAMES_MAX,
  STUDIO_GENERATIONS,
  STUDIO_MODEL_IMAGES_MAX,
  STUDIO_MODELS,
  STUDIO_MONTHLY_LIMIT,
  STUDIO_PROJECTS,
  STUDIO_TAKES,
  STUDIO_VIDEO_MONTHLY_USD,
} from "@/lib/constants";
import type { StudioClip, StudioFrame, StudioFrameSettings, StudioModel, StudioProject, StudioQuality, StudioTake, StudioUsage } from "@/lib/types";
import { randomBytes } from "node:crypto";
import { dbDelete, dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { removeFiles } from "@/lib/api/storage";

/** A problem the person can fix; the message is shown as it is. */
export class StudioError extends Error {}

type ModelRow = Omit<StudioModel, "images"> & { images: unknown; archived: boolean };
type FrameRow = Omit<StudioFrame, "takes">;

export function studioId(): string {
  return Date.now().toString(36) + randomBytes(3).toString("hex");
}

function toModel(r: ModelRow): StudioModel {
  const images = Array.isArray(r.images) ? r.images.filter((p): p is string => typeof p === "string") : [];
  return { id: r.id, name: r.name, description: r.description, images, created_by: r.created_by, created_at: r.created_at };
}

// ---- models ----

export async function listModels(): Promise<StudioModel[]> {
  const rows = await dbSelect<ModelRow>(STUDIO_MODELS, "select=*&archived=is.false&order=created_at.asc");
  return rows.map(toModel);
}

export async function getModel(id: string): Promise<StudioModel | null> {
  const rows = await dbSelect<ModelRow>(STUDIO_MODELS, `select=*&id=${eq(id)}&limit=1`);
  return rows[0] ? toModel(rows[0]) : null;
}

export async function addModel(name: string, description: string, by: string): Promise<string> {
  const clean = name.trim().slice(0, 60);
  if (!clean) throw new StudioError("Give the model a name.");
  const id = studioId();
  await dbInsert(STUDIO_MODELS, [{ id, name: clean, description: description.trim().slice(0, 600), images: [], created_by: by }]);
  return id;
}

export async function addModelImage(id: string, path: string): Promise<void> {
  const model = await getModel(id);
  if (!model) throw new StudioError("That model is gone.");
  if (model.images.length >= STUDIO_MODEL_IMAGES_MAX) throw new StudioError(`A model keeps at most ${STUDIO_MODEL_IMAGES_MAX} pictures. Remove one first.`);
  await dbUpdate(STUDIO_MODELS, `id=${eq(id)}`, { images: [...model.images, path] });
}

/** Removes one picture, or with `first` moves it to the front so it becomes the main picture. */
export async function changeModelImage(id: string, path: string, what: "remove" | "first"): Promise<void> {
  const model = await getModel(id);
  if (!model || !model.images.includes(path)) throw new StudioError("That picture is gone.");
  const rest = model.images.filter((p) => p !== path);
  await dbUpdate(STUDIO_MODELS, `id=${eq(id)}`, { images: what === "first" ? [path, ...rest] : rest });
  if (what === "remove") await removeFiles([path]);
}

/** Hides the model from the library. Its pictures stay, because finished frames were made from them. */
export async function archiveModel(id: string): Promise<void> {
  await dbUpdate(STUDIO_MODELS, `id=${eq(id)}`, { archived: true });
}

// ---- projects ----

export async function listProjects(): Promise<(StudioProject & { frames: number; cover: string | null })[]> {
  const projects = await dbSelect<StudioProject>(STUDIO_PROJECTS, "select=id,title,note,created_by,created_at&archived=is.false&order=created_at.desc");
  if (!projects.length) return [];
  const frames = await dbSelect<{ project_id: string; ref_path: string }>(STUDIO_FRAMES, "select=project_id,ref_path&order=position.asc");
  return projects.map((p) => {
    const own = frames.filter((f) => f.project_id === p.id);
    return { ...p, frames: own.length, cover: own.find((f) => f.ref_path)?.ref_path ?? null };
  });
}

export async function getProject(id: string): Promise<StudioProject | null> {
  const rows = await dbSelect<StudioProject>(STUDIO_PROJECTS, `select=id,title,note,created_by,created_at&id=${eq(id)}&archived=is.false&limit=1`);
  return rows[0] ?? null;
}

export async function addProject(title: string, note: string, by: string): Promise<string> {
  const clean = title.trim().slice(0, 120);
  if (!clean) throw new StudioError("Give the video a name.");
  const id = studioId();
  await dbInsert(STUDIO_PROJECTS, [{ id, title: clean, note: note.trim().slice(0, 500), created_by: by }]);
  return id;
}

export async function archiveProject(id: string): Promise<void> {
  await dbUpdate(STUDIO_PROJECTS, `id=${eq(id)}`, { archived: true });
}

// ---- frames and takes ----

export async function listFrames(projectId: string): Promise<StudioFrame[]> {
  const frames = await dbSelect<FrameRow>(STUDIO_FRAMES, `select=*&project_id=${eq(projectId)}&order=position.asc,created_at.asc`);
  if (!frames.length) return [];
  const ids = frames.map((f) => f.id).join(",");
  const takes = await dbSelect<StudioTake>(STUDIO_TAKES, `select=*&frame_id=in.(${ids})&order=created_at.asc`);
  return frames.map((f) => ({ ...f, takes: takes.filter((t) => t.frame_id === f.id) }));
}

export async function getFrame(id: string): Promise<FrameRow | null> {
  const rows = await dbSelect<FrameRow>(STUDIO_FRAMES, `select=*&id=${eq(id)}&limit=1`);
  return rows[0] ?? null;
}

export async function addFrame(input: { id: string; projectId: string; refPath: string; width: number; height: number; by: string }): Promise<void> {
  const existing = await dbSelect<{ position: number }>(STUDIO_FRAMES, `select=position&project_id=${eq(input.projectId)}&order=position.desc`);
  if (existing.length >= STUDIO_FRAMES_MAX) throw new StudioError(`A video keeps at most ${STUDIO_FRAMES_MAX} frames.`);
  await dbInsert(STUDIO_FRAMES, [
    {
      id: input.id,
      project_id: input.projectId,
      position: (existing[0]?.position ?? 0) + 1,
      ref_path: input.refPath,
      width: input.width,
      height: input.height,
      created_by: input.by,
    },
  ]);
}

function cleanSettings(s: StudioFrameSettings): StudioFrameSettings {
  return {
    model_id: s.model_id || null,
    outfit_url: s.outfit_url.slice(0, 600),
    outfit_title: s.outfit_title.trim().slice(0, 200),
    direction: s.direction.trim().slice(0, 600),
    background: s.background.trim().slice(0, 300),
  };
}

export async function saveFrameSettings(id: string, settings: StudioFrameSettings): Promise<void> {
  const rows = await dbUpdate<FrameRow>(STUDIO_FRAMES, `id=${eq(id)}`, cleanSettings(settings));
  if (!rows.length) throw new StudioError("That frame is gone.");
}

/** Gives every frame of the project this model and outfit. */
export async function copySettingsToAll(projectId: string, settings: Pick<StudioFrameSettings, "model_id" | "outfit_url" | "outfit_title">): Promise<void> {
  const clean = cleanSettings({ ...settings, direction: "", background: "" });
  await dbUpdate(STUDIO_FRAMES, `project_id=${eq(projectId)}`, { model_id: clean.model_id, outfit_url: clean.outfit_url, outfit_title: clean.outfit_title });
}

/** Swaps the frame with the one before or after it. */
export async function moveFrame(id: string, dir: "up" | "down"): Promise<void> {
  const frame = await getFrame(id);
  if (!frame) return;
  const all = await dbSelect<{ id: string; position: number }>(STUDIO_FRAMES, `select=id,position&project_id=${eq(frame.project_id)}&order=position.asc,created_at.asc`);
  const at = all.findIndex((f) => f.id === id);
  const to = dir === "up" ? at - 1 : at + 1;
  if (at < 0 || to < 0 || to >= all.length) return;
  // Both rows are numbered from their place in the list, so equal positions left by an old save cannot keep them stuck.
  await dbUpdate(STUDIO_FRAMES, `id=${eq(id)}`, { position: to + 1 });
  await dbUpdate(STUDIO_FRAMES, `id=${eq(all[to].id)}`, { position: at + 1 });
}

export async function removeFrame(id: string): Promise<void> {
  const frame = await getFrame(id);
  if (!frame) return;
  const takes = await dbSelect<{ path: string }>(STUDIO_TAKES, `select=path&frame_id=${eq(id)}`);
  // The clips table may not be set up yet; a frame can still be deleted then.
  const clips = await dbSelect<{ path: string }>(STUDIO_CLIPS, `select=path&frame_id=${eq(id)}`).catch(() => []);
  await dbDelete(STUDIO_FRAMES, `id=${eq(id)}`);
  // An uploaded outfit photo may have been copied to other frames: it is deleted only with its last frame.
  let own: string[] = [];
  if (frame.outfit_url.startsWith("frames/")) {
    const others = await dbSelect<{ id: string }>(STUDIO_FRAMES, `select=id&outfit_url=${eq(frame.outfit_url)}&limit=1`);
    if (!others.length) own = [frame.outfit_url];
  }
  // A frame made without a reference has no reference file.
  await removeFiles([frame.ref_path, ...own, ...takes.map((t) => t.path), ...clips.map((c) => c.path)].filter(Boolean));
}

export async function addTake(input: { frameId: string; path: string; modelName: string; outfitTitle: string; quality: StudioQuality; by: string }): Promise<StudioTake> {
  const rows = await dbInsert<StudioTake>(STUDIO_TAKES, [
    { id: studioId(), frame_id: input.frameId, path: input.path, model_name: input.modelName, outfit_title: input.outfitTitle, quality: input.quality, created_by: input.by },
  ]);
  // The newest picture becomes the chosen one; the person can pick an older one again.
  await dbUpdate(STUDIO_FRAMES, `id=${eq(input.frameId)}`, { chosen_take: rows[0].id });
  return rows[0];
}

export async function chooseTake(frameId: string, takeId: string): Promise<void> {
  const rows = await dbSelect<{ id: string }>(STUDIO_TAKES, `select=id&id=${eq(takeId)}&frame_id=${eq(frameId)}&limit=1`);
  if (!rows.length) throw new StudioError("That picture is gone.");
  await dbUpdate(STUDIO_FRAMES, `id=${eq(frameId)}`, { chosen_take: takeId });
}

export async function removeTake(takeId: string): Promise<void> {
  const rows = await dbSelect<StudioTake>(STUDIO_TAKES, `select=*&id=${eq(takeId)}&limit=1`);
  const take = rows[0];
  if (!take) return;
  await dbDelete(STUDIO_TAKES, `id=${eq(takeId)}`);
  const frame = await getFrame(take.frame_id);
  if (frame?.chosen_take === takeId) {
    const left = await dbSelect<{ id: string }>(STUDIO_TAKES, `select=id&frame_id=${eq(take.frame_id)}&order=created_at.desc&limit=1`);
    await dbUpdate(STUDIO_FRAMES, `id=${eq(take.frame_id)}`, { chosen_take: left[0]?.id ?? null });
  }
  await removeFiles([take.path]);
}

// ---- the monthly limit ----

export function studioLimit(): number {
  const n = Number(process.env.STUDIO_MONTHLY_LIMIT);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : STUDIO_MONTHLY_LIMIT;
}

/** AI pictures asked for since the first of this month, Pakistan time. */
export async function studioUsage(): Promise<StudioUsage> {
  const pkt = new Date(Date.now() + 5 * 3600 * 1000);
  const start = new Date(Date.UTC(pkt.getUTCFullYear(), pkt.getUTCMonth(), 1) - 5 * 3600 * 1000).toISOString();
  const rows = await dbSelect<{ id: number }>(STUDIO_GENERATIONS, `select=id&at=gte.${encodeURIComponent(start)}&order=id.asc`);
  return { used: rows.length, limit: studioLimit() };
}

export async function recordGeneration(by: string, kind: "take" | "model", quality: StudioQuality): Promise<void> {
  await dbInsert(STUDIO_GENERATIONS, [{ by_email: by, kind, quality }]);
}

// ---- video clips ----

function monthStart(): string {
  const pkt = new Date(Date.now() + 5 * 3600 * 1000);
  return new Date(Date.UTC(pkt.getUTCFullYear(), pkt.getUTCMonth(), 1) - 5 * 3600 * 1000).toISOString();
}

function toClip(r: StudioClip): StudioClip {
  return { ...r, cost_usd: Number(r.cost_usd) || 0 };
}

export async function listClips(projectId: string): Promise<StudioClip[]> {
  const rows = await dbSelect<StudioClip>(STUDIO_CLIPS, `select=*&project_id=${eq(projectId)}&order=created_at.asc`);
  return rows.map(toClip);
}

export async function getClip(id: string): Promise<StudioClip | null> {
  const rows = await dbSelect<StudioClip>(STUDIO_CLIPS, `select=*&id=${eq(id)}&limit=1`);
  return rows[0] ? toClip(rows[0]) : null;
}

export async function addClip(row: Omit<StudioClip, "created_at" | "updated_at" | "status" | "error" | "path">): Promise<StudioClip> {
  const rows = await dbInsert<StudioClip>(STUDIO_CLIPS, [{ ...row, prompt: row.prompt.slice(0, 2000) }]);
  return toClip(rows[0]);
}

/**
 * Changes a clip and returns it, or null when no row matched. `onlyIf` is an extra PostgREST filter (for example
 * `status=in.(queued,running)`), so two checks running at once cannot both take the same step.
 */
export async function updateClip(id: string, values: Partial<StudioClip>, onlyIf = ""): Promise<StudioClip | null> {
  const rows = await dbUpdate<StudioClip>(STUDIO_CLIPS, `id=${eq(id)}${onlyIf ? `&${onlyIf}` : ""}`, { ...values, updated_at: new Date().toISOString() });
  return rows[0] ? toClip(rows[0]) : null;
}

export async function removeClip(id: string): Promise<void> {
  const clip = await getClip(id);
  if (!clip) return;
  await dbDelete(STUDIO_CLIPS, `id=${eq(id)}`);
  if (clip.path) await removeFiles([clip.path]);
}

export function videoLimitUsd(): number {
  const n = Number(process.env.STUDIO_VIDEO_MONTHLY_USD);
  return Number.isFinite(n) && n > 0 ? n : STUDIO_VIDEO_MONTHLY_USD;
}

/** Expected cost of the clips asked for since the first of this month (Pakistan time). Failed clips are not charged, so not counted. */
export async function videoSpentUsd(): Promise<number> {
  const rows = await dbSelect<{ cost_usd: number }>(STUDIO_CLIPS, `select=cost_usd&created_at=gte.${encodeURIComponent(monthStart())}&status=neq.failed&order=created_at.asc`);
  return Math.round(rows.reduce((sum, r) => sum + (Number(r.cost_usd) || 0), 0) * 100) / 100;
}
