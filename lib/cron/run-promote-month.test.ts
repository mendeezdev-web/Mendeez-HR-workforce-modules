import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Targets } from "@/lib/types";

// The whole job against an in-memory targets document. Nothing here reaches Supabase or the phone.

const db = vi.hoisted(() => ({
  row: null as { value: unknown; updated_at: string; updated_by: string | null } | null,
  writes: 0,
  pushes: [] as { title: string; body: string; priority?: string }[],
  beforeWrite: null as (() => void) | null,
  readError: "",
  pushWorks: true,
}));

vi.mock("@/lib/live/app-config", () => ({
  readAppConfigRow: async () => {
    if (db.readError) throw new Error(db.readError);
    return db.row ? structuredClone(db.row) : null;
  },
  writeAppConfigIf: async (_key: string, value: unknown, by: string, seen: string) => {
    const hook = db.beforeWrite;
    db.beforeWrite = null;
    hook?.();
    if (db.row?.updated_at !== seen) return false;
    db.writes++;
    db.row = { value: structuredClone(value), updated_at: `v${db.writes}`, updated_by: by };
    return true;
  },
}));
vi.mock("@/lib/live/config-history", () => ({ recordConfigChange: async () => true }));
vi.mock("@/lib/cron/notify", () => ({
  notify: async (title: string, body: string, opts: { priority?: string } = {}) => {
    if (!db.pushWorks) throw new Error("ntfy timed out");
    db.pushes.push({ title, body, priority: opts.priority });
    return true;
  },
}));

const { promoteMonthReply, promoteMonthCheckReply } = await import("./run-promote-month");

const JOB_TIME = new Date("2026-12-31T19:10:00Z"); // 00:10 on 1 January in Pakistan
const CHECK_TIME = new Date("2026-12-31T19:20:00Z");
const JAN = {
  status: "proposed",
  approved: true,
  retail: { total: 300, stores: [{ code: "A", target: 100 }, { code: "B", target: 200 }] },
  ecom: { target: 50, status: "approved" },
};

function start(january?: Record<string, unknown>) {
  const months: Record<string, unknown> = { "2026-12": { status: "active", approved: true } };
  if (january) months["2027-01"] = january;
  db.row = { value: { store_map: { A: "Shop A", B: "Shop B" }, months }, updated_at: "v0", updated_by: null };
}
const month = (key: string) => (db.row!.value as Targets).months?.[key];

