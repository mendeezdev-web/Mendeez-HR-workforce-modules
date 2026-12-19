import { beforeEach, describe, expect, it, vi } from "vitest";
import { gzipSync } from "node:zlib";
import { serialize } from "node:v8";

// Saved copies are tied to the deploy's data code unless they are saved as shared. These tests look at the version
// each statement asks for.

const selects: string[] = [];
const upserts: { version: string; key: string }[] = [];
let stored: { payload: string; built_at: string; version: string } | null = null;

vi.mock("@/lib/api/supabase", () => ({ supabaseConfigured: () => true }));
vi.mock("@/lib/api/db", () => ({
  dbSelect: vi.fn(async (_t: string, filter: string) => {
    selects.push(decodeURIComponent(filter));
    return stored ? [stored] : [];
  }),
  dbUpsert: vi.fn(async (_t: string, list: { key: string; version: string }[]) => {
    upserts.push({ key: list[0].key, version: list[0].version });
  }),
  dbDelete: vi.fn(),
  dbUpdate: vi.fn(),
  dbInsert: vi.fn(),
}));

import { SHARED_VERSION, deployVersion, loadSaved, saveFeed } from "./feed-store";

describe("saved copies: deploy version or shared", () => {
  beforeEach(() => {
    selects.length = 0;
    upserts.length = 0;
    stored = null;
    process.env.FEED_STORE = "1";
  });

  it("ties a normal copy to the deploy's data code", async () => {
    await saveFeed("k", { a: 1 }, Date.now());
    await loadSaved("k");
    expect(upserts[0].version).toBe(deployVersion());
    expect(selects[0]).toContain(`version=eq.${deployVersion()}`);
    expect(deployVersion()).not.toBe(SHARED_VERSION);
  });

  it("saves and reads a shared copy under the shared label, whatever the deploy", async () => {
    await saveFeed("k", { a: 1 }, Date.now(), { shared: true });
    await loadSaved("k", { shared: true });
    expect(upserts[0].version).toBe(SHARED_VERSION);
    expect(selects[0]).toContain(`version=eq.${SHARED_VERSION}`);
  });

  it("gives back what a shared save packed", async () => {
    stored = { payload: gzipSync(serialize({ rows: 3 })).toString("base64"), built_at: "2026-12-19T08:00:00.000Z", version: SHARED_VERSION };
    const got = await loadSaved("k", { shared: true });
    expect(got?.value).toEqual({ rows: 3 });
  });
});
