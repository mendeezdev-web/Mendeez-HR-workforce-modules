// Creative Studio: the AI work. Makes a new picture for a storyboard frame (same shot, Mendeez model, Mendeez outfit)
// and makes the pictures of a model for the Model Library. Server-only.
import { STUDIO_ASPECTS, STUDIO_MODEL_REFS, STUDIO_OUTFIT_HOST, STUDIO_PATH, STUDIO_QUALITIES } from "@/lib/constants";
import type { StudioFrameSettings, StudioProduct, StudioQuality, StudioTake } from "@/lib/types";
import { geminiImage, type GeminiImage } from "@/lib/api/gemini";
import { shopifyConfigured, shopifyGraph } from "@/lib/api/shopify";
import { getFile, putFile } from "@/lib/api/storage";
import {
  addModelImage,
  addTake,
  getFrame,
  getModel,
  recordGeneration,
  saveFrameSettings,
  StudioError,
  studioId,
  studioUsage,
} from "@/lib/records/studio";

function modelFor(quality: StudioQuality): string {
  return process.env[`STUDIO_IMAGE_MODEL_${quality.toUpperCase()}`]?.trim() || STUDIO_QUALITIES.find((q) => q.key === quality)!.model;
}

function ext(mediaType: string): string {
  return mediaType === "image/png" ? "png" : mediaType === "image/webp" ? "webp" : "jpg";
}

/** The shape the image model offers that is nearest to this picture. */
export function nearestAspect(width: number, height: number): string {
  if (!(width > 0 && height > 0)) return "9:16";
  const want = Math.log(width / height);
  let best: string = STUDIO_ASPECTS[0];
  let gap = Infinity;
  for (const a of STUDIO_ASPECTS) {
    const [w, h] = a.split(":").map(Number);
    const d = Math.abs(Math.log(w / h) - want);
    if (d < gap) {
      gap = d;
      best = a;
    }
  }
  return best;
}

async function stored(path: string): Promise<GeminiImage> {
  const file = await getFile(path);
  if (!file) throw new StudioError("A picture this needs is missing. Add it again.");
  return { mediaType: file.contentType, data: file.data.toString("base64") };
}

/** The outfit picture: a file the studio stored, or a product picture on Shopify's file host (nothing else is fetched). */
async function outfitImage(url: string): Promise<GeminiImage> {
  if (STUDIO_PATH.test(url)) return stored(url);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new StudioError("Pick the outfit again.");
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== STUDIO_OUTFIT_HOST) throw new StudioError("Pick the outfit again.");
  parsed.searchParams.set("width", "1400");
  const res = await fetch(parsed, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
  const type = (res.headers.get("content-type") || "").split(";")[0];
  if (!res.ok || !/^image\/(jpeg|png|webp)$/.test(type)) throw new StudioError("The product picture could not be read from Shopify.");
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > 12 * 1024 * 1024) throw new StudioError("That product picture is too large.");
  return { mediaType: type, data: bytes.toString("base64") };
}

async function underLimit() {
  const usage = await studioUsage();
  if (usage.used >= usage.limit) throw new StudioError(`This month's limit of ${usage.limit} AI pictures is used up.`);
}

/** What went wrong, in words for the person. */
export function studioProblem(e: unknown): string {
  if (e instanceof StudioError) return e.message;
  const code = e instanceof Error ? e.message : "";
  if (code === "missing-key") return "The AI key (GEMINI_API_KEY) is not set.";
  if (code === "blocked") return "The AI refused this picture. Change the words or the pictures and try again.";
  if (code === "no-image") return "The AI answered without a picture. Try again.";
  if (code === "gemini-429") return "The AI is busy or out of quota. Wait a minute and try again.";
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return "The AI took too long. Try again.";
  return "The picture could not be made. Try again.";
}

/**
 * A new picture for a frame. The settings are saved on the frame first, so the form keeps them even when the AI fails.
 * Pictures go to the AI in this order: the reference frame (when the frame has one), the model's pictures, the outfit.
 */
