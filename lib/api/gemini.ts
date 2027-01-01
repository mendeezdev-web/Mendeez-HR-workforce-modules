// Google Gemini over plain fetch (no SDK): the one AI service the dashboard uses. Briefs, the strategist, the
// department assistants, the product checker and the photo-walk picture check all go through generate() here.
// Models are the "latest" aliases, so they follow Google's current model without a code change; GEMINI_MODEL,
// CHECKER_MODEL and WALK_VISION_MODEL override them.

const BASE = "https://generativelanguage.googleapis.com/v1beta/models/";

/** Everyday text and pictures. */
export const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-flash-latest";
/** The stronger model, for the product checker. */
export const GEMINI_PRO_MODEL = "gemini-pro-latest";

// These models think before they answer, and the thinking is counted inside the output limit. Without room for it a
// short limit comes back empty, so every request gets this much on top of what the answer itself may use.
const THINKING_ROOM = 4096;

/** `label` is a line of text placed right before the picture, saying what the picture is for. */
export type GeminiImage = { mediaType: string; data: string; label?: string };

type Reply = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { message?: string };
};

export function geminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

/**
 * One request, the answer text back. Throws "missing-key", "gemini-<http status>", "blocked" (Google's safety filter
 * stopped it) or "empty-answer".
 */
export async function geminiGenerate(input: {
  system: string;
  user: string;
  images?: GeminiImage[];
  maxTokens?: number;
  model?: string;
  json?: boolean;
  timeoutMs?: number;
}): Promise<string> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new Error("missing-key");
  const parts = [
    ...(input.images || []).map((im) => ({ inlineData: { mimeType: im.mediaType, data: im.data } })),
    { text: input.user },
  ];
  const resp = await fetch(`${BASE}${input.model || GEMINI_MODEL}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: input.system }] },
      contents: [{ role: "user", parts }],
      generationConfig: {
        maxOutputTokens: (input.maxTokens ?? 700) + THINKING_ROOM,
        ...(input.json ? { responseMimeType: "application/json" } : {}),
      },
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(input.timeoutMs ?? 90_000),
  });
  if (!resp.ok) throw new Error("gemini-" + resp.status);
  const body = (await resp.json()) as Reply;
  const first = body.candidates?.[0];
  if (body.promptFeedback?.blockReason || first?.finishReason === "SAFETY" || first?.finishReason === "PROHIBITED_CONTENT") throw new Error("blocked");
  const answer = (first?.content?.parts || [])
    .filter((p) => !p.thought)
    .map((p) => p.text || "")
    .join("")
    .trim();
  if (!answer) throw new Error("empty-answer");
  return answer;
}

export function geminiText(system: string, user: string, maxTokens = 700) {
  return geminiGenerate({ system, user, maxTokens });
}

type ImageReply = {
  candidates?: { content?: { parts?: { text?: string; inlineData?: { mimeType?: string; data?: string } }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
};

/**
 * One picture made by an image model, from words and (optionally) pictures to follow. The pictures are sent before the
 * words, in the order given, so the prompt can call them "image 1", "image 2". Throws "missing-key",
 * "gemini-<http status>", "blocked" (Google's safety filter stopped it) or "no-image" (the model answered without one).
 */
export async function geminiImage(input: {
  model: string;
  prompt: string;
  images?: GeminiImage[];
  /** e.g. "9:16". Left out, the model picks the shape. */
  aspect?: string;
  /** Think longer before drawing. The fast image model thinks very little unless asked. */
  thinkHard?: boolean;
  timeoutMs?: number;
}): Promise<{ data: Buffer; mediaType: string }> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new Error("missing-key");
  const parts = [
    ...(input.images || []).flatMap((im) => [...(im.label ? [{ text: im.label }] : []), { inlineData: { mimeType: im.mediaType, data: im.data } }]),
    { text: input.prompt },
  ];
  const resp = await fetch(`${BASE}${input.model}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: {
        responseModalities: ["IMAGE"],
        ...(input.aspect ? { imageConfig: { aspectRatio: input.aspect } } : {}),
        ...(input.thinkHard ? { thinkingConfig: { thinkingLevel: "HIGH" } } : {}),
      },
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(input.timeoutMs ?? 240_000),
  });
  if (!resp.ok) throw new Error("gemini-" + resp.status);
  const body = (await resp.json()) as ImageReply;
  const first = body.candidates?.[0];
  const reason = first?.finishReason || "";
  if (body.promptFeedback?.blockReason || /SAFETY|PROHIBITED|IMAGE_OTHER|BLOCK/.test(reason)) throw new Error("blocked");
  const picture = (first?.content?.parts || []).find((p) => p.inlineData?.data)?.inlineData;
  if (!picture?.data) throw new Error("no-image");
  return { data: Buffer.from(picture.data, "base64"), mediaType: picture.mimeType || "image/png" };
}
