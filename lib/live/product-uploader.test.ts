import { beforeEach, describe, expect, it, vi } from "vitest";

// Batches on a store and a database in memory: drafts once, publishing once, and the stamp only when something went live.
vi.mock("@/lib/api/shopify", async () => (await import("@/lib/testing/fake-shopify")).fakeShopify);
vi.mock("@/lib/api/db", async () => (await import("@/lib/testing/fake-db")).fakeDb);
vi.mock("@/lib/access", () => ({ person: () => ({ role: "ecom_ops" }), canOpen: () => true }));
vi.mock("@/lib/session", () => ({ isReadOnlyRole: () => false }));
vi.mock("@/lib/services/cache", () => ({ cached: (_k: string, _t: number, fn: () => unknown) => fn(), invalidatePrefix: () => {} }));
vi.mock("@/lib/live/claude-check", () => ({ askClaudeJson: async () => ({ ok: false, error: "off" }) }));
vi.mock("@/lib/live/app-config", () => ({ readAppConfig: async () => null }));
const central = vi.hoisted(() => ({ units: 5 }));
vi.mock("@/lib/live/stock-lookup-feed", () => ({
  getStockLookup: async () => ({ refreshed_at: "now", variants: [{ key: "A|NAVY", sizes: { M: "1000001" }, loc: { "00100020001": { q: central.units, sz: { M: central.units } } } }, { key: "B|NAVY", sizes: { M: "1000002" }, loc: { "00100020001": { q: 5, sz: { M: 5 } } } }] }),
}));
vi.mock("@/lib/constants", async (real) => ({ ...(await real<object>()), SHOPIFY_READ_BACK_WAITS_MS: [0] }));

import { resetStore, store } from "@/lib/testing/fake-shopify";
import { broken, resetDb, table } from "@/lib/testing/fake-db";
import { createDrafts, getBatch, markUndone, publishBatch } from "@/lib/live/product-uploader";
import { undoChange } from "@/lib/live/shopify-write";

const ATA = "ata@mendeez.com";
const row = (id: number, position: number, key: string) => ({ id, batch_id: 1, position, key, design: key.split("|")[0], colour: "Navy", title: `Boxer ${key}`, product_type: "Trunks", price: 1490, compare_at: null, tags: [], fabric: "", factory: false, description_in: "", on_hand: 5, gtech_name: "", rule_block: [], rule_approve: [], rule_warn: [], ai_verdict: null, status: "ready", shopify_id: null, handle: null, note: null, live_at: null, error: null });
const header = () => table("app_upload_batches")[0];
const picture = () => { for (const p of store.products.values()) p.media.nodes = [{ id: `${p.id}/img`, alt: "", mediaContentType: "IMAGE" }]; };

beforeEach(() => {
  resetStore();
  resetDb();
  central.units = 5;
  vi.spyOn(console, "error").mockImplementation(() => {});
  table("app_upload_batches").push({ id: 1, label: "", by: "desk@example.com", at: "", status: "checked", stock_at: null, drafted_at: null, drafted_by: null, approval_by: null, approval_at: null, publishing_at: null, publishing_by: null });
  table("app_upload_products").push(row(11, 0, "A|NAVY"), row(12, 1, "B|NAVY"));
  table("app_upload_product_sizes").push({ product_id: 11, position: 0, size: "M", barcode: "1000001" }, { product_id: 12, position: 0, size: "M", barcode: "1000002" });
});

describe("an uploader batch", () => {
  it("does not start the drafts while the log is missing, so the batch is not used up", async () => {
    broken.set("app_shopify_changes", "all");
    expect(await createDrafts(1, ATA)).toMatchObject({ error: expect.stringContaining("0025") });
    expect(header().drafted_at).toBeNull();
    expect(store.sent).toEqual([]);
  });

  it("two presses on Create drafts make each draft once", async () => {
    const both = await Promise.all([createDrafts(1, ATA), createDrafts(1, ATA)]);
    expect(both.filter((r) => "ok" in r)).toEqual([{ ok: 2, failed: 0 }]);
    expect(store.products.size).toBe(2);
  });

  it("two presses on Publish run once, and the second is told", async () => {
    await createDrafts(1, ATA);
    picture();
    const both = await Promise.all([publishBatch(1, ATA), publishBatch(1, ATA)]);
    expect(both.filter((r) => "published" in r)).toEqual([{ published: 2, left: 0 }]);
    expect(both.filter((r) => "error" in r)).toHaveLength(1);
    expect(store.sent.filter((s) => s === "publishablePublish")).toHaveLength(2);
    expect(header()).toMatchObject({ status: "live", approval_by: ATA, publishing_at: null });
  });

  it("stamps nobody when nothing was published", async () => {
    await createDrafts(1, ATA);
    expect(await publishBatch(1, ATA)).toEqual({ published: 0, left: 2 });
    expect(header()).toMatchObject({ status: "drafts", approval_by: null, approval_at: null, publishing_at: null });
    expect((await getBatch(1))!.products[0].note).toContain("No picture yet");
  });

  it("publishes what is ready and leaves the rest as drafts with the reason", async () => {
    await createDrafts(1, ATA);
    picture();
    central.units = 0;
    expect(await publishBatch(1, ATA)).toEqual({ published: 1, left: 1 });
    expect((await getBatch(1))!.products.map((p) => p.status)).toEqual(["draft", "live"]);
  });

  it("an undo puts the row back to draft, and it can be published again", async () => {
    await createDrafts(1, ATA);
    picture();
    await publishBatch(1, ATA);
    const change = table("app_shopify_changes").find((c) => c.kind === "publish")!;
    expect((await undoChange(ATA, change.id as number)).ok).toBe(true);
    await markUndone(change as never);
    expect(header().status).toBe("drafts");
    expect((await getBatch(1))!.products[0].status).toBe("draft");
    expect(await publishBatch(1, ATA)).toEqual({ published: 1, left: 0 });
  });

  it("a login that may not publish changes nothing", async () => {
    await createDrafts(1, ATA);
    picture();
    expect(await publishBatch(1, "desk@example.com")).toEqual({ published: 0, left: 2 });
    expect([...store.products.values()].some((p) => p.online)).toBe(false);
    expect(header().approval_by).toBeNull();
  });
});
