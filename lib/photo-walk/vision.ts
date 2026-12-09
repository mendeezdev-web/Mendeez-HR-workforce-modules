import { API_URL, DEFAULT_MODEL, VERSION } from "@/lib/constants";
import type { VisionImage } from "@/lib/types";

export async function runVision(input: { system: string; prompt: string; images: VisionImage[]; maxTokens?: number }): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set");
  const content = [
    ...input.images.map((im) => ({ type: "image", source: { type: "base64", media_type: im.mediaType, data: im.data } })),
    { type: "text", text: input.prompt },
  ];
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": VERSION, "content-type": "application/json" },
    body: JSON.stringify({
      model: process.env.WALK_VISION_MODEL || DEFAULT_MODEL,
      max_tokens: input.maxTokens ?? 700,
      system: input.system,
      messages: [{ role: "user", content }],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`vision failed (${res.status})`);
  const body = (await res.json()) as { content?: { type: string; text?: string }[] };
  return (body.content || []).filter((b) => b.type === "text").map((b) => b.text || "").join("\n");
}
