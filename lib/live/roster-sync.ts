// Reads the old app's saved roster (data/app/roster_overrides.json in its GitHub repo) and compares it with
// mendeez-live's roster months. Read-only on the old app: nothing here writes to GitHub.
// Server-only. Uses GITHUB_PAT, GITHUB_REPO ("owner/name") and GITHUB_BRANCH.
import { listRosterMonths } from "@/lib/records/roster";
import { diffRosters, type MonthDiff, type SyncMonth } from "@/lib/roster-sync-rules";

export const OLD_ROSTER_PATH = "data/app/roster_overrides.json";

export type RosterSync = { ok: true; months: MonthDiff[]; old: Record<string, SyncMonth> } | { ok: false; error: string };

/** The old app's roster months, straight from GitHub. Throws with a plain message when it cannot be read. */
export async function fetchOldRoster(): Promise<Record<string, SyncMonth>> {
  const token = process.env.GITHUB_PAT?.trim();
  const repo = process.env.GITHUB_REPO?.trim();
  const branch = process.env.GITHUB_BRANCH?.trim() || "main";
  if (!token || !repo) throw new Error("The GitHub settings (GITHUB_PAT, GITHUB_REPO) are not set on this server, so the old app's roster cannot be read.");
  const url = `https://api.github.com/repos/${repo}/contents/${OLD_ROSTER_PATH}?ref=${encodeURIComponent(branch)}`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "mendeez-live" },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Error("GitHub could not be reached. Try again in a minute.");
  }
  if (res.status === 401 || res.status === 403) throw new Error("GitHub refused the token in GITHUB_PAT. It needs read access to the old app's repository.");
  if (res.status === 404) throw new Error(`GitHub has no ${OLD_ROSTER_PATH} on ${branch}, or the token cannot see the repository.`);
  if (!res.ok) throw new Error(`GitHub answered ${res.status}. Try again in a minute.`);
  let doc: unknown;
  try {
    doc = JSON.parse((await res.text()).replace(/^﻿/, ""));
  } catch {
    throw new Error("The old app's roster file is not valid JSON, so nothing can be synced from it.");
  }
  const months = doc && typeof doc === "object" ? (doc as { months?: unknown }).months : null;
  if (!months || typeof months !== "object") throw new Error("The old app's roster file has no months in it.");
  return months as Record<string, SyncMonth>;
}

/** Both sides compared, month by month. Never cached: the preview must show what is in GitHub now. */
export async function getRosterSync(): Promise<RosterSync> {
  try {
    const [old, live] = await Promise.all([fetchOldRoster(), listRosterMonths()]);
    return { ok: true, months: diffRosters(old, live as Record<string, SyncMonth>), old };
  } catch (err) {
    const message = err instanceof Error && err.message ? err.message : "The rosters could not be read.";
    return { ok: false, error: /supabase|fetch failed/i.test(message) ? "mendeez-live's roster could not be read. Try again in a minute." : message };
  }
}
