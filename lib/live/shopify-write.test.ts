import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DraftInput, ShopifyChange } from "@/lib/types";

// The write engine on a store in memory: what it refuses, what it logs, a double press, a failed log, a read-back that
// does not match, and undo. Nothing here reaches Shopify or the database.
vi.mock("@/lib/api/shopify", async () => (await import("@/lib/testing/fake-shopify")).fakeShopify);
vi.mock("@/lib/api/db", async () => (await import("@/lib/testing/fake-db")).fakeDb);
vi.mock("@/lib/access", () => ({ person: () => ({ role: "ecom_ops" }), canOpen: (email: string) => email !== "shop@example.com" }));
vi.mock("@/lib/session", () => ({ isReadOnlyRole: (email: string) => email === "looks@example.com" }));
vi.mock("@/lib/services/cache", () => ({ cached: (_k: string, _t: number, fn: () => unknown) => fn(), invalidatePrefix: () => {} }));
vi.mock("@/lib/constants", async (real) => ({ ...(await real<object>()), SHOPIFY_READ_BACK_WAITS_MS: [0, 0], SHOPIFY_JOB_WAITS_MS: [0, 0] }));

import { addProduct, resetStore, store } from "@/lib/testing/fake-shopify";
import { broken, resetDb, table } from "@/lib/testing/fake-db";
import { changeDraftPhotos, createDraft, deleteDraft, publishProduct, reorderCategory, scopeProblem, undoChange } from "@/lib/live/shopify-write";

const LOG = "app_shopify_changes";
const ATA = "ata@mendeez.com";
const SUFYAN = "planning@mendeez.com";
const ALL = ["pictures", "details", "pricing"];
const DESK = "desk@example.com";
const log = () => table(LOG) as unknown as ShopifyChange[];
const publish = (p: { id: string; title: string; updatedAt: string }, email = SUFYAN) => publishProduct(email, { id: p.id, title: p.title, seen: p.updatedAt, checks: ALL });
const draft: DraftInput = {
  title: "Jacquard Boxer - Navy",
  productType: "Trunks",
  tags: ["boxer"],
  descriptionHtml: "<p>Soft.</p>",
  seo: { title: "t", description: "d" },
  metafields: [],
  variants: [{ size: "L", barcode: "1000002", price: 1490, compareAt: null }, { size: "M", barcode: "1000001", price: 1490, compareAt: 1990 }],
};
const make = (email = DESK) => createDraft(email, { batch: 7, row: "UW|NAVY", draft });

