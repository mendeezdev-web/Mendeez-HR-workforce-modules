// Browser helpers for the Creative Studio screens: shrink a picture to JPEG, send it, and the address of a stored one.
import { QUALITY, STUDIO_MAX_SIDE } from "@/lib/constants";

export function fileUrl(path: string, downloadAs?: string) {
  return `/api/creative/file?p=${encodeURIComponent(path)}${downloadAs ? `&dl=${encodeURIComponent(downloadAs)}` : ""}`;
}

/** An outfit is either a product picture on Shopify or a file the studio stored. */
export function outfitSrc(url: string) {
  return url.startsWith("https://") ? url : fileUrl(url);
}

export type Jpeg = { blob: Blob; width: number; height: number };

/** A picture file, or the frame a video is showing now, as a JPEG no longer than `maxSide` on its longer side. */
export async function toJpeg(source: File | HTMLVideoElement, maxSide = STUDIO_MAX_SIDE, quality = QUALITY): Promise<Jpeg> {
  const video = source instanceof HTMLVideoElement ? source : null;
  const bitmap = video ? null : await createImageBitmap(source as File);
  const w = video ? video.videoWidth : bitmap!.width;
  const h = video ? video.videoHeight : bitmap!.height;
  if (!w || !h) throw new Error("no picture");
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.drawImage(video ?? bitmap!, 0, 0, canvas.width, canvas.height);
  bitmap?.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new Error("encode failed");
  return { blob, width: canvas.width, height: canvas.height };
}

type Answer = { ok?: boolean; error?: string; path?: string; id?: string };

/** Sends a JPEG to /api/creative/upload. Returns the answer, or throws with words for the person. */
export async function upload(query: string, jpeg: Blob): Promise<Answer> {
  const res = await fetch(`/api/creative/upload?${query}`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: jpeg, credentials: "same-origin" });
  const body = (await res.json().catch(() => ({}))) as Answer;
  if (!res.ok || !body.ok) throw new Error(body.error || "The picture could not be saved. Try again.");
  return body;
}

/** Asks /api/creative/generate for one AI picture. Throws with words for the person. */
export async function generate(body: Record<string, unknown>): Promise<void> {
  const res = await fetch("/api/creative/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
  const answer = (await res.json().catch(() => ({}))) as Answer;
  if (!res.ok || !answer.ok) throw new Error(answer.error || "The picture could not be made. Try again.");
}
