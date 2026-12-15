"use server";

import { STUDIO_BLANK_SHAPES, STUDIO_ID, STUDIO_OUTFIT_HOST, STUDIO_PATH } from "@/lib/constants";
import type { StudioFrameSettings, StudioProduct } from "@/lib/types";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import {
  addFrame,
  addModel,
  addProject,
  archiveModel,
  archiveProject,
  changeModelImage,
  chooseTake,
  copySettingsToAll,
  getFrame,
  getProject,
  moveFrame,
  removeClip,
  removeFrame,
  removeTake,
  saveFrameSettings,
  StudioError,
  studioId,
} from "@/lib/records/studio";
import { removeAd, removeFrameAds } from "@/lib/records/studio-ads";
import { searchProducts } from "@/lib/services/studio";

type Done = { ok: true } | { ok: false; error: string };

function problem(e: unknown): Done {
  return { ok: false, error: e instanceof StudioError ? e.message : "That could not be saved. Try again." };
}

function id(v: unknown): string {
  const s = String(v || "");
  if (!STUDIO_ID.test(s)) throw new StudioError("Bad request.");
  return s;
}

// ---- forms on the list pages ----

export async function createProject(formData: FormData) {
  const email = await requireModule("creative");
  let made = "";
  try {
    made = await addProject(String(formData.get("title") || ""), String(formData.get("note") || ""), email);
  } catch {
    redirect("/creative/studio?e=1");
  }
  redirect(`/creative/studio/${made}`);
}

export async function deleteProject(formData: FormData) {
  await requireModule("creative");
  const project = String(formData.get("id") || "");
  if (STUDIO_ID.test(project)) await archiveProject(project);
  redirect("/creative/studio");
}

export async function createModel(formData: FormData) {
  const email = await requireModule("creative");
  try {
    await addModel(String(formData.get("name") || ""), String(formData.get("description") || ""), email);
  } catch {
    redirect("/creative/models?e=1");
  }
  redirect("/creative/models");
}

// ---- called from the studio screens ----

export async function modelAction(modelId: string, what: "archive" | "remove-image" | "main-image", path = ""): Promise<Done> {
  await requireModule("creative");
  try {
    const model = id(modelId);
    if (what === "archive") await archiveModel(model);
    else {
      if (!STUDIO_PATH.test(path)) throw new StudioError("Bad request.");
      await changeModelImage(model, path, what === "main-image" ? "first" : "remove");
    }
    revalidatePath("/creative/models");
    return { ok: true };
  } catch (e) {
    return problem(e);
  }
}

export async function frameAction(frameId: string, what: "up" | "down" | "remove" | "choose" | "remove-take", arg = ""): Promise<Done> {
  const email = await requireModule("creative");
  try {
    const frame = id(frameId);
    if (what === "up" || what === "down") await moveFrame(frame, what);
    else if (what === "remove") {
      await removeFrame(frame);
      // The frame is gone either way; a saved ad left behind only costs a little storage.
      await removeFrameAds(frame, email).catch(() => undefined);
    }
    else if (what === "choose") await chooseTake(frame, id(arg));
    else await removeTake(id(arg));
    return { ok: true };
  } catch (e) {
    return problem(e);
  }
}

/** Adds a frame with no reference picture: the AI composes the shot from the model, outfit and words. */
export async function addBlankFrame(projectId: string, shape: string): Promise<Done> {
  const email = await requireModule("creative");
  try {
    const project = await getProject(id(projectId));
    if (!project) throw new StudioError("That ad is gone.");
    const picked = STUDIO_BLANK_SHAPES.find((s) => s.key === shape) ?? STUDIO_BLANK_SHAPES[0];
    await addFrame({ id: studioId(), projectId: project.id, refPath: "", width: picked.width, height: picked.height, by: email });
    return { ok: true };
  } catch (e) {
    return problem(e);
  }
}

function cleanSettings(s: StudioFrameSettings): StudioFrameSettings {
  const model = s.model_id ? id(s.model_id) : null;
  const outfit = String(s.outfit_url || "");
  if (outfit && !STUDIO_PATH.test(outfit) && !outfit.startsWith(`https://${STUDIO_OUTFIT_HOST}/`)) throw new StudioError("Pick the outfit again.");
  return { model_id: model, outfit_url: outfit, outfit_title: String(s.outfit_title || ""), direction: String(s.direction || ""), background: String(s.background || "") };
}

/** Keeps what the person picked for a frame. With `all`, the model and outfit are also given to every other frame of the video. */
export async function saveFrame(frameId: string, settings: StudioFrameSettings, all = false): Promise<Done> {
  await requireModule("creative");
  try {
    const frame = id(frameId);
    const clean = cleanSettings(settings);
    await saveFrameSettings(frame, clean);
    if (all) {
      const row = await getFrame(frame);
      if (row) await copySettingsToAll(row.project_id, clean);
    }
    return { ok: true };
  } catch (e) {
    return problem(e);
  }
}

/** Deletes a saved photo ad and its file. */
export async function adAction(adId: string, what: "remove"): Promise<Done> {
  const email = await requireModule("creative");
  try {
    if (what === "remove") await removeAd(id(adId), email);
    return { ok: true };
  } catch (e) {
    return problem(e);
  }
}

/** Deletes a finished or failed clip and its video file. */
export async function clipAction(clipId: string, what: "remove"): Promise<Done> {
  await requireModule("creative");
  try {
    if (what === "remove") await removeClip(id(clipId));
    return { ok: true };
  } catch (e) {
    return problem(e);
  }
}

export async function findProducts(term: string): Promise<{ ok: true; products: StudioProduct[] } | { ok: false; error: string }> {
  await requireModule("creative");
  try {
    return { ok: true, products: await searchProducts(String(term || "")) };
  } catch (e) {
    return { ok: false, error: e instanceof StudioError ? e.message : "Shopify did not answer. Try again." };
  }
}