beforeEach(() => {
  resetStore();
  resetDb();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("publishing", () => {
  it("writes alt text, status and website, reads it back, and logs before and after", async () => {
    const p = addProduct("1");
    const r = await publish(p);
    expect(r).toMatchObject({ ok: true, changed: true, note: "" });
    expect(store.products.get(p.id)).toMatchObject({ status: "ACTIVE", online: true });
    expect(store.products.get(p.id)!.media.nodes[0].alt).toBe("Product 1-MENDEEZ-Trunks");
    expect(log()).toHaveLength(1);
    expect(log()[0]).toMatchObject({ kind: "publish", status: "done", by: SUFYAN, by_role: "ecom_ops", before: { status: "DRAFT", on_website: false }, live: { status: "ACTIVE", on_website: true } });
  });

  it("writes nothing when the log cannot be written", async () => {
    const p = addProduct("1");
    broken.set(LOG, "insert");
    const r = await publish(p);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("0025_shopify_changes.sql") });
    expect(store.sent).toEqual([]);
  });

  it("writes nothing when the copy of the product cannot be kept in the log", async () => {
    const p = addProduct("1");
    broken.set(LOG, "update");
    expect(await publish(p)).toMatchObject({ ok: false, error: expect.stringContaining("Nothing was written") });
    expect(store.sent).toEqual([]);
  });

  it("a double press at the same moment runs once", async () => {
    const p = addProduct("1");
    const both = await Promise.all([publish(p), publish(p)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(store.sent.filter((s) => s === "publishablePublish")).toHaveLength(1);
  });

  it("a second press while the first is writing is refused, and one after it writes nothing", async () => {
    const p = addProduct("1");
    const seen = { ...p };
    let second: Awaited<ReturnType<typeof publish>> | undefined;
    store.during = async (name) => {
      if (name === "productUpdate" && !second) second = await publish(seen);
    };
    expect((await publish(seen)).ok).toBe(true);
    expect(second).toMatchObject({ ok: false, error: expect.stringContaining("right now") });
    const sent = store.sent.length;
    expect(await publish(seen)).toMatchObject({ ok: false, repeat: true });
    expect(store.sent).toHaveLength(sent);
  });

  it("marks it failed and says what is live when Shopify accepts a change and does not do it", async () => {
    const p = addProduct("1");
    store.fail.set("publishablePublish", "ignore");
    const r = await publish(p);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("on_website is false, not true") });
    expect(log()[0]).toMatchObject({ status: "failed", live: { status: "ACTIVE", on_website: false } });
  });

  it("goes by what is live, not by a lost answer", async () => {
    const p = addProduct("1");
    store.fail.set("publishablePublish", "error-after");
    expect(await publish(p)).toMatchObject({ ok: true, changed: true });
    expect(log()[0].status).toBe("done");
  });

  it("stops before the website when the alt text is refused, and can be tried again", async () => {
    const p = addProduct("1");
    store.fail.set("fileUpdate", "refuse");
    expect(await publish(p)).toMatchObject({ ok: false, error: expect.stringContaining("fileUpdate was refused") });
    expect(store.products.get(p.id)).toMatchObject({ status: "DRAFT", online: false });
    store.fail.clear();
    expect((await publish(p)).ok).toBe(true);
  });

  it("refuses a product that changed after the person looked at it", async () => {
    const p = addProduct("1");
    expect(await publishProduct(SUFYAN, { id: p.id, title: p.title, seen: "older", checks: ALL })).toMatchObject({ ok: false, error: expect.stringContaining("changed in Shopify after") });
    expect(store.sent).toEqual([]);
  });

  it("says so when the result cannot be logged, and does not hide that it is live", async () => {
    const p = addProduct("1");
    store.during = (name) => void (name === "publishablePublish" && broken.set(LOG, "update"));
    expect(await publish(p)).toMatchObject({ ok: true, note: expect.stringContaining('still says "planned"') });
  });

  it("takes over from a run that died", async () => {
    const p = addProduct("1");
    const [stuck] = await (await import("@/lib/testing/fake-db")).fakeDb.dbInsert(LOG, [{ key: "x", kind: "publish", target: p.id }]);
    expect((await publish(p)).ok).toBe(false);
    log().find((r) => r.id === stuck.id)!.created_at = "2026-01-01T00:00:00Z";
    expect((await publish(p)).ok).toBe(true);
    expect(log().find((r) => r.id === stuck.id)!.status).toBe("failed");
  });
});

describe("who may, and with which permissions", () => {
  it("only Sufyan publishes, Ata does not; a login that only looks and a login without the screen write nothing", async () => {
    const p = addProduct("1");
    for (const r of [await publish(p, DESK), await publish(p, ATA), await make("looks@example.com"), await make("shop@example.com")]) expect(r).toMatchObject({ ok: false, error: expect.stringContaining("Your login") });
    expect(store.sent).toEqual([]);
    expect(log()).toEqual([]);
  });

  it("writes nothing unless pictures, details and price are all approved, and logs what was approved", async () => {
    const p = addProduct("1");
    for (const checks of [[], ["pictures", "details"], ["pictures", "pricing", "x"]]) expect(await publishProduct(SUFYAN, { id: p.id, title: p.title, seen: p.updatedAt, checks })).toMatchObject({ ok: false, error: expect.stringContaining("must all be approved") });
    expect(store.sent).toEqual([]);
    await publish(p);
    expect(log()[0].plan.approved).toEqual(ALL);
  });

  it("refuses everything while the key can change orders", async () => {
    store.scopes.push("write_orders");
    expect(await publish(addProduct("1"))).toMatchObject({ ok: false, error: expect.stringContaining("write_orders") });
    expect(store.sent).toEqual([]);
    for (const s of ["write_order_edits", "write_draft_orders"]) expect(scopeProblem([...store.scopes.filter((x) => x !== "write_orders"), s], "publish")).toContain(s);
  });

  it("names the permission that is missing", async () => {
    store.scopes = ["write_products"];
    expect(await publish(addProduct("1"))).toMatchObject({ ok: false, error: expect.stringContaining("write_publications and write_files") });
  });
});

