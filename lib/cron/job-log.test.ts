import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], down: false, states: [] as unknown[] }));
vi.mock("@/lib/api/db", async (real) => {
  const { DbError } = await real<typeof import("@/lib/api/db")>();
  const fail = () => { if (db.down) throw new DbError('app_job_runs insert failed (404): {"code":"PGRST205"}'); };
  return {
    DbError,
    dbInsert: async (_: string, [row]: Record<string, unknown>[]) => { fail(); db.rows.push({ id: db.rows.length + 1, status: "running", ...row }); return [db.rows.at(-1)]; },
    dbUpdate: async (_: string, filter: string, values: object) => { Object.assign(db.rows[Number(filter.slice(6)) - 1], values); return []; },
    dbRpc: async () => { fail(); return db.states; },
  };
});
import { JOB_WATCH } from "@/lib/constants";
import type { JobState } from "@/lib/types";
import { jobChecks, judgeJobs, logged } from "./job-log";

process.env.CRON_SECRET = "secret-for-the-test";
const call = (query = "", agent = "pg_net/0.14", auth = "Bearer secret-for-the-test") => new Request(`https://x.test/api/cron/tie-out${query}`, { headers: { authorization: auth, "user-agent": agent } });

describe("logged", () => {
  beforeEach(() => { db.rows = []; db.down = false; });
  const ok = logged("tie-out", async () => Response.json({ ok: true }));

  it("notes a good run and who called it", async () => {
    await ok(call());
    await ok(call("", "vercel-cron/1.0"));
    await ok(call("", "curl/8"));
    expect(db.rows.map((r) => [r.job, r.by, r.status])).toEqual([["tie-out", "schedule", "ok"], ["tie-out", "schedule", "ok"], ["tie-out", "other", "ok"]]);
  });
  it("notes why a run failed, and gives the answer on unchanged", async () => {
    const res = await logged("tie-out", async () => Response.json({ ok: false, error: "GTech did not answer" }, { status: 502 }))(call());
    expect([res.status, (await res.json()).error, db.rows[0].status, db.rows[0].detail]).toEqual([502, "GTech did not answer", "failed", "GTech did not answer"]);
  });
  it("notes a run that threw, and still throws", async () => {
    await expect(logged("tie-out", async () => { throw new Error("boom"); })(call())).rejects.toThrow("boom");
    expect(db.rows[0]).toMatchObject({ status: "failed", detail: "boom" });
  });
  it("a refused call, a dry run and a test are not runs", async () => {
    await ok(call("", "pg_net/0.14", "Bearer wrong"));
    await ok(call("?dryRun=1"));
    await ok(call("?test=1"));
    expect(db.rows).toEqual([]);
  });
  it("the job runs when the log table is not there", async () => {
    db.down = true;
    expect((await ok(call())).status).toBe(200);
    expect(await jobChecks()).toEqual([]);
  });
});

describe("judgeJobs", () => {
  const now = Date.parse("2027-01-04T05:00:00Z");
  const before = (min: number) => new Date(now - min * 60_000).toISOString();
  const state = (job: string, min: number, recent: JobState["recent"], good: number | null = min): JobState => ({ job, last_at: before(min), last_good_at: good === null ? null : before(good), recent, detail: "why" });
  const bad = (...s: JobState[]) => judgeJobs(now, s).filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`);

  it("is quiet when every job ran", () => {
    expect(bad(state("tie-out", 60, ["ok"]), state("build-feeds:today", 5, ["ok", "ok", "ok"]), state("build-feeds:stock", 600, ["ok"]))).toEqual([]);
  });
  it("reports one failed run of a daily job, with the reason", () => {
    expect(bad(state("projection", 60, ["failed", "ok", "ok"]))).toEqual(["Job: projection: the last run failed (why)"]);
  });
  it("forgets a failure once a later run worked", () => {
    expect(bad(state("projection", 60, ["ok", "failed", "failed"]))).toEqual([]);
  });
  it("reports a missing run", () => {
    expect(bad(state("promote-month", 27 * 60, ["ok"]))).toEqual(["Job: new month's targets: it has not run for 27 hours"]);
  });
  it("lets the feeds fail twice, not three times", () => {
    expect(bad(state("build-feeds:slow", 10, ["partial", "failed", "ok"], 10))).toEqual([]);
    expect(bad(state("build-feeds:slow", 10, ["partial", "failed", "partial"], 10))).toHaveLength(1);
  });
  it("reports two hours without a build that worked, over all tiers together", () => {
    expect(bad(state("build-feeds:today", 5, ["failed", "failed"], 121), state("build-feeds:slow", 5, ["failed"], 119))).toEqual([]);
    expect(bad(state("build-feeds:today", 5, ["failed", "failed"], 121), state("build-feeds:slow", 5, ["failed"], null))).toEqual(["Feed builds: no build has worked for 2 hours"]);
  });
  it("ignores a job it does not know", () => {
    expect(judgeJobs(now, [state("old-name", 9e5, ["failed"])])).toEqual([]);
  });
});

describe("the schedules in git", () => {
  const sql = (f: string) => readFileSync(`scripts/sql/${f}`, "utf8");
  const now = sql("cron-jobs.sql"), later = sql("cron-jobs-after-switch-off.sql");
  const called = [...`${now}${later}`.matchAll(/mendeez_call_job\('([a-z0-9-]+)'\)/g)].map((m) => m[1]);
  const vercel = (JSON.parse(readFileSync("vercel.json", "utf8")).crons as { path: string; schedule: string }[]);

  it("call only routes that exist, and every one of them is watched and logged under its own name", () => {
    const routes = readdirSync("app/api/cron");
    for (const job of [...called, ...vercel.map((c) => c.path.replace("/api/cron/", ""))]) {
      expect(routes).toContain(job);
      if (job !== "feed-health") expect(Object.keys(JOB_WATCH)).toContain(job);
      expect(readFileSync(`app/api/cron/${job}/route.ts`, "utf8")).toContain(`logged("${job}"`);
    }
  });
  it("give no job name twice, and never promote-month", () => {
    const names = [...`${now}${later}`.matchAll(/cron\.schedule\('([a-z0-9-]+)'/g)].map((m) => m[1]);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toHaveLength(12);
    expect(names.join()).not.toContain("promote");
  });
  it("keep what the old dashboard also sends out of the first file", () => {
    for (const job of ["morning-watch", "projection-15th", "pwalk-digest"]) expect(now).not.toContain(`'${job}'`);
  });
  it("are the times HANDOVER.md gives", () => {
    const handover = readFileSync("HANDOVER.md", "utf8");
    const times = [...`${now}${later}`.matchAll(/cron\.schedule\('[a-z0-9-]+',\s*'([^']+)'/g)].map((m) => m[1]);
    for (const t of [...times, ...vercel.map((c) => c.schedule)]) expect(handover).toContain(`\`${t}\``);
  });
});