beforeEach(() => {
  Object.assign(db, { row: null, writes: 0, pushes: [], beforeWrite: null, readError: "", pushWorks: true });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the 1 January promotion", () => {
  it("approved: January goes live, December closes, and the push is not an alert", async () => {
    start(JAN);
    const { status, body } = await promoteMonthReply(JOB_TIME);
    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: true, action: "activated", month: "2027-01", closed: ["2026-12"], problems: [], pushed: true });
    expect(month("2027-01")).toMatchObject({ status: "active", activated_at: "2027-01-01 00:10" });
    expect(month("2026-12")?.status).toBe("closed");
    expect(db.pushes).toHaveLength(1);
    expect(db.pushes[0].priority).toBeUndefined();
    expect((await promoteMonthCheckReply(CHECK_TIME)).body).toMatchObject({ ok: true });
    expect(db.pushes).toHaveLength(1);
  });

  it("set only: January goes live, and both the job and the check say it is not approved", async () => {
    start({ ...JAN, approved: false, set_by: "retail-head" });
    await promoteMonthReply(JOB_TIME);
    expect(month("2027-01")).toMatchObject({ status: "active", approved: false });
    await promoteMonthCheckReply(CHECK_TIME);
    expect(db.pushes).toHaveLength(2);
    for (const p of db.pushes) {
      expect(p.priority).toBe("high");
      expect(p.body).toContain("2027-01 is set but not approved.");
    }
  });

  it.each([
    ["missing", undefined, "There are no targets for 2027-01."],
    ["only proposed", { ...JAN, approved: false }, "2027-01 is not approved, and nobody has set it."],
  ])("%s: nothing is written, December stays live, and an alert goes out", async (_name, january, text) => {
    start(january);
    expect((await promoteMonthReply(JOB_TIME)).body).toMatchObject({ action: "none" });
    expect(db.writes).toBe(0);
    expect(month("2026-12")?.status).toBe("active");
    expect(db.pushes).toEqual([{ title: "2027-01 targets are NOT live", body: text, priority: "high" }]);
  });

  it("second run: writes nothing and sends nothing", async () => {
    start(JAN);
    await promoteMonthReply(JOB_TIME);
    const after = structuredClone(db.row);
    const second = await promoteMonthReply(new Date("2026-12-31T19:40:00Z"));
    expect(second.body).toEqual({ ok: true, action: "none", reason: "2027-01 is already active" });
    expect(db.row).toEqual(after);
    expect(db.writes).toBe(1);
    expect(db.pushes).toHaveLength(1);
  });

  it("two runs at the same moment: one write, one push, no failure", async () => {
    start(JAN);
    const both = await Promise.all([promoteMonthReply(JOB_TIME), promoteMonthReply(JOB_TIME)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(db.writes).toBe(1);
    expect(db.pushes).toHaveLength(1);
  });

  it("keeps a target saved between the read and the write", async () => {
    start(JAN);
    db.beforeWrite = () => {
      const value = db.row!.value as Targets;
      value.months!["2027-01"].retail!.total = 999;
      db.row!.updated_at = "saved-by-a-person";
    };
    expect((await promoteMonthReply(JOB_TIME)).body).toMatchObject({ action: "activated", retail_total: 999 });
    expect(month("2027-01")?.retail?.total).toBe(999);
  });

  it("names a shop with no target, and an online target nobody approved", async () => {
    start({ ...JAN, retail: { total: 100, stores: [{ code: "A", target: 100 }] }, ecom: { target: 50, status: "set" } });
    const { body } = await promoteMonthReply(JOB_TIME);
    expect(body.problems).toEqual(["The online target is set but not approved.", "No target for: Shop B."]);
    expect(db.pushes[0].priority).toBe("high");
  });

  it("alerts when it fails", async () => {
    db.readError = "app_config targets read failed (503)";
    expect(await promoteMonthReply(JOB_TIME)).toEqual({ status: 502, body: { ok: false, error: db.readError, alerted: true } });
    expect(db.pushes[0]).toMatchObject({ title: "2027-01 targets: the promotion FAILED", priority: "high" });
  });

  it("alerts when the targets document is gone", async () => {
    expect((await promoteMonthReply(JOB_TIME)).status).toBe(502);
    expect(db.pushes).toHaveLength(1);
  });

  it("a push that cannot be sent does not make a finished promotion fail", async () => {
    start(JAN);
    db.pushWorks = false;
    expect(await promoteMonthReply(JOB_TIME)).toMatchObject({ status: 200, body: { action: "activated", pushed: false } });
  });

  it("works on December until midnight in Pakistan, though it is one evening in UTC", async () => {
    start(JAN);
    expect((await promoteMonthReply(new Date("2026-12-31T18:59:00Z"))).body).toMatchObject({ reason: "2026-12 is already active" });
    expect(month("2027-01")?.status).toBe("proposed");
  });
});

describe("the check at 00:20", () => {
  it("alerts when the job did not run, and writes nothing", async () => {
    start(JAN);
    const { body } = await promoteMonthCheckReply(CHECK_TIME);
    expect(body).toMatchObject({ ok: false, alerted: true });
    expect(db.pushes[0]).toMatchObject({ title: "2027-01 targets are NOT live", priority: "high" });
    expect(db.pushes[0].body).toContain("did not run");
    expect(db.writes).toBe(0);
  });

  it("alerts when the targets cannot be read, and answers 502 when the alert cannot be sent", async () => {
    db.readError = "down";
    expect((await promoteMonthCheckReply(CHECK_TIME)).body).toMatchObject({ problems: ["down"], alerted: true });
    db.pushWorks = false;
    expect((await promoteMonthCheckReply(CHECK_TIME)).status).toBe(502);
  });

  it("does not repeat the approval alert after the 1st once the month is live", async () => {
    start({ ...JAN, status: "active", approved: false, set_by: "retail-head" });
    expect((await promoteMonthCheckReply(new Date("2027-01-01T19:20:00Z"))).body).toMatchObject({ ok: true });
    expect(db.pushes).toHaveLength(0);
  });
});
