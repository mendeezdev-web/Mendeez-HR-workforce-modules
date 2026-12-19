import { beforeEach, describe, expect, it, vi } from "vitest";

// The deploy kick, with the saved-feed store replaced by a small in-memory fake and fetch recorded.

const saved = new Map<string, { at: number; value: unknown }>();
const claims = new Set<string>();

vi.mock("@/lib/services/feed-store", () => ({
  feedStoreOn: () => true,
  loadSaved: async (key: string) => saved.get(key) ?? null,
  saveFeed: async (key: string, value: unknown, at: number) => {
    saved.set(key, { at, value });
  },
  claimKey: async (key: string) => {
    if (claims.has(key)) return false;
    claims.add(key);
    return true;
  },
}));

const { kickFromSchedule, kickAfterToday } = await import("@/lib/cron/deploy-kick");

const req = new Request("https://app.example/api/cron/build-feeds?tier=today", { headers: { authorization: "Bearer test" } });
const started: string[] = [];

beforeEach(() => {
  saved.clear();
  claims.clear();
  started.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL | string) => {
      started.push(new URL(String(url)).searchParams.get("tier") || "");
      return new Response("{}", { status: 202 });
    }),
  );
});

describe("deploy kick", () => {
  it("holds the stock and slow tiers back when the first call of a new version is the today tier", async () => {
    await kickFromSchedule(req, "today");
    expect(started).toEqual([]);
    expect(saved.get("build-feeds:deploy-kick:pending")?.value).toEqual({ tiers: ["stock", "slow"] });
  });

  it("starts them, once, when the today tier has finished its pass", async () => {
    await kickFromSchedule(req, "today");
    await kickAfterToday(req);
    expect(started.sort()).toEqual(["slow", "stock"]);
    // a later pass of the today tier, or a second server, starts nothing more
    await kickAfterToday(req);
    expect(started).toHaveLength(2);
  });

  it("starts nothing after the today tier when nothing was held back", async () => {
    await kickAfterToday(req);
    expect(started).toEqual([]);
  });

  it("starts the other two tiers at once when the first call is not the today tier", async () => {
    await kickFromSchedule(req, "stock");
    expect(started.sort()).toEqual(["slow", "today"]);
    expect(saved.has("build-feeds:deploy-kick:pending")).toBe(false);
  });

  it("does the kick once per version", async () => {
    await kickFromSchedule(req, "today");
    await kickFromSchedule(req, "today");
    await kickFromSchedule(req, "stock");
    expect(started).toEqual([]);
    expect(saved.get("build-feeds:deploy-kick:pending")?.value).toEqual({ tiers: ["stock", "slow"] });
  });
});
