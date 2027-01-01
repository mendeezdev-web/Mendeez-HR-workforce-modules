// Creative Studio: the AI work. Makes a new picture for a storyboard frame (same shot, Mendeez model, Mendeez outfit)
// and makes the pictures of a model for the Model Library. Server-only.
import { STUDIO_ASPECTS, STUDIO_DRAW_TIMEOUT_MS, STUDIO_DRIFT_MAX, STUDIO_MODEL_REFS, STUDIO_OUTFIT_HOST, STUDIO_PATH, STUDIO_QUALITIES, STUDIO_RETRY_BEFORE_MS } from "@/lib/constants";
import type { StudioFrameSettings, StudioProduct, StudioQuality, StudioTake } from "@/lib/types";
import { geminiImage, type GeminiImage } from "@/lib/api/gemini";
import { shopifyConfigured, shopifyGraph } from "@/lib/api/shopify";
import { getFile, putFile } from "@/lib/api/storage";
import { takePrompt, takeSteps } from "@/lib/services/studio-prompt";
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

/**
 * How far the top corners of a picture moved from the one it was made from: the average colour difference, 0 to 255.
 * The corners, because there a studio shot is all background, whatever garment changed. On the designer's own frames
 * a kept shot measured up to 3.6 and a shot the AI made up 5.3 or more. Null when it cannot be measured, or the two
 * have different shapes.
 */
export async function cornerDrift(from: Buffer, made: Buffer): Promise<number | null> {
  try {
    const { default: sharp } = await import("sharp");
    const [a, b] = await Promise.all([sharp(from).metadata(), sharp(made).metadata()]);
    if (Math.abs((a.width / a.height) / (b.width / b.height) - 1) > 0.05) return null;
    const [w, h, side, rows] = [90, 160, 14, 40];
    const [x, y] = await Promise.all([from, made].map((p) => sharp(p).resize(w, h, { fit: "fill" }).toColourspace("srgb").removeAlpha().raw().toBuffer()));
    let sum = 0;
    let n = 0;
    for (let i = 0; i < rows * w * 3; i++) {
      const col = Math.floor(i / 3) % w;
      if (col >= side && col < w - side) continue;
      sum += Math.abs(x[i] - y[i]);
      n++;
    }
    return sum / n;
  } catch {
    return null;
  }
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
 * A frame with a reference is edited, one change at a time (see takeSteps), and a result that left the reference is
 * made once more. So one new picture can take one to four AI pictures, and each of them counts to the monthly limit.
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

  const refs = model ? model.images.slice(0, STUDIO_MODEL_REFS) : [];
  const steps = takeSteps({
    blank,
    model: model ? { pictures: refs.length, description: model.description } : null,
    outfit: settings.outfit_url ? settings.outfit_title : null,
    background: settings.background.trim(),
    direction: settings.direction.trim(),
  });
  const [reference, garment, ...people] = await Promise.all([
    blank ? null : stored(frame.ref_path),
    settings.outfit_url ? outfitImage(settings.outfit_url) : null,
    ...refs.map((p) => stored(p)),
  ]);
  const aspect = nearestAspect(frame.width, frame.height);
  const startedAt = Date.now();

  let base: GeminiImage | null = reference;
  let picture: { data: Buffer; mediaType: string } | null = null;
  for (const step of steps) {
    const { prompt, labels } = takePrompt(step);
    const sent = [...(step.model ? people : []), step.outfit !== null ? garment : null, base].filter((p): p is GeminiImage => !!p);
    const images = sent.map((p, i) => ({ ...p, label: labels[i] }));
    const draw = async () => {
      const made = await geminiImage({ model: modelFor(quality), prompt, images, aspect, thinkHard: true, timeoutMs: STUDIO_DRAW_TIMEOUT_MS });
      await recordGeneration(by, "take", quality);
      return made;
    };
    let made = await draw();
    // Nothing in this step moves the background or the framing, so the corners of the picture must still match. When
    // they do not, the AI made a shot of its own: try once more and keep the closer one.
    if (base && !step.background && !step.direction) {
      const from = Buffer.from(base.data, "base64");
      const drift = await cornerDrift(from, made.data);
      if (drift !== null && drift > STUDIO_DRIFT_MAX && Date.now() - startedAt < STUDIO_RETRY_BEFORE_MS) {
        const again = await draw().catch(() => null);
        const next = again ? await cornerDrift(from, again.data) : null;
        if (again && next !== null && next < drift) made = again;
      }
    }
    picture = made;
    base = { mediaType: made.mediaType, data: made.data.toString("base64") };
  }
  if (!picture) throw new Error("no-image");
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