describe("drafts", () => {
  it("creates a draft with its sizes, once per row of a batch", async () => {
    const r = await make();
    expect(r).toMatchObject({ ok: true, live: { status: "DRAFT", sizes: [{ barcode: "1000001", price: 1490, was: 1990 }, { barcode: "1000002", price: 1490, was: null }] } });
    expect(await make()).toMatchObject({ ok: false, repeat: true });
    expect(store.products.size).toBe(1);
  });

  it("gives the draft its size chart, and fails when Shopify does not keep it", async () => {
    const chart = "gid://shopify/Page/7";
    await createDraft(DESK, { batch: 7, row: "x", draft: { ...draft, sizeChart: chart } });
    expect(log()[0].live).toMatchObject({ size_chart: chart });
  });

  it("removes the half-made draft when the sizes fail, and logs both", async () => {
    store.fail.set("productVariantsBulkCreate", "refuse");
    expect(await make()).toMatchObject({ ok: false, error: expect.stringContaining("half-made draft was removed") });
    expect(store.products.size).toBe(0);
    expect(log().map((r) => [r.kind, r.status])).toEqual([["draft_create", "failed"], ["draft_delete", "done"]]);
  });

  it("never deletes a product that is not a draft", async () => {
    const p = addProduct("1", { status: "ACTIVE" });
    expect(await deleteDraft(DESK, { id: p.id, title: p.title })).toMatchObject({ ok: false, error: expect.stringContaining("not a draft") });
    expect(store.products.size).toBe(1);
  });
});

describe("the photos of a draft", () => {
  const FILE = "gid://shopify/MediaImage/f9";
  const alts = (id: string) => store.products.get(id)!.media.nodes.map((m) => m.id);
  const add = (p: { id: string; title: string }) => changeDraftPhotos(DESK, { id: p.id, title: p.title, batch: 1, add: { file: FILE, alt: "Boxer" } });
  beforeEach(() => void store.files.set(FILE, { id: FILE, alt: "Boxer", fileStatus: "READY", image: null }));

  it("adds one, takes one off, and undoes both", async () => {
    const p = addProduct("1");
    const first = p.media.nodes[0].id;
    expect(await add(p)).toMatchObject({ ok: true, changed: true });
    expect(await changeDraftPhotos(DESK, { id: p.id, title: p.title, batch: 1, remove: first })).toMatchObject({ ok: true });
    expect(alts(p.id)).toEqual([FILE]);
    expect((await undoChange(DESK, log()[1].id)).ok).toBe(true);
    expect((await undoChange(DESK, log()[0].id)).ok).toBe(true);
    expect(alts(p.id)).toEqual([first]);
  });
  it("never touches a product that is on the website", async () => {
    expect(await add(addProduct("1", { status: "ACTIVE" }))).toMatchObject({ ok: false, error: expect.stringContaining("not a draft") });
    expect(store.sent).toEqual([]);
  });
  it("an undo is refused once the product is on the website", async () => {
    const p = addProduct("1");
    await add(p);
    store.products.get(p.id)!.status = "ACTIVE";
    expect(await undoChange(DESK, log()[0].id)).toMatchObject({ ok: false, error: expect.stringContaining("changed in Shopify after") });
  });
});

