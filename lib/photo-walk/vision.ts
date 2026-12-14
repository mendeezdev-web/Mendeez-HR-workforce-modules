import { geminiGenerate } from "@/lib/api/gemini";
import type { VisionImage } from "@/lib/types";

/** Reads the walk's pictures with Gemini. Throws "GEMINI_API_KEY is not set" or "vision failed (<reason>)". */
export async function runVision(input: { system: string; prompt: string; images: VisionImage[]; maxTokens?: number }): Promise<string> {
  try {
    return await geminiGenerate({
      system: input.system,
      user: input.prompt,
      images: input.images,
      maxTokens: input.maxTokens ?? 700,
      model: process.env.WALK_VISION_MODEL || undefined,
      timeoutMs: 60_000,
    });
  } catch (e) {
    const code = e instanceof Error ? e.message : "request failed";
    if (code === "missing-key") throw new Error("GEMINI_API_KEY is not set");
    throw new Error(`vision failed (${code.replace(/^gemini-/, "")})`);
  }
}
