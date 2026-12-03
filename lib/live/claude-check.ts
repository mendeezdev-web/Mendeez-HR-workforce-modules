// Claude over plain fetch (no SDK). Used by the product uploader's checker. Model and guardrails are the same as the
// old dashboard (finance-dashboard/api/_lib/anthropic.js and shopify_changes.js).

export const CHECKER_MODEL = process.env.CHECKER_MODEL || "claude-opus-5-5";
const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2023-06-01";

export const MENDEEZ_BRAND_GUARDRAILS = `### MENDEEZ BRAND GUARDRAILS (always observe)
- Tagline: "For the modern-day man."
- Tone: calm, confident, masculine, witty when it earns its place, never shouty, never desperate.
- Three pillars: FIT · COMFORT · QUIET CONFIDENCE. Every output must serve one.
- Ban list (never use): "amazing", "must-have", "limited time only", "huge sale", "exclusive deal", "fire", "drip", "latest trends", "trending now".
- Roman Urdu allowed sparingly: 1-2 words max per piece, only where it lands naturally.
- No emoji spam. Max 1 emoji per piece, only if it earns its place.
- Mendeez does NOT do: discount-driven branding, women's/kids' segments, loud fashion, celebrity stunts.`;

export type ClaudeJson<T> = { ok: true; value: T } | { ok: false; error: string };

// One request, one JSON object back. Never throws: the caller gets { ok: false, error } and decides what to show.
export async function askClaudeJson<T>(system: string, user: string, maxTokens = 3000): Promise<ClaudeJson<T>> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return { ok: false, error: "ANTHROPIC_API_KEY is not set" };
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": API_VERSION, "content-type": "application/json" },
      body: JSON.stringify({ model: CHECKER_MODEL, max_tokens: maxTokens, system, messages: [{ role: "user", content: user }] }),
      cache: "no-store",
      signal: AbortSignal.timeout(45_000),
    });
    const body = (await res.json()) as { content?: { type: string; text?: string }[]; stop_reason?: string; error?: { message?: string } };
    if (!res.ok) return { ok: false, error: body.error?.message || `HTTP ${res.status}` };
    if (body.stop_reason === "refusal") return { ok: false, error: "The checker declined to answer" };
    const text = (body.content || []).filter((b) => b.type === "text").map((b) => b.text || "").join("");
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) return { ok: false, error: "The checker did not return JSON" };
    return { ok: true, value: JSON.parse(text.slice(start, end + 1)) as T };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 160) : "request failed" };
  }
}
