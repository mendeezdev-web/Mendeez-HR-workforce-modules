import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WebsiteProduct } from "@/lib/types";

// The daily category order with the store and the settings in memory: the switch, what it leaves alone, and one failure.
const docs = vi.hoisted(() => new Map<string, { value: unknown; updated_at: string }>());
const s = vi.hoisted(() => ({ sent: [] as { id: string; order: string[] }[], fail: "", unread: "" }));
vi.mock("@/lib/services/cache", () => ({ invalidatePrefix: () => {} }));
vi.mock("@/lib/live/config-history", () => ({ recordConfigChange: async () => true }));
vi.mock("@/lib/live/app-config", () => ({
  readAppConfigRow: async (key: string) => docs.get(key) ?? null,
  writeAppConfigIf: async (key: string, value: unknown) => {
    docs.set(key, { value, updated_at: "v2" });
    return true;
  },
}));
vi.mock("@/lib/api/shopify", () => ({ shopifyGraph: async () => ({ c0: { id: "gid://x/9", handle: "new-arrivals", title: "New In", sortOrder: "MANUAL", updatedAt: "", productsCount: { count: 2 } } }) }));
const product = (n: number, stock: number): WebsiteProduct => ({ id: `gid://shopify/Product/${n}`, handle: `p${n}`, title: `P${n}`, stock, live: true, created: "2026-01-01", sizes: [1, 1], sold: 0, outlet: false });
vi.mock("@/lib/live/website", () => ({
  menuCategories: async () => [["pants", true], ["sale", true], ["keychains", false], ["tidy", true]].map(([handle, manual], i) => ({ id: `gid://x/${i}`, handle, title: handle, manual, count: 2, updatedAt: "", showing: 0 })),
  readCategory: async (handle: string) => {
    if (handle === s.unread) throw new Error("Shopify is busy");
    return handle === "tidy" ? [product(2, 9), product(1, 0)] : [product(1, 0), product(2, 9)];
  },
}));
vi.mock("@/lib/live/shopify-write", () => ({
  reorderCategory: async (_by: string, input: { id: string; title: string; order: string[] }) => {
    if (input.title === s.fail) return { ok: false, id: 1, error: "Shopify refused it." };
    s.sent.push(input);
    return { ok: true };
  },
}));

const { categoryOrderSwitch, runCategoryOrder, switchCategoryOrder } = await import("@/lib/live/category-order");
const { GET } = await import("@/app/api/cron/category-order/route");
vi.mock("@/lib/cron/job-log", () => ({ logged: (_n: string, h: unknown) => h }));
const ATA = "ata@mendeez.com";

beforeEach(() => {
  docs.clear();
  Object.assign(s, { sent: [], fail: "", unread: "" });
  vi.stubEnv("CRON_SECRET", "s3cret");
});

describe("the switch", () => {
  it("is off until Ata turns it on, and nobody else can", async () => {
    expect(await runCategoryOrder()).toMatchObject({ state: "off", changed: [] });
    expect(await switchCategoryOrder("techmaster@mendeez.com", true)).toContain("Only Ata");
    expect((await categoryOrderSwitch()).on).toBe(false);
    expect(await switchCategoryOrder(ATA, true)).toBe("");
    expect(await categoryOrderSwitch()).toMatchObject({ on: true, by: ATA });
  });
});

describe("a run", () => {
  beforeEach(() => switchCategoryOrder(ATA, true));
  it("orders the menu categories and New In, and leaves alone Sale, what Shopify sorts and what is right already", async () => {
    const run = await runCategoryOrder();
    expect(run).toMatchObject({ state: "done", same: 1, failed: [] });
    expect(s.sent.map((x) => [x.id, x.order]).sort()).toEqual([["gid://x/0", ["2", "1"]], ["gid://x/9", ["2", "1"]]]);
  });
  it("a dry run says what would change and sends nothing, also while it is off", async () => {
    await switchCategoryOrder(ATA, false);
    const run = await runCategoryOrder({ dryRun: true });
    expect(run).toMatchObject({ state: "dry_run", same: 1 });
    expect(run.changed).toHaveLength(2);
    expect(s.sent).toEqual([]);
  });
  it("goes on after one category failed, and the route says which", async () => {
    s.fail = "New In";
    s.unread = "pants";
    const res = await GET(new Request("https://x.test/api/cron/category-order", { headers: { authorization: "Bearer s3cret" } }));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toContain("New In: Shopify refused it.");
    expect(body.error).toContain("pants: Shopify is busy");
    expect(body.same).toBe(1);
  });
  it("starts nothing new when its time is up", async () => {
    expect((await runCategoryOrder({ budgetMs: -1 })).failed).toHaveLength(3);
    expect(s.sent).toEqual([]);
  });
  it("the route refuses a call without the secret", async () => {
    expect((await GET(new Request("https://x.test/api/cron/category-order"))).status).toBe(401);
  });
});
