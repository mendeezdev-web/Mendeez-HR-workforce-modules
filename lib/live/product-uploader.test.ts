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
  getStockLookup: async () => ({ refreshed_at: "now", variants: [{ key: "A|NAVY", sizes: { M: "1000001" }, loc: { "00100020001": { q: central.units, sz: { M: central.units } } } }, { key: "B|NAVY", sizes: { M: "1000002" }, loc: { "00100020001": { q: 5, sz: { M: 5 } } } }, { key: "C|NAVY", sizes: { FREE: "1000003" }, loc: { "00100020001": { q: 5, sz: { FREE: 5 } } } }] }),
}));
vi.mock("@/lib/constants", async (real) => ({ ...(await real<object>()), SHOPIFY_READ_BACK_WAITS_MS: [0] }));

import { addProduct, resetStore, store } from "@/lib/testing/fake-shopify";
import { broken, resetDb, table } from "@/lib/testing/fake-db";
import { jpeg } from "@/lib/testing/jpeg";
import { TEMPLATE_COLUMNS } from "@/lib/constants";
import { addDraftPhoto, checkSheet, createDrafts, draftViews, getBatch, markUndone, publishBatch, removeDraftPhoto, sendBack, sendForApproval, waitingBatches } from "@/lib/live/product-uploader";
import { undoChange } from "@/lib/live/shopify-write";

const ATA = "ata@mendeez.com";
const SUFYAN = "planning@mendeez.com";
const TABISH = "creative@example.com";
/** What the page gives Sufyan: every draft, with its last-change time. */
const picks = async () => {
  const batch = (await getBatch(1))!;
  const views = (await draftViews(batch))!;
  return batch.products.flatMap((p, position) => (p.status === "draft" ? [{ position, seen: views.get(p.shopify_id!)!.updated_at }] : []));
};
const approve = async (over: Partial<Parameters<typeof publishBatch>[2]> = {}, who = SUFYAN) => publishBatch(1, who, { picks: await picks(), checks: ["pictures", "details", "pricing"], ...over });
const ready = async () => {
  await createDrafts(1, TABISH);
  picture();
  expect(await sendForApproval(1, TABISH)).toBeNull();
};
const row = (id: number, position: number, key: string) => ({ id, batch_id: 1, position, key, design: key.split("|")[0], colour: "Navy", title: `Boxer ${key}`, product_type: "Trunks", price: 1490, compare_at: null, tags: [], fabric: "", factory: false, description_in: "", on_hand: 5, gtech_name: "", rule_block: [], rule_approve: [], rule_warn: [], ai_verdict: null, status: "ready", size_chart: "gid://shopify/Page/1", shopify_id: null, handle: null, note: null, live_at: null, error: null });
const header = () => table("app_upload_batches")[0];
const picture = () => { for (const p of store.products.values()) p.media.nodes = [{ id: `${p.id}/img`, alt: "", mediaContentType: "IMAGE" }]; };

beforeEach(() => {
  resetStore();
  resetDb();
  central.units = 5;
  vi.spyOn(console, "error").mockImplementation(() => {});
  table("app_upload_batches").push({ id: 1, label: "", by: "desk@example.com", at: "", status: "checked", stock_at: null, drafted_at: null, drafted_by: null, approval_by: null, approval_at: null, publishing_at: null, publishing_by: null, prepared_by: null, prepared_at: null, sent_back: "" });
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

  it("two presses on Approve run once, and the second is told", async () => {
    await ready();
    const both = await Promise.all([approve(), approve()]);
    expect(both.filter((r) => "published" in r)).toEqual([{ published: 2, left: 0 }]);
    expect(both.filter((r) => "error" in r)).toHaveLength(1);
    expect(store.sent.filter((s) => s === "publishablePublish")).toHaveLength(2);
    expect(header()).toMatchObject({ status: "live", approval_by: SUFYAN, publishing_at: null });
  });

  it("stamps nobody when nothing was published", async () => {
    await ready();
    for (const p of store.products.values()) p.media.nodes = [];
    expect(await approve()).toEqual({ published: 0, left: 2 });
    expect(header()).toMatchObject({ status: "drafts", approval_by: null, approval_at: null, publishing_at: null });
    expect((await getBatch(1))!.products[0].note).toContain("No picture yet");
  });

  it("publishes what is ready and leaves the rest as drafts with the reason", async () => {
    await ready();
    central.units = 0;
    expect(await approve()).toEqual({ published: 1, left: 1 });
    expect((await getBatch(1))!.products.map((p) => p.status)).toEqual(["draft", "live"]);
  });

  it("a product that was not ticked stays a draft", async () => {
    await ready();
    expect(await approve({ picks: (await picks()).slice(1) })).toEqual({ published: 1, left: 1 });
    expect((await getBatch(1))!.products.map((p) => p.status)).toEqual(["draft", "live"]);
  });

  it("a product that was changed after Sufyan looked is not published", async () => {
    await ready();
    const looked = await picks();
    [...store.products.values()][0].updatedAt = "later";
    expect(await approve({ picks: looked })).toEqual({ published: 1, left: 1 });
    expect((await getBatch(1))!.products[0].note).toContain("changed in Shopify after");
  });

  it("an undo puts the row back to draft, and it can be published again", async () => {
    await ready();
    await approve();
    const change = table("app_shopify_changes").find((c) => c.kind === "publish")!;
    expect((await undoChange(ATA, change.id as number)).ok).toBe(true);
    await markUndone(change as never);
    expect(header().status).toBe("drafts");
    expect((await getBatch(1))!.products[0].status).toBe("draft");
    expect(await approve({ picks: (await picks()).slice(0, 1) })).toEqual({ published: 1, left: 0 });
  });
});

