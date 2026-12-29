import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AlertsDoc, FeedCheck } from "@/lib/types";

const s = vi.hoisted(() => ({ doc: null as unknown, down: false, pushOk: true, pushes: [] as string[][], jobs: [] as unknown[] }));
vi.mock("@/lib/cron/notify", () => ({ notify: async (title: string, body: string) => { s.pushes.push([title, body]); return s.pushOk; } }));
vi.mock("@/lib/live/app-config", async (real) => ({
  ...(await real<object>()),
  readAppConfigRow: async () => { if (s.down) throw new Error("down"); return s.doc ? { value: s.doc, updated_at: "t" } : null; },
  writeAppConfigIf: async (_: string, next: AlertsDoc) => { s.doc = next; return true; },
}));
vi.mock("@/lib/api/db", async (real) => ({ ...(await real<object>()), dbDelete: async () => {} }));
vi.mock("@/lib/cron/job-log", () => ({ jobChecks: async () => s.jobs }));
vi.mock("@/lib/live/retail-daily", () => ({ getRetailDaily: async () => ({ max_date: "2999-01-01" }) }));
vi.mock("@/lib/live/ecom-report-snapshot", () => ({ getEcomDaily: async () => ({ daily: [{ d: "2999-01-01" }] }) }));
vi.mock("@/lib/services/feed-store", () => ({ feedStoreOn: () => false, savedFeedTimes: async () => [] }));
import { runFeedHealth } from "./feed-health";

const failed: FeedCheck = { name: "Job: tie-out", ok: false, detail: "the last run failed" };
const fine: FeedCheck = { name: "Job: projection", ok: true, detail: "last run 3 hours ago" };
const tuesday = new Date("2026-12-08T05:00:00Z"), monday = new Date("2026-12-07T04:00:00Z");

describe("runFeedHealth", () => {
  beforeEach(() => Object.assign(s, { doc: null, down: false, pushOk: true, pushes: [], jobs: [fine] }));

  it("says nothing on an ordinary day when all is well", async () => {
    expect(await runFeedHealth({ now: tuesday })).toMatchObject({ ok: true, healthy: true, sent: false });
    expect(s.pushes).toEqual([]);
  });
  it("tells about a failed job once a day, not every half hour", async () => {
    s.jobs = [fine, failed];
    await runFeedHealth({ now: tuesday });
    await runFeedHealth({ now: tuesday });
    expect(s.pushes).toHaveLength(1);
    expect(s.pushes[0][1]).toContain("Job: tie-out: the last run failed");
  });
  it("sends the Monday message once, and names the jobs it watches", async () => {
    await runFeedHealth({ now: monday });
    await runFeedHealth({ now: monday });
    expect(s.pushes).toHaveLength(1);
    expect(s.pushes[0]).toEqual([expect.stringContaining("I am alive"), expect.stringContaining("Watched jobs: projection.")]);
  });
  it("sends the Monday message also when something is wrong", async () => {
    s.jobs = [failed];
    await runFeedHealth({ now: monday });
    expect(s.pushes.map((p) => p[0])).toEqual([expect.stringContaining("needs attention"), expect.stringContaining("I am alive")]);
  });
  it("still tells when Supabase is down", async () => {
    s.jobs = [failed];
    s.down = true;
    await runFeedHealth({ now: tuesday });
    expect(s.pushes).toHaveLength(1);
  });
  it("tries a push twice, and is not ok when it was lost", async () => {
    s.jobs = [failed];
    s.pushOk = false;
    expect(await runFeedHealth({ now: tuesday })).toMatchObject({ ok: false, sent: false });
    expect(s.pushes).toHaveLength(2);
  });
});
