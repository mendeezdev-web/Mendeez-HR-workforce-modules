import type { NotifyOptions } from "@/lib/types";
import { weakSecretReason } from "@/lib/config";
import { sendAlert } from "@/lib/services/alerts";

let topicWarned = false;

// HTTP headers are Latin-1 only, so the title is reduced to printable ASCII. The body is sent as UTF-8.
export function asciiHeader(text: string): string {
  return text.replace(/[^\x20-\x7e]/g, "-");
}

/**
 * Tells Ata: in the bell and as a pop-up on the phones that turned it on (lib/services/alerts.ts), and through ntfy while
 * NTFY_TOPIC is set. True when it reached a phone either way. ntfy is outside the company, so no names and no amounts.
 */
export async function notify(title: string, body: string, opts: NotifyOptions = {}): Promise<boolean> {
  const [viaNtfy, phones] = await Promise.all([ntfy(title, body, opts).catch(() => false), sendAlert(title, body, opts)]);
  return viaNtfy || phones > 0;
}

// Push to the CEO's phone through ntfy. Returns false when NTFY_TOPIC is not set (a quiet no-op, as in the old app).
// The topic is a secret in practice (anyone who knows it can read the pushes), so it is never logged.
async function ntfy(title: string, body: string, opts: NotifyOptions): Promise<boolean> {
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
