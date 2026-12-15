// Higgsfield API over plain fetch: image-to-video with Seedance and Kling. Server-only.
// Key: HIGGSFIELD_API_KEY = "<key id>:<key secret>", made at console.higgsfield.ai. Pay-as-you-go balance.
// A request is asked for, then its status is read until it ends. Every call THROWS a VideoApiError on failure.
import { VideoApiError, type VideoJobState } from "@/lib/api/video-types";

const BASE = "https://api.higgsfield.ai";

function key() {
  return (process.env.HIGGSFIELD_API_KEY || "").trim();
}

export function higgsfieldConfigured() {
  return /^[^:\s]+:[^:\s]+$/.test(key());
}

function auth() {
  if (!higgsfieldConfigured()) throw new VideoApiError("The Higgsfield key (HIGGSFIELD_API_KEY) is not set, or is not in the form key-id:key-secret.");
  return { Authorization: `Key ${key()}` };
}

/** Higgsfield's reason for refusing a call, in words for the person. */
async function refused(res: Response): Promise<never> {
  let detail = "";
  try {
    const body = (await res.json()) as { detail?: unknown };
    const d = body.detail;
    detail = typeof d === "string" ? d : d && typeof d === "object" && "message" in d ? String((d as { message: unknown }).message) : "";
  } catch {
    detail = "";
  }
  if (res.status === 401) throw new VideoApiError("Higgsfield did not accept the key. Check HIGGSFIELD_API_KEY.");
  if (res.status === 403) throw new VideoApiError(/balance|fund|credit/i.test(detail) || !detail ? "The Higgsfield balance is empty, or the key is switched off. Top up in the Higgsfield console." : `Higgsfield refused: ${detail}`);
  if (res.status === 429) throw new VideoApiError("Higgsfield is busy. Wait a minute and try again.");
  if (res.status === 423 || res.status === 503) throw new VideoApiError("That video model is switched off at Higgsfield right now. Pick another model.");
  throw new VideoApiError(`Higgsfield refused the request (${res.status})${detail ? `: ${detail.slice(0, 200)}` : ""}.`);
}

/** Puts the first-frame picture where Higgsfield can read it and returns its address. */
async function uploadImage(bytes: Buffer, contentType: string): Promise<string> {
  const res = await fetch(`${BASE}/files/generate-upload-url`, {
    method: "POST",
    headers: { ...auth(), "Content-Type": "application/json" },
    body: JSON.stringify({ content_type: contentType }),
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) await refused(res);
  const slot = (await res.json()) as { public_url?: string; upload_url?: string; upload_headers?: Record<string, string> };
  if (!slot.public_url || !slot.upload_url) throw new VideoApiError("Higgsfield did not give a place to upload the picture.");
  // The upload address is signed: the API key is not sent to it.
  const put = await fetch(slot.upload_url, {
    method: "PUT",
    headers: slot.upload_headers || { "Content-Type": contentType },
    body: new Uint8Array(bytes),
    cache: "no-store",
    signal: AbortSignal.timeout(60_000),
  });
  if (!put.ok) throw new VideoApiError(`The picture could not be sent to Higgsfield (${put.status}).`);
  return slot.public_url;
}

function body(endpoint: string, input: { imageUrl: string; prompt: string; seconds: number; resolution: string }) {
  const base = { image_url: input.imageUrl, prompt: input.prompt, duration: input.seconds, resolution: input.resolution };
  // Seedance makes sound unless told not to; the sound is added in the edit. Kling Turbo has no sound field.
  return endpoint.startsWith("bytedance/") ? { ...base, generate_audio: false } : base;
}

/** What Higgsfield expects this clip to cost in US dollars, or null when it gives no estimate. */
async function estimate(endpoint: string, payload: object): Promise<number | null> {
  try {
    const res = await fetch(`${BASE}/estimate/${endpoint}`, {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    const usd = Number(((await res.json()) as { usd?: unknown }).usd);
    return Number.isFinite(usd) && usd >= 0 ? usd : null;
  } catch {
    return null;
  }
}

/**
 * Sends the picture and gets Higgsfield's price for the clip, without asking for the clip yet.
 * `submit` then asks for it. Split in two so the monthly limit can be checked against the real price.
 */
export async function higgsfieldPrepare(endpoint: string, input: { image: Buffer; contentType: string; prompt: string; seconds: number; resolution: string }) {
  const imageUrl = await uploadImage(input.image, input.contentType);
  const payload = body(endpoint, { imageUrl, prompt: input.prompt, seconds: input.seconds, resolution: input.resolution });
  return {
    usd: await estimate(endpoint, payload),
    submit: async (idempotencyKey: string): Promise<{ requestId: string; statusUrl: string }> => {
      const res = await fetch(`${BASE}/${endpoint}`, {
        method: "POST",
        headers: { ...auth(), "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(payload),
        cache: "no-store",
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) await refused(res);
      const made = (await res.json()) as { request_id?: string; status_url?: string };
      if (!made.request_id) throw new VideoApiError("Higgsfield did not start the clip.");
      return { requestId: made.request_id, statusUrl: `${BASE}/requests/${encodeURIComponent(made.request_id)}/status` };
    },
  };
}

export async function higgsfieldStatus(requestId: string): Promise<VideoJobState> {
  const res = await fetch(`${BASE}/requests/${encodeURIComponent(requestId)}/status`, { headers: auth(), cache: "no-store", signal: AbortSignal.timeout(30_000) });
  if (!res.ok) await refused(res);
  const job = (await res.json()) as { status?: string; video?: { url?: string }; error?: unknown };
  if (job.status === "completed") {
    if (!job.video?.url) return { state: "failed", error: "Higgsfield finished without a video." };
    return { state: "done", videoUrl: job.video.url };
  }
  if (job.status === "nsfw") return { state: "failed", error: "The video service refused this picture or these words as unsafe. Change them and try again." };
  if (job.status === "failed") return { state: "failed", error: typeof job.error === "string" && job.error ? job.error.slice(0, 300) : "The video service could not make this clip." };
  if (job.status === "canceled") return { state: "failed", error: "The clip was cancelled." };
  return { state: job.status === "in_progress" ? "running" : "queued" };
}
