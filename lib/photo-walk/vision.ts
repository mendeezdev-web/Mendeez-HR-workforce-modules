// The photo check: one call to Claude with today's picture, and the shop's reference picture when there is one.
// Server-only. The key is ANTHROPIC_API_KEY, the same as the rest of the app. WALK_VISION_MODEL overrides the model.
const API_URL = "https://api.anthropic.com/v1/messages";
const VERSION = "2023-06-01";
const DEFAULT_MODEL = "claude-sonnet-4-5";

export type VisionImage = { data: string; mediaType: "image/jpeg" };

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
