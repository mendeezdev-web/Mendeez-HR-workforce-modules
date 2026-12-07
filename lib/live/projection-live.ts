// The projection, computed when it is asked for instead of by a nightly job. Server-only.
//
// The page and the approve action both call getLiveProjection(), so they see the same numbers for as long as the cache
// holds (30 minutes). A cold build takes over a minute (660 days of shop sales), so an expired value is served at once
// while one rebuild runs behind the page (SERVE_STALE); only the very first visit after a deploy waits.
// The 15th freeze happens here too: the first computation on or after the 15th (by the data date) adds next month's snapshot
// to app_config 'projection_log'. That write is write-once: the log is re-read just before writing, a month that is already there is never replaced, and the write is refused if anyone saved the log in between.
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { gatherProjectionInput } from "@/lib/live/projection-inputs";
import { buildProjection, type ProjectionLog } from "@/lib/projection/engine";
import type { StoredProjection } from "@/lib/projection/stored";
import { cached, SERVE_STALE } from "@/lib/services/cache";

const KEY = "feed:projection";
const TTL_S = 30 * 60;

export type LiveProjection = {
  value: StoredProjection & Record<string, unknown>;
  /** set when this computation froze next month into the log; 'saved' false when the write was refused */
  froze: { month: string; saved: boolean } | null;
};

function pktStamp(): string {
  return new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
}

/** Adds the month's snapshot to the stored log unless it is already there. True only when this call wrote it. */
export async function freezeOnce(month: string, log: ProjectionLog): Promise<boolean> {
  const snap = log.snapshots[month];
  if (!snap) return false;
  const row = await readAppConfigRow<ProjectionLog>("projection_log");
  if (row?.value?.snapshots?.[month]) return false;
  const base: ProjectionLog = row?.value ?? { note: log.note, snapshots: {} };
  const next: ProjectionLog = { note: base.note ?? log.note, snapshots: { ...base.snapshots, [month]: snap } };
  return writeAppConfigIf<ProjectionLog>("projection_log", next, "live:projection", row?.updated_at ?? null);
}

async function build(): Promise<LiveProjection> {
  const input = await gatherProjectionInput(pktStamp());
  const { out, log } = buildProjection(input);
  let froze: LiveProjection["froze"] = null;
  if (out.frozen_now) {
    const month = (out.proposal as { month?: string } | null)?.month ?? "";
    let saved = false;
    try {
      saved = await freezeOnce(month, log);
    } catch (e) {
      console.warn("[projection] freeze write failed:", e instanceof Error ? e.message : "unknown");
    }
    froze = { month, saved };
  }
  return { value: out as unknown as LiveProjection["value"], froze };
}

/** The current projection. Throws when the retail feed cannot be read (the projection cannot run without it). */
export function getLiveProjection(): Promise<LiveProjection> {
  return cached(KEY, TTL_S, build, SERVE_STALE);
}