export async function generateTake(frameId: string, settings: StudioFrameSettings, quality: StudioQuality, by: string): Promise<StudioTake> {
  const frame = await getFrame(frameId);
  if (!frame) throw new StudioError("That frame is gone.");
  await saveFrameSettings(frameId, settings);
  const model = settings.model_id ? await getModel(settings.model_id) : null;
  if (settings.model_id && !model?.images.length) throw new StudioError("That model has no picture yet. Add one in Models.");
  // A frame without a reference: the AI composes the shot itself, so words alone are enough to start.
  const blank = !frame.ref_path;
  if (blank ? !model && !settings.outfit_url && !settings.background.trim() && !settings.direction.trim() : !model && !settings.outfit_url) {
    throw new StudioError(blank ? "Pick a model or an outfit, or describe the picture first." : "Pick a model or an outfit first.");
  }
  await underLimit();

  // Each picture is labelled with its job. Without that the AI tends to copy the face of whoever wears the garment
  // in the product photo instead of the chosen model.
  const images: GeminiImage[] = blank
    ? []
    : [{ ...(await stored(frame.ref_path)), label: `Image 1: SHOT REFERENCE. Use it only for composition, pose, framing and camera.${model ? " The person in it must not appear in the result." : ""}` }];
  const lines = [
    blank
      ? "Make a new photorealistic fashion photograph for a menswear brand's advert. Compose the shot yourself: choose the framing, camera angle and lighting a professional fashion photographer would use, with the outfit clearly visible."
      : "Image 1 is a reference frame from a fashion video. Make a new photorealistic picture of the same shot: keep its composition, framing, camera angle, lens feel and lighting.",
  ];
  let identity = "";
  if (model) {
    const refs = model.images.slice(0, STUDIO_MODEL_REFS);
    const first = images.length + 1;
    for (const p of refs) images.push({ ...(await stored(p)), label: `Image ${images.length + 1}: IDENTITY. This is the person who must appear in the result.` });
    const which = refs.length > 1 ? `images ${first} to ${images.length}` : `image ${first}`;
    identity = `Identity check before you finish: the face, hair colour, hair style, beard, skin tone and age in the result must match the IDENTITY ${refs.length > 1 ? "images" : "image"} (${which})${model.description ? `, described as: ${model.description.slice(0, 300)}` : ""}. Do not use the face, hair or age of any person shown in the garment image${blank ? "" : " or in the shot reference"}.`;
    lines.push(
      blank
        ? `The person in the picture is the one shown in ${which}: the same face, hair, skin tone, age and build. It must clearly be that same person.`
        : `Replace the person in image 1 with the person shown in ${which}: the same face, hair, skin tone, age and build. It must clearly be that same person.`,
    );
  } else {
    lines.push(blank ? "Show one adult male model who suits a Pakistani menswear brand." : "Keep the person from image 1 as they are.");
  }
  if (settings.outfit_url) {
    images.push({ ...(await outfitImage(settings.outfit_url)), label: `Image ${images.length + 1}: GARMENT ONLY. Copy the garment. Ignore whoever is wearing it: their face, hair, beard, age and body must not appear in the result.` });
    lines.push(
      `Dress the person in the garment shown in image ${images.length}${settings.outfit_title ? ` (${settings.outfit_title})` : ""}. Copy that garment exactly: its colour, print, embroidery, cut, length, collar, buttons and fabric. Do not add logos, text or details it does not have. Take only the garment from that image, not its person or background.${blank ? " Complete the rest of the outfit with plain pieces that suit it." : ""}`,
    );
  } else {
    lines.push(blank ? "Dress the person in plain smart-casual menswear with no logos, unless the direction says otherwise." : "Keep the clothes from image 1.");
  }
  if (blank) {
    lines.push(settings.background ? `The place: ${settings.background}. Light the person to fit it.` : "Choose a place that suits the outfit, such as a clean modern studio or an upscale city street.");
    lines.push(settings.direction ? `Pose and other direction: ${settings.direction}.` : "Choose a natural, confident pose.");
  } else {
    lines.push(
      settings.background
        ? `Change the background to: ${settings.background}. Light the person to fit it.`
        : "Keep the same kind of place and background as image 1.",
    );
    lines.push(settings.direction ? `Pose and other direction: ${settings.direction}.` : "Keep the pose of image 1, with a small natural difference.");
  }
  if (identity) lines.push(identity);
  lines.push("The result must look like a real photograph: natural skin, correct hands, real fabric folds. No text, caption, watermark or logo anywhere. Give one picture.");

  const picture = await geminiImage({
    model: modelFor(quality),
    prompt: lines.join("\n"),
    images,
    aspect: nearestAspect(frame.width, frame.height),
  });
  await recordGeneration(by, "take", quality);
  const path = `frames/${frame.project_id}/${frame.id}/take-${studioId()}.${ext(picture.mediaType)}`;
  await putFile(path, picture.data, picture.mediaType);
  return addTake({ frameId, path, modelName: model?.name ?? "", outfitTitle: settings.outfit_title, quality, by });
}

