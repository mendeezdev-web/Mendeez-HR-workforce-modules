import { beforeEach, describe, expect, it, vi } from "vitest";

// A closed range of the month is read from the GTech API once and kept as a shared saved copy, so a deploy (which starts a
// new server with nothing in memory) does not read it again. The open range is read every time.

const saved = new Map<string, { at: number; value: unknown; shared: boolean }>();
const fetched: string[] = [];
const timeouts: number[] = [];

vi.mock("@/lib/services/cache", () => ({ cached: async (_k: string, _t: number, fn: () => Promise<unknown>) => fn() }));
vi.mock("@/lib/services/feed-store", () => ({
  loadSaved: async (key: string, opts?: { shared?: boolean }) => {
    const hit = saved.get(key);
    return hit && hit.shared === Boolean(opts?.shared) ? { at: hit.at, value: hit.value } : null;
  },
  saveFeed: async (key: string, value: unknown, at: number, opts?: { shared?: boolean }) => {
    saved.set(key, { at, value, shared: Boolean(opts?.shared) });
  },
}));

const body = JSON.stringify([{ NetSale: 100, LocationName: "Shop A" }]);

async function freshServer() {
  vi.resetModules();
  return (await import("@/lib/api/bill-sales")).getBillSales;
}

describe("bill-wise sales parts", () => {
  beforeEach(() => {
    saved.clear();
    fetched.length = 0;
    timeouts.length = 0;
    process.env.GTECH_API_KEY = "test-key";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-19T08:00:00Z"));
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    timeoutSpy.mockImplementation((ms: number) => {
      timeouts.push(ms);
      return new AbortController().signal;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: URL) => {
        fetched.push(`${url.searchParams.get("DateFrom")}..${url.searchParams.get("DateTo")}`);
        return new Response(body, { status: 200 });
      }),
    );
  });

  it("reads the four closed ranges and the open one on a cold start", async () => {
    const getBillSales = await freshServer();
    const sales = await getBillSales();
    expect(fetched).toEqual(["12/01/2026..12/04/2026", "12/05/2026..12/08/2026", "12/09/2026..12/12/2026", "12/13/2026..12/16/2026", "12/17/2026..12/19/2026"]);
    expect(sales.total).toBe(500);
  });

  it("reads only the open range on a server that starts later (a deploy), from the shared copies", async () => {
    await (await freshServer())();
    fetched.length = 0;
    await (await freshServer())();
    expect(fetched).toEqual(["12/17/2026..12/19/2026"]);
  });

  it("gives closed ranges 90 seconds and the open range 45", async () => {
    await (await freshServer())();
    expect(timeouts).toEqual([90_000, 90_000, 90_000, 90_000, 45_000]);
  });

  it("saves the closed ranges as shared copies, under a key with the shape version", async () => {
    await (await freshServer())();
    const keys = [...saved.keys()];
    expect(keys).toHaveLength(4);
    for (const key of keys) {
      expect(key).toMatch(/^gl:bill-sales:part:v1:2026-12-/);
      expect(saved.get(key)?.shared).toBe(true);
    }
  });
});
