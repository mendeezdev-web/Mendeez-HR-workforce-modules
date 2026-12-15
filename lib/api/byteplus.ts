// BytePlus ModelArk over plain fetch: Seedance image-to-video straight from ByteDance. Server-only.
// Key: ARK_API_KEY, made in the ModelArk console (API keys). ARK_BASE_URL overrides the region (default Asia).
// A task is created, then read until it ends. Every call THROWS a VideoApiError on failure.
import { VideoApiError, type VideoJobState } from "@/lib/api/video-types";

function base() {
  return (process.env.ARK_BASE_URL || "https://ark.ap-southeast.bytepluses.com/api/v3").trim().replace(/\/$/, "");
}

function key() {
  return (process.env.ARK_API_KEY || "").trim();
}

export function byteplusConfigured() {
  return Boolean(key());
}

function auth() {
  if (!key()) throw new VideoApiError("The BytePlus key (ARK_API_KEY) is not set.");
  return { Authorization: `Bearer ${key()}` };
}

async function refused(res: Response): Promise<never> {
  let code = "";
  let message = "";
  try {
    const body = (await res.json()) as { error?: { code?: string; message?: string } };
    code = body.error?.code || "";
    message = body.error?.message || "";
  } catch {
    message = "";
  }
  if (res.status === 401) throw new VideoApiError("BytePlus did not accept the key. Check ARK_API_KEY.");
  if (res.status === 429) throw new VideoApiError("BytePlus is busy. Wait a minute and try again.");
  if (/face|human|portrait/i.test(message)) throw new VideoApiError("Seedance direct refused the picture because it shows a realistic face. Use a Higgsfield model for this frame.");
  if (/NotOpen|not activated|AccessDenied|balance|Overdue|Arrear/i.test(code + " " + message)) throw new VideoApiError("Seedance is not switched on for this BytePlus account, or its balance is too low. Check the ModelArk console.");
  throw new VideoApiError(`BytePlus refused the request (${res.status})${message ? `: ${message.slice(0, 200)}` : ""}.`);
}

export async function byteplusSubmit(model: string, input: { image: Buffer; contentType: string; prompt: string; seconds: number; resolution: string }): Promise<{ requestId: string }> {
  const res = await fetch(`${base()}/contents/generations/tasks`, {
    method: "POST",
    headers: { ...auth(), "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      content: [
        { type: "text", text: input.prompt },
        { type: "image_url", image_url: { url: `data:${input.contentType};base64,${input.image.toString("base64")}` }, role: "first_frame" },
      ],
      // The clip keeps the shape of the first frame. Sound is added in the edit.
      ratio: "adaptive",
      duration: input.seconds,
      resolution: input.resolution,
      generate_audio: false,
      watermark: false,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) await refused(res);
  const made = (await res.json()) as { id?: string };
  if (!made.id) throw new VideoApiError("BytePlus did not start the clip.");
  return { requestId: made.id };
}

export async function byteplusStatus(requestId: string): Promise<VideoJobState> {
  const res = await fetch(`${base()}/contents/generations/tasks/${encodeURIComponent(requestId)}`, { headers: auth(), cache: "no-store", signal: AbortSignal.timeout(30_000) });
  if (!res.ok) await refused(res);
  const task = (await res.json()) as { status?: string; content?: { video_url?: string }; error?: { message?: string } | null };
  if (task.status === "succeeded") {
    if (!task.content?.video_url) return { state: "failed", error: "BytePlus finished without a video." };
    return { state: "done", videoUrl: task.content.video_url };
  }
  if (task.status === "failed") {
    const why = task.error?.message || "";
    return { state: "failed", error: /face|human/i.test(why) ? "Seedance direct refused the picture because it shows a realistic face. Use a Higgsfield model for this frame." : why.slice(0, 300) || "The video service could not make this clip." };
  }
  if (task.status === "cancelled" || task.status === "expired") return { state: "failed", error: "The clip was cancelled or ran out of time at the video service." };
  return { state: task.status === "running" ? "running" : "queued" };
}
