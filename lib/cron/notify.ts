import type { NotifyOptions } from "@/lib/types";
import { weakSecretReason } from "@/lib/config";

let topicWarned = false;

// HTTP headers are Latin-1 only, so the title is reduced to printable ASCII. The body is sent as UTF-8.
export function asciiHeader(text: string): string {
  return text.replace(/[^\x20-\x7e]/g, "-");
}

// Push to the CEO's phone through ntfy. Returns false when NTFY_TOPIC is not set (a quiet no-op, as in the old app).
// The topic is a secret in practice (anyone who knows it can read the pushes), so it is never logged.
export async function notify(title: string, body: string, opts: NotifyOptions = {}): Promise<boolean> {
  const topic = (process.env.NTFY_TOPIC || "").trim();
  if (!topic) return false;
  // The topic is the only thing keeping a stranger from reading the pushes: a short or word-like one can be guessed.
  const weak = weakSecretReason(topic, 20);
  if (weak && !topicWarned) {
    topicWarned = true;
    console.warn(`[security] NTFY_TOPIC ${weak}. Anyone who guesses it can read the CEO pushes; pick a long random topic and subscribe the phone to the new one.`);
  }
  const headers: Record<string, string> = {
    Title: asciiHeader(title),
    Priority: opts.priority ?? "default",
  };
  if (opts.tags) headers.Tags = opts.tags;
  const res = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
    method: "POST",
    headers,
    body,
    signal: AbortSignal.timeout(15_000),
  });
  return res.ok;
}
