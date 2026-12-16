import { beforeEach, describe, expect, it, vi } from "vitest";

// a stand-in for the one table: rows by key, with the two statements claimKey relies on behaving as Postgres does
const rows = new Map<string, { built_at: string }>();
let failUpdate = false;

vi.mock("@/lib/api/supabase", () => ({ supabaseConfigured: () => true }));
vi.mock("@/lib/api/db", () => ({
  dbSelect: vi.fn(async () => []),
  dbUpsert: vi.fn(async () => undefined),
  dbDelete: vi.fn(async () => undefined),
  dbUpdate: vi.fn(async (_table: string, filter: string, values: { built_at: string }) => {
    if (failUpdate) throw new Error("database away");
    const p = new URLSearchParams(filter);
    const key = (p.get("key") || "").replace(/^eq\./, "");
    const before = p.get("built_at")?.replace(/^lt\./, "");
    const row = rows.get(key);
    if (!row || (before && !(row.built_at < before))) return [];
    row.built_at = values.built_at;
    return [{ key }];
  }),
  dbInsert: vi.fn(async (_table: string, list: { key: string; built_at: string }[]) => {
    if (rows.has(list[0].key)) throw new Error("duplicate key");
    rows.set(list[0].key, { built_at: list[0].built_at });
    return list;
  }),
}));

import { claimKey, releaseKey } from "./feed-store";

describe("claimKey", () => {
  beforeEach(() => {
    rows.clear();
    failUpdate = false;
    process.env.FEED_STORE = "1";
    vi.useRealTimers();
  });

  it("gives a key to the first caller only", async () => {
    expect(await claimKey("t", 60_000)).toBe(true);
    expect(await claimKey("t", 60_000)).toBe(false);
  });

  it("of two callers at the same moment, exactly one wins", async () => {
    const got = await Promise.all([claimKey("t", 60_000), claimKey("t", 60_000), claimKey("t", 60_000)]);
    expect(got.filter(Boolean)).toHaveLength(1);
  });

  it("is free again after a release", async () => {
    await claimKey("t", 60_000);
    await releaseKey("t");
    expect(await claimKey("t", 60_000)).toBe(true);
    expect(await claimKey("t", 60_000)).toBe(false);
  });

  it("is free again once the hold time has passed (the holder was stopped)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T00:00:00Z"));
    await claimKey("t", 60_000);
    vi.setSystemTime(new Date("2026-12-17T00:00:59Z"));
    expect(await claimKey("t", 60_000)).toBe(false);
    vi.setSystemTime(new Date("2026-12-17T00:01:01Z"));
    expect(await claimKey("t", 60_000)).toBe(true);
  });

  it("keys do not block each other", async () => {
    expect(await claimKey("a", 60_000)).toBe(true);
    expect(await claimKey("b", 60_000)).toBe(true);
  });

  it("says yes when the store is off or the database cannot be asked: the work still has to happen", async () => {
    failUpdate = true;
    expect(await claimKey("t", 60_000)).toBe(true);
    failUpdate = false;
    process.env.FEED_STORE = "";
    expect(await claimKey("t", 60_000)).toBe(true);
    expect(await claimKey("t", 60_000)).toBe(true);
  });
});
