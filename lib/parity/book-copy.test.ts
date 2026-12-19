// Tests for the dry-run copy helpers. Invented rows only; no files, no network.
import { describe, it, expect } from "vitest";
import * as bcModule from "./book-copy.mjs";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const bc: any = bcModule;

const reqA = { id: "R-0001", store_code: "S1", status: "done", cost_pkr: 1000, est_cost_pkr: 900, history: [{ at: "2026-01-01 10:00:00", note: "a" }], created_at: "2026-01-01 09:00:00" };
const reqB = { id: "R-0002", store_code: "S2", status: "new", item: "lamp", walk: undefined };
const reqC = { id: "R-0003", status: "done", cost_pkr: 500 };
const rows = () => [reqA, reqB, reqC].map(bc.normaliseRequest);

describe("fingerprint", () => {
  it("ignores key order and row order", () => {
    const shuffled = { cost_pkr: 1000, id: "R-0001", history: [{ note: "a", at: "2026-01-01 10:00:00" }], status: "done", store_code: "S1", est_cost_pkr: 900, created_at: "2026-01-01 09:00:00" };
    const a = rows();
    const b = [reqC, shuffled, reqB].map(bc.normaliseRequest);
    expect(bc.fingerprint(b)).toBe(bc.fingerprint(a));
  });
  it("changes when a field changes (even in history)", () => {
    const changed = { ...reqA, history: [{ at: "2026-01-01 10:00:00", note: "b" }] };
    expect(bc.fingerprint([changed, reqB, reqC].map(bc.normaliseRequest))).not.toBe(bc.fingerprint(rows()));
  });
  it("ignores envelope fields (table updated_at, live root fields)", () => {
    const withEnvelope = rows().map((r: any) => ({ ...r, updated_at: "2030-01-01T00:00:00Z" }));
    expect(bc.fingerprint(withEnvelope)).toBe(bc.fingerprint(rows()));
  });
  it("accepts raw docs and table rows alike", () => {
    expect(bc.fingerprint([reqA, reqB, reqC])).toBe(bc.fingerprint(rows()));
  });
});

describe("normalise", () => {
  it("lifts the columns with defaults", () => {
    const r = bc.normaliseRequest({ id: "R-0009" });
    expect(r).toMatchObject({ id: "R-0009", store_code: "", status: "new" });
    expect(bc.normaliseDefect({ id: "D-001-0001", store: "X" })).toMatchObject({ shop_code: "X", status: "open" });
  });
});

describe("summarise", () => {
  it("counts and totals", () => {
    const s = bc.summarise(rows(), 4);
    expect(s.rows).toBe(3);
    expect(s.byStatus).toEqual({ done: 2, new: 1 });
    expect(s.cost_pkr).toBe(1500);
    expect(s.est_cost_pkr).toBe(900);
    expect(s.highestId).toBe(3);
    expect(s.nextIdOk).toBe(true);
  });
  it("flags a next_id that is not highest + 1", () => {
    expect(bc.summarise(rows(), 9).nextIdOk).toBe(false);
  });
});

describe("planImport", () => {
  it("classifies insert / same / conflict", () => {
    const target = [bc.normaliseRequest(reqA), bc.normaliseRequest({ ...reqB, item: "other" })];
    const plan = bc.planImport(rows(), target);
    expect(plan.same.map((r: any) => r.id)).toEqual(["R-0001"]);
    expect(plan.conflict.map((r: any) => r.id)).toEqual(["R-0002"]);
    expect(plan.insert.map((r: any) => r.id)).toEqual(["R-0003"]);
  });
  it("is idempotent: after applying, everything is same", () => {
    const first = bc.planImport(rows(), []);
    expect(first.insert).toHaveLength(3);
    const applied = first.insert;
    const second = bc.planImport(rows(), applied);
    expect(second.same).toHaveLength(3);
    expect(second.insert).toHaveLength(0);
    expect(second.conflict).toHaveLength(0);
  });
});

describe("planReverse", () => {
  it("round-trips to the same fingerprint and sets next_id", () => {
    const rev = bc.planReverse(rows(), { key: "requests" });
    expect(rev.next_id).toBe(4);
    expect(bc.fingerprint(rev.requests.map(bc.normaliseRequest))).toBe(bc.fingerprint(rows()));
  });
  it("never lowers next_id below live's counter", () => {
    expect(bc.planReverse(rows(), { key: "requests", liveNextId: 10 }).next_id).toBe(10);
  });
});

describe("write guards", () => {
  const ok = { targetUrl: "https://test.example", envUrl: "https://test.example", ack: true, conflicts: 0 };
  it("allows when all hold", () => expect(bc.checkWriteGuards(ok).ok).toBe(true));
  it("refuses a different url", () => expect(bc.checkWriteGuards({ ...ok, targetUrl: "https://prod.example" }).ok).toBe(false));
  it("refuses without the acknowledgement flag", () => expect(bc.checkWriteGuards({ ...ok, ack: false }).ok).toBe(false));
  it("refuses with conflicts", () => expect(bc.checkWriteGuards({ ...ok, conflicts: 2 }).ok).toBe(false));
  it("refuses when conflicts are unknown or url missing", () => {
    expect(bc.checkWriteGuards({ ...ok, conflicts: undefined }).ok).toBe(false);
    expect(bc.checkWriteGuards({ ...ok, targetUrl: undefined }).ok).toBe(false);
    expect(bc.checkWriteGuards({ ...ok, envUrl: "" }).ok).toBe(false);
  });
});