/**
 * A picture of a model for the library. With no picture yet it makes the face from the description; after that it
 * makes another view of the same person from the main picture.
 */
export async function generateModelImage(modelId: string, view: "portrait" | "full", quality: StudioQuality, by: string): Promise<string> {
  const model = await getModel(modelId);
  if (!model) throw new StudioError("That model is gone.");
  if (!model.images.length && !model.description) throw new StudioError("Describe the model first, or add a photo.");
  await underLimit();

  const images: GeminiImage[] = [];
  const framing =
    view === "full"
      ? "Full body, standing straight, arms relaxed, facing the camera, head to shoes in frame."
      : "Head and shoulders to the waist, facing the camera, neutral relaxed expression.";
  let prompt: string;
  if (model.images.length) {
    images.push(await stored(model.images[0]));
    prompt = `Image 1 shows a fashion model. Make a new photorealistic studio photo of exactly the same person: the same face, hair, skin tone, age and build. ${framing}`;
  } else {
    prompt = `A photorealistic studio photo of a fashion model for a Pakistani clothing brand. The model: ${model.description}. ${framing}`;
  }
  prompt +=
    " Plain fitted white t-shirt and plain dark trousers, so the clothes can be changed later. Plain light grey studio background, soft even light, sharp focus, natural skin texture. A real photograph, not an illustration. No text, watermark or logo.";

  const picture = await geminiImage({ model: modelFor(quality), prompt, images, aspect: view === "full" ? "2:3" : "3:4" });
  await recordGeneration(by, "model", quality);
  const path = `models/${model.id}/ai-${studioId()}.${ext(picture.mediaType)}`;
  await putFile(path, picture.data, picture.mediaType);
  await addModelImage(model.id, path);
  return path;
}

export function asQuality(v: unknown): StudioQuality {
  return v === "best" ? "best" : "fast";
}

/** Products on the website whose name or code matches, with their pictures, for the outfit picker. */
export async function searchProducts(term: string): Promise<StudioProduct[]> {
  const q = term.replace(/[^\p{L}\p{N} -]/gu, " ").trim().slice(0, 60);
  if (q.length < 2) return [];
  if (!shopifyConfigured()) throw new StudioError("The Shopify key is not set, so products cannot be searched. Upload the outfit photo instead.");
  const data = await shopifyGraph<{ products: { nodes: { title: string; images: { nodes: { url: string }[] } }[] } }>(
    `query($q: String!) { products(first: 12, query: $q) { nodes { title images(first: 8) { nodes { url } } } } }`,
    { q },
  );
  return (data.products?.nodes || [])
    .map((p) => ({ title: p.title, images: (p.images?.nodes || []).map((i) => i.url).filter((u) => u.startsWith(`https://${STUDIO_OUTFIT_HOST}/`)) }))
    .filter((p) => p.images.length > 0);
}
