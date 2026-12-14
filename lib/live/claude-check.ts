// The product uploader's checker: one request to Gemini, one JSON object back. The guardrails in the prompt are the
// same as the old dashboard's. (The file keeps its old name; the model behind it is Gemini now.)

import { GEMINI_PRO_MODEL, geminiGenerate } from "@/lib/api/gemini";
import type { ClaudeJson } from "@/lib/types";

export const CHECKER_MODEL = process.env.CHECKER_MODEL || GEMINI_PRO_MODEL;

const WORDS: Record<string, string> = {
  "missing-key": "GEMINI_API_KEY is not set",
  blocked: "The checker declined to answer",
  "empty-answer": "The checker did not return JSON",
};

// Never throws: the caller gets { ok: false, error } and decides what to show.
export async function askClaudeJson<T>(system: string, user: string, maxTokens = 3000): Promise<ClaudeJson<T>> {
  try {
    const text = await geminiGenerate({ system, user, maxTokens, model: CHECKER_MODEL, json: true, timeoutMs: 45_000 });
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) return { ok: false, error: "The checker did not return JSON" };
    return { ok: true, value: JSON.parse(text.slice(start, end + 1)) as T };
  } catch (e) {
    const code = e instanceof Error ? e.message.slice(0, 160) : "request failed";
    return { ok: false, error: WORDS[code] || code };
  }
}
