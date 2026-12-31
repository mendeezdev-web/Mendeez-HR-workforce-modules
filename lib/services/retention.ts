// How long the activity logs are kept. Every sign-in (login_sessions) and every page visit (user_events) is recorded
// with an IP address and browser; rows older than ACTIVITY_RETENTION_DAYS (default 90) are deleted. 0 turns it off.
import { dbDelete } from "@/lib/api/db";
import { ALERTS_TABLE, LOGIN_LOG_TABLE, USER_EVENTS_TABLE } from "@/lib/constants";

export const retentionDays = (raw = process.env.ACTIVITY_RETENTION_DAYS): number => {
  if (raw === undefined || raw.trim() === "") return 90;
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n >= 0 ? n : 90;
};

/** The ISO cut-off before which rows are deleted, or null when retention is off. */
export const retentionCutoff = (now: number, days: number): string | null => (days > 0 ? new Date(now - days * 86_400_000).toISOString() : null);

/** Deletes the old rows. Never throws: housekeeping must not break a feed run. */
export async function purgeOldActivity(now = Date.now()): Promise<{ days: number; ok: boolean }> {
  const days = retentionDays();
  const cutoff = retentionCutoff(now, days);
  if (!cutoff) return { days, ok: true };
  try {
    await dbDelete(USER_EVENTS_TABLE, `at=lt.${cutoff}`);
    await dbDelete(LOGIN_LOG_TABLE, `signed_in_at=lt.${cutoff}`);
    await dbDelete(ALERTS_TABLE, `at=lt.${cutoff}`).catch(() => {}); // no table before migration 0033
    return { days, ok: true };
  } catch {
    return { days, ok: false };
  }
}