describe("undo", () => {
  it("takes a product off the website and puts the alt text and status back", async () => {
    const p = addProduct("1");
    await publish(p);
    expect((await undoChange(ATA, log()[0].id)).ok).toBe(true);
    expect(store.products.get(p.id)).toMatchObject({ status: "DRAFT", online: false });
    expect(store.products.get(p.id)!.media.nodes[0].alt).toBe("");
    expect(log().map((r) => [r.status, r.undo_of])).toEqual([["undone", null], ["done", log()[0].id]]);
    expect(await undoChange(ATA, log()[0].id)).toMatchObject({ ok: false, error: expect.stringContaining("already undone") });
    // and it can be published again
    expect((await publish(store.products.get(p.id)!)).ok).toBe(true);
  });

  it("refuses when somebody changed the product since", async () => {
    const p = addProduct("1");
    await publish(p);
    store.products.get(p.id)!.status = "ARCHIVED";
    const sent = store.sent.length;
    expect(await undoChange(ATA, log()[0].id)).toMatchObject({ ok: false, error: expect.stringContaining("changed in Shopify after") });
    expect(store.sent).toHaveLength(sent);
    expect(log()[0].status).toBe("done");
  });

  it("deletes a draft it made, unless somebody worked on it", async () => {
    await make();
    const p = [...store.products.values()][0];
    p.media.nodes.push({ id: "gid://shopify/MediaImage/5", alt: "", mediaContentType: "IMAGE" });
    expect((await undoChange(DESK, log()[0].id)).ok).toBe(false);
    p.media.nodes = [];
    expect((await undoChange(DESK, log()[0].id)).ok).toBe(true);
    expect(store.products.size).toBe(0);
  });

  it("is refused for a login that may not make the change", async () => {
    await publish(addProduct("1"));
    expect(await undoChange(DESK, log()[0].id)).toMatchObject({ ok: false, error: expect.stringContaining("Your login") });
  });
});

describe("the order of a category", () => {
  const ID = "gid://shopify/Collection/5";
  const JOB = "job: category order";
  const gid = (n: string) => `gid://shopify/Product/${n}`;
  const shown = () => store.collections.get(ID)!.order.map((id) => id.split("/").pop()).join("");
  const sort = (order: string, email = JOB) => reorderCategory(email, { id: ID, title: "Pants", order: order.split("") });
  beforeEach(() => void store.collections.set(ID, { title: "Pants", sortOrder: "MANUAL", order: ["1", "2", "3", "4"].map(gid) }));

  it("moves the products, reads the order back and logs both", async () => {
    expect(await sort("3142")).toMatchObject({ ok: true, changed: true });
    expect(shown()).toBe("3142");
    expect(log()[0]).toMatchObject({ kind: "category_order", status: "done", by: JOB, before: { order: ["1", "2", "3", "4"] }, live: { order: ["3", "1", "4", "2"] } });
  });
  it("goes back to an order it had before, on a later day", async () => {
    for (const o of ["3142", "1234", "3142"]) expect(await sort(o)).toMatchObject({ ok: true, changed: true });
    expect(shown()).toBe("3142");
  });
  it("leaves a category alone that Shopify orders, that is gone, or whose products are not the ones that were read", async () => {
    expect(await sort("312")).toMatchObject({ ok: false, error: expect.stringContaining("came into the category") });
    store.collections.get(ID)!.sortOrder = "CREATED_DESC";
    expect(await sort("3142")).toMatchObject({ ok: false, error: expect.stringContaining("by itself") });
    store.collections.clear();
    expect(await sort("3142")).toMatchObject({ ok: false, error: expect.stringContaining("no longer") });
    expect(store.sent).toEqual([]);
  });
  it("says it failed when Shopify accepts the moves and does not do them", async () => {
    store.fail.set("collectionReorderProducts", "ignore");
    expect(await sort("3142")).toMatchObject({ ok: false });
    expect(log()[0].status).toBe("failed");
  });
  it("only the job and Ata may, and Ata can put it back unless somebody changed it since", async () => {
    expect(await sort("3142", DESK)).toMatchObject({ ok: false, error: expect.stringContaining("Your login") });
    await sort("3142");
    const id = log()[0].id;
    expect(await undoChange(DESK, id)).toMatchObject({ ok: false });
    expect(await undoChange(ATA, id)).toMatchObject({ ok: true });
    expect(shown()).toBe("1234");
    await sort("4321");
    store.collections.get(ID)!.order.reverse().push(gid("9"));
    expect(await undoChange(ATA, log().at(-1)!.id)).toMatchObject({ ok: false, error: expect.stringContaining("after this change") });
  });
});