describe("the approval step", () => {
  const nothingLive = () => {
    expect([...store.products.values()].some((p) => p.online)).toBe(false);
    expect(header().approval_by).toBeNull();
  };
  it("nobody but Sufyan approves, not Ata and not who prepared it", async () => {
    await ready();
    for (const who of [ATA, TABISH]) expect(await approve({}, who)).toEqual({ error: expect.stringContaining("Only Sufyan") });
    nothingLive();
  });
  it("needs all three ticks and at least one product", async () => {
    await ready();
    expect(await approve({ checks: ["pictures", "details"] })).toEqual({ error: expect.stringContaining("Tick all three") });
    expect(await approve({ picks: [] })).toEqual({ error: expect.stringContaining("Tick the products") });
    nothingLive();
  });
  it("a batch that was not sent cannot be approved", async () => {
    await createDrafts(1, TABISH);
    picture();
    expect(await approve()).toEqual({ error: expect.stringContaining("not sent for approval") });
    nothingLive();
  });
  it("Sufyan does not approve a batch Sufyan made the drafts of, and cannot send one", async () => {
    await createDrafts(1, SUFYAN);
    picture();
    expect(await sendForApproval(1, SUFYAN)).toEqual({ error: expect.stringContaining("Somebody else") });
    expect(await sendForApproval(1, TABISH)).toBeNull();
    expect(await approve()).toEqual({ error: expect.stringContaining("prepared this batch yourself") });
    nothingLive();
  });
  it("is not sent while a draft has no photo, and only once", async () => {
    await createDrafts(1, TABISH);
    expect(await sendForApproval(1, TABISH)).toEqual({ error: expect.stringContaining("Add a photo first") });
    picture();
    expect(await sendForApproval(1, TABISH)).toBeNull();
    expect(await sendForApproval(1, TABISH)).toEqual({ error: expect.stringContaining("already sent") });
    expect((await waitingBatches())!.map((b) => b.id)).toEqual([1]);
  });
  it("goes back with the reason, and can be sent again", async () => {
    await ready();
    expect(await sendBack(1, "bad")).toEqual({ error: expect.stringContaining("full sentence") });
    expect(await sendBack(1, "The first photo is too dark.")).toBeNull();
    expect(await getBatch(1)).toMatchObject({ sent_back: "The first photo is too dark." });
    expect(await approve()).toEqual({ error: expect.stringContaining("not sent for approval") });
    expect(await sendForApproval(1, TABISH)).toBeNull();
    expect((await getBatch(1))!.sent_back).toBeUndefined();
  });
  it("a photo is checked, put on the draft and taken off again", async () => {
    vi.stubGlobal("fetch", async (url: string) => {
      if (url !== "https://upload.example/file") throw new Error(`a test must not call ${url}`);
      return new Response("", { status: 201 });
    });
    await createDrafts(1, TABISH);
    const photo = (bytes: Buffer) => addDraftPhoto(TABISH, { batch: 1, position: 0, contentType: "image/jpeg", bytes });
    expect(await photo(jpeg(1500, 1000))).toEqual({ error: expect.stringContaining("portrait") });
    expect(await photo(jpeg(1000, 1500))).toEqual({ message: "The photo is on the draft." });
    const on = () => [...store.products.values()][0].media.nodes;
    expect(on()).toEqual([expect.objectContaining({ alt: "Boxer A|NAVY-MENDEEZ-Trunks" })]);
    expect(await removeDraftPhoto(TABISH, { batch: 1, position: 0, photo: on()[0].id })).toBeNull();
    expect(on()).toEqual([]);
    vi.unstubAllGlobals();
  });
});

describe("checking a sheet", () => {
  const sheet = (n: number, type = "Trunks", code = "A") => [TEMPLATE_COLUMNS.join(","), ...Array.from({ length: n }, () => `${code},Navy,Classic,Boxer,${type},1490,,Jersey,no,boxer,`)].join("\n");
  const check = async (text: string) => {
    const r = await checkSheet(text, TABISH, "");
    return "error" in r ? r : (await getBatch(r.id))!.products[0];
  };
  const withChart = (id: string, value: string) => addProduct(id, { metafields: [{ namespace: "custom", key: "size_chart", value }] });

  it("takes up to 15 rows", async () => {
    withChart("1", "gid://shopify/Page/1");
    expect(await check(sheet(16))).toEqual({ error: "Up to 15 rows at a time. This sheet has 16." });
    expect(await checkSheet(sheet(15), TABISH, "")).toHaveProperty("id");
  });
  it("gives the row the size chart its product type uses most", async () => {
    withChart("1", "gid://shopify/Page/1");
    withChart("2", "gid://shopify/Page/2");
    withChart("3", "gid://shopify/Page/2");
    expect(await check(sheet(1))).toMatchObject({ status: "ready", size_chart: "gid://shopify/Page/2" });
  });
  it("blocks a row when no size chart is known for its type", async () => {
    expect(await check(sheet(1))).toMatchObject({ status: "blocked", rules: { block: [expect.stringContaining('No size chart is known for "Trunks"')] } });
  });
  it("a product with one size needs none", async () => {
    expect(await check(sheet(1, "Socks", "C"))).toMatchObject({ status: "ready", size_chart: "" });
  });
  it("checks nothing when the size charts cannot be read, or before migration 0026", async () => {
    store.chartsDown = true;
    expect(await check(sheet(1))).toEqual({ error: expect.stringContaining("size charts could not be read") });
    broken.set("app_upload_products", "all");
    expect(await check(sheet(1))).toEqual({ error: expect.stringContaining("0026") });
  });
});
