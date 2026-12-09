/**
 * Incremental feeds: the finished days of a day-grouped GTech read, kept apart from today.
 *
 * A feed like "sales by shop and day since May 2025" used to re-read every day of its window on each rebuild (every 5-15
 * minutes), although only today's rows change. With this, the finished days (up to yesterday) are read once a day and
 * saved for every server (lib/services/feed-store.ts), and each rebuild reads only today and joins the two.
 *
 * - The saved part is read again after 6 hours, so a correction posted to a past day (a late return, an edited bill)
 *   shows within 6 hours. A new day starts a new saved part; the copies of earlier days are deleted.
 * - Split only reads whose rows are grouped by day (or by a finished month): a row must belong to one side only. Counts
 *   of distinct things across the whole window (distinct staff in a month, first visits) cannot be added up this way.
 *
 * Server-only.
 */

import { PAST_TTL_S } from "@/lib/constants";
import { cached } from "@/lib/services/cache";

/**
 * The finished-days part of `key` for the day `today` (YYYY-MM-DD, Pakistan time): `read` must cover only days before
 * `today`. Saved, read again after 6 hours, and replaced when the day changes.
 */
export function pastDays<T>(key: string, today: string, read: () => Promise<T>): Promise<T> {
  const full = `${key}:past:${today}`;
  return cached(
    full,
    PAST_TTL_S,
    async () => {
      const value = await read();
      // the parts of earlier days are never read again
      await (await import("@/lib/services/feed-store")).dropOlderSaved(`${key}:past:`, full);
      return value;
    },
    { persist: true, staleSeconds: 24 * 3600 },
  );
}

/** Joins two runs of the same batch, set by set: the finished days first, then today. */
export function joinSets<R>(past: R[][], live: R[][], count: number): R[][] {
  return Array.from({ length: count }, (_, i) => [...(past[i] || []), ...(live[i] || [])]);
}
