// The log of the scheduled jobs (app_job_runs, supabase/migrations/0032_job_runs.sql) and the judgement on it.
// Writing the log never stops a job: when it cannot be written, or the table is not there yet, the job runs all the same.
import { FEED_BUILD_LIMIT_MIN, JOB_WATCH } from "@/lib/constants";
import type { FeedCheck, JobState, JobRunStatus } from "@/lib/types";
import { DbError, dbInsert, dbRpc, dbUpdate } from "@/lib/api/db";
import { cronAuthorized } from "@/lib/cron/auth";

const TABLE = "app_job_runs";
const missing = (e: unknown) => e instanceof DbError && /\(404\)|PGRST20[025]|42P01|42883|does not exist/.test(e.message);
const warn = (what: string, e: unknown) => missing(e) || console.warn(`[job-log] ${what}:`, e instanceof Error ? e.message : e);

/** Supabase Cron calls through pg_net and Vercel Cron names itself. Anything else is a person, or one job starting another. */
export const calledBySchedule = (req: Request) => /^(pg_net|vercel-cron)\b/i.test(req.headers.get("user-agent") || "");

/** Notes that a run began. The returned function notes how it ended. */
export async function startRun(job: string, req: Request): Promise<(status: Exclude<JobRunStatus, "running">, detail?: string) => Promise<void>> {
  let id: number | undefined;
  try {
    id = (await dbInsert<{ id: number }>(TABLE, [{ job, by: calledBySchedule(req) ? "schedule" : "other" }]))[0]?.id;
  } catch (e) {
    warn(`${job} was not logged`, e);
  }
  return async (status, detail = "") => {
    if (id === undefined) return;
    await dbUpdate(TABLE, `id=eq.${id}`, { status, detail: detail.slice(0, 300), finished_at: new Date().toISOString() }).catch((e) => warn(`the end of ${job} was not logged`, e));
  };
}

/** Wraps a cron route so that every real run is in the log. A refused call, a dry run and a test are not runs. */
export function logged(job: string, handler: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    const params = new URL(req.url).searchParams;
    if (!cronAuthorized(req) || params.get("dryRun") === "1" || params.get("test") === "1") return handler(req);
    const finish = await startRun(job, req);
    try {
      const res = await handler(req);
      if (res.ok) await finish("ok");
      else {
        const body = await res.clone().text().catch(() => "");
        let error = "";
        try {
          error = String(JSON.parse(body).error || "");
        } catch {}
        await finish("failed", error || `${res.status} ${body}`);
      }
      return res;
    } catch (e) {
      await finish("failed", e instanceof Error ? e.message : "it stopped on an error");
      throw e;
    }
  };
}

const ago = (min: number) => (min < 120 ? `${Math.round(min)} minutes` : min < 2880 ? `${Math.round(min / 60)} hours` : `${Math.round(min / 1440)} days`);

/** Pure judgement: one line for every job a schedule has ever called, and one for the feed builds together. */
export function judgeJobs(now: number, states: JobState[]): FeedCheck[] {
  const since = (at: string | null) => (at ? (now - Date.parse(at)) / 60_000 : Infinity);
  const checks = states.flatMap((s): FeedCheck[] => {
    const rule = JOB_WATCH[s.job];
    if (!rule) return [];
    const name = `Job: ${rule.label}`;
    const quiet = since(s.last_at);
    if (quiet > rule.maxGapMin) return [{ name, ok: false, detail: `it has not run for ${ago(quiet)}` }];
    const bad = rule.badRuns ?? 1;
    const last = s.recent.slice(0, bad);
    if (last.length === bad && last.every((r) => r !== "ok")) {
      return [{ name, ok: false, detail: `${bad === 1 ? "the last run" : `each of the last ${bad} runs`} failed${s.detail ? ` (${s.detail.slice(0, 160)})` : ""}` }];
    }
    return [{ name, ok: true, detail: `last run ${ago(quiet)} ago` }];
  });
  const builds = states.filter((s) => s.job.startsWith("build-feeds:"));
  if (builds.length) {
    const quiet = Math.min(...builds.map((s) => since(s.last_good_at)));
    checks.push(
      quiet > FEED_BUILD_LIMIT_MIN
        ? { name: "Feed builds", ok: false, detail: Number.isFinite(quiet) ? `no build has worked for ${ago(quiet)}` : "no build has worked yet" }
        : { name: "Feed builds", ok: true, detail: `last good build ${ago(quiet)} ago` },
    );
  }
  return checks;
}

/** The checks on the jobs. Empty until 0032_job_runs.sql has been run; never throws. */
export async function jobChecks(): Promise<FeedCheck[]> {
  try {
    return judgeJobs(Date.now(), await dbRpc<JobState[]>("app_job_state", {}));
  } catch (e) {
    return missing(e) ? [] : [{ name: "Job log", ok: false, detail: "it could not be read from Supabase" }];
  }
}
