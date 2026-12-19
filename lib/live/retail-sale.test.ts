import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The Red November stock count is a feed of its own (15-minute timer). These tests use a clock we control and a small
// fake of the feed cache, so they check the wiring: how often each GTech statement runs, and that the stock rows still
// reach the board.

const SHOP = "10000000001";
const queries: string[] = [];
const store = new Map<string, { at: number; value: unknown }>();

vi.mock("@/lib/services/cache", () => ({
  cached: async (key: string, ttlSeconds: number, fn: () => Promise<unknown>) => {
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < ttlSeconds * 1000) return hit.value;
    const value = await fn();
    store.set(key, { at: Date.now(), value });
    return value;
  },
}));

vi.mock("@/lib/api/gtech", () => ({
  getPool: async () => ({
    request: () => ({
      timeout: 0,
      query: async (text: string) => {
        if (text.includes("FinishGoodsStockBalance")) {
          queries.push("stock");
          return { recordset: [{ loc: SHOP, dn: "R1", units: 7 }], recordsets: [[{ loc: SHOP, dn: "R1", units: 7 }]] };
        }
        queries.push("sales");
        return { recordsets: [[], [], []], recordset: [] };
      },
    }),
  }),
}));

vi.mock("@/lib/live/app-config", () => ({
  readAppConfig: async () => ({
    name: "Red November",
    from: "2026-11-01",
    launch: "2026-11-15",
    to: "2026-12-31",
    weekday_weights: {},
    months: {},
    stores: { [SHOP]: { name: "Test shop", targets: { "2026-12": 1_000_000 } } },
    territories: {},
    zones: { R1: "R" },
  }),
}));
vi.mock("@/lib/live/targets-config", () => ({ readTargetsConfig: async () => null }));
vi.mock("@/lib/live/fallback-state", () => ({ markFallback: () => {}, clearFallback: () => {} }));

const { getRetailSale } = await import("@/lib/live/retail-sale");

describe("retail sale board: red stock count", () => {
  beforeEach(() => {
    queries.length = 0;
    store.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T08:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("reads the stock count once and the sales statements on every rebuild of the board", async () => {
    await getRetailSale();
    expect(queries.filter((q) => q === "stock")).toHaveLength(1);
    expect(queries.filter((q) => q === "sales")).toHaveLength(1);

    // two minutes later the board is due again (its timer is a minute), the stock count is not (fifteen)
    vi.setSystemTime(new Date("2026-12-19T08:02:00Z"));
    await getRetailSale();
    expect(queries.filter((q) => q === "sales")).toHaveLength(2);
    expect(queries.filter((q) => q === "stock")).toHaveLength(1);

    // sixteen minutes after the first read the count is read again
    vi.setSystemTime(new Date("2026-12-19T08:16:00Z"));
    await getRetailSale();
    expect(queries.filter((q) => q === "stock")).toHaveLength(2);
  });

  it("puts the stock rows on the board", async () => {
    const board = await getRetailSale();
    const shop = board?.shops.find((s) => s.code === SHOP);
    expect(shop?.redLeft).toBe(7);
  });

  it("keeps a scoped board's count apart from the whole board's", async () => {
    await getRetailSale();
    await getRetailSale([SHOP]);
    expect(queries.filter((q) => q === "stock")).toHaveLength(2);
  });
});
