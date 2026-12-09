// Shared memory of which live loaders are serving a bundled snapshot, so the page can show a banner.
// Module-level and in memory only. A mark expires 30 minutes after it was set. A loader clears its own mark on a
// live success. The reason is a full sentence: the page shows it as the banner text.

import { FALLBACK_STATE_TTL_MS, marks } from "@/lib/constants";

export function markFallback(key: string, reason: string): void {
  marks.set(key, { reason, at: Date.now() });
}

export function clearFallback(key: string): void {
  marks.delete(key);
}

export function fallbackFor(key: string): string | null {
  const m = marks.get(key);
  if (!m) return null;
  if (Date.now() - m.at >= FALLBACK_STATE_TTL_MS) {
    marks.delete(key);
    return null;
  }
  return m.reason;
}
