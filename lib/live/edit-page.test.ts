import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditAuto, EditPhoto, ShopifyChange } from "@/lib/types";

// The Edit photos from upload to page, on a store and a database in memory: the old photo stays on every failure, the
// rebuild is off until Ata switches it on, it stops when somebody else changed the page, and it can be undone.
const docs = vi.hoisted(() => new Map<string, { value: unknown; updated_at: string; updated_by: string | null }>());
vi.mock("@/lib/api/shopify", async () => (await import("@/lib/testing/fake-shopify")).fakeShopify);
vi.mock("@/lib/api/db", async () => (await import("@/lib/testing/fake-db")).fakeDb);
vi.mock("@/lib/access", () => ({ person: () => ({ role: "creative" }), canOpen: (email: string, module: string) => module === "creative" && email !== "shop@example.com" }));
vi.mock("@/lib/session", () => ({ isReadOnlyRole: (email: string) => email === "looks@example.com" }));
vi.mock("@/lib/services/cache", () => ({ cached: (_k: string, _t: number, fn: () => unknown) => fn(), invalidatePrefix: () => {} }));
vi.mock("@/lib/live/app-config", () => ({
  readAppConfigRow: async (key: string) => docs.get(key) ?? null,
  writeAppConfigIf: async (key: string, value: unknown, by: string, seen: string | null) => {
    if ((docs.get(key)?.updated_at ?? null) !== seen) return false;
    docs.set(key, { value, updated_at: `v${Math.random()}`, updated_by: by });
    return true;
  },
}));
vi.mock("@/lib/constants", async (real) => ({ ...(await real<object>()), SHOPIFY_READ_BACK_WAITS_MS: [0, 0], SHOPIFY_FILE_WAITS_MS: [0, 0] }));

import { resetStore, store } from "@/lib/testing/fake-shopify";
import { broken, resetDb, table } from "@/lib/testing/fake-db";
import { jpeg } from "@/lib/testing/jpeg";
import { photosTakenOff, rebuildEditPage, saveLookPhoto, switchEditAuto } from "@/lib/live/edit-page";
import { undoChange } from "@/lib/live/shopify-write";

const LOG = "app_shopify_changes";
const ATA = "ata@mendeez.com";
const TABISH = "creative@example.com";
const FILES = "https://cdn.shopify.com/s/files/1/0011/4992/7436/files";
const first = (no: number) => `${FILES}/mdz-winter-edit-look${no}-x-firstversion.jpg?v=1`;
const BODY = `<h1>The Edit</h1><img src="${first(1)}"><img src="${first(2)}"><p>Rs 2,990</p>`;
const log = () => table(LOG) as unknown as ShopifyChange[];
const photos = () => table("app_edit_photos") as unknown as EditPhoto[];
const page = () => store.pages[0].body;
const auto = () => docs.get("edit_page_auto")?.value as EditAuto | undefined;
const upload = (look = 1, bytes = jpeg(1000, 1500), email = TABISH) => saveLookPhoto(email, { look, contentType: "image/jpeg", bytes, note: "" });
const other = () => jpeg(1000, 1500, 70_000);

let arrived = true;
beforeEach(() => {
  resetStore();
  resetDb();
  docs.clear();
  arrived = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string) => {
    if (url !== "https://upload.example/file") throw new Error(`a test must not call ${url}`);
    return new Response("", { status: arrived ? 201 : 500 });
  });
  store.pages = [{ id: "gid://shopify/Page/1", title: "The Edit", handle: "the-edit", isPublished: true, body: BODY }];
  for (const no of [1, 2, 3]) table("app_edit_looks").push({ no, name: `Look ${no}`, tab: "Winter", sort: no, pieces: [], known_issue: "", first_url: first(no) });
  // an older upload that the laptop's page never used
  table("app_edit_photos").push({ id: 900, look_no: 2, shopify_id: "gid://shopify/MediaImage/old", url: `${FILES}/mdz-look2-x-creative-1.jpg?v=5`, note: "", status: "ready", page_change: null, created_by: TABISH, created_at: "2026-12-04T11:00:00+00:00" });
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T09:00:00Z") });
});
const later = () => vi.setSystemTime(Date.now() + 60_000);
const on = async () => {
  expect(await switchEditAuto(ATA, true)).toBeNull();
  later();
};

describe("while the rebuild is off", () => {
  it("keeps the photo and does not touch the page", async () => {
    expect(await upload()).toEqual({ ok: true, message: expect.stringContaining("The page was not changed") });
    expect(photos()).toHaveLength(2);
    expect(page()).toBe(BODY);
    expect(store.sent).toEqual(["stagedUploadsCreate", "fileCreate"]);
    expect(await rebuildEditPage(TABISH)).toMatchObject({ ok: false, error: expect.stringContaining("switched off") });
  });
  it("only Ata switches it on", async () => {
    expect(await switchEditAuto(TABISH, true)).toEqual({ error: expect.stringContaining("Only Ata") });
    expect(auto()).toBeUndefined();
  });
  it("does not switch on when the page is not the one it knows", async () => {
    store.pages[0].body = "<p>Another page</p>";
    expect(await switchEditAuto(ATA, true)).toEqual({ error: expect.stringContaining("stays off") });
    expect(auto()).toBeUndefined();
  });
});

describe("while the rebuild is on", () => {
  beforeEach(on);

  it("puts the new photo on the page, and leaves everything else and the other looks as they were", async () => {
    expect(await upload()).toEqual({ ok: true, message: expect.stringContaining("new photo of look 1") });
    const url = photos().at(-1)!.url;
    expect(page()).toBe(BODY.replace(first(1), url));
    expect(photos().at(-1)!.page_change).toBe(log().at(-1)!.id);
    expect(log().map((c) => [c.kind, c.status])).toEqual([["photo_upload", "done"], ["page_photos", "done"]]);
    later();
    expect((await upload(2, other())).ok).toBe(true);
    expect(page()).toContain(url);
    expect(page()).not.toContain("firstversion");
  });

  it("a double press uploads once and leaves one photo on the page", async () => {
    const [a, b] = await Promise.all([upload(), upload()]);
    expect([a, b].some((r) => r.ok)).toBe(true);
    expect(store.sent.filter((s) => s === "fileCreate")).toHaveLength(1);
    expect(store.sent.filter((s) => s === "pageUpdate").length).toBeLessThanOrEqual(1);
  });

  it("the same photo again uses the file that is already there", async () => {
    await upload();
    later();
    expect((await upload()).ok).toBe(true);
    expect(store.sent.filter((s) => s === "fileCreate")).toHaveLength(1);
  });

  it.each([
    ["the photo is landscape", () => {}, () => upload(1, jpeg(1500, 1000))],
    ["the log cannot be written", () => broken.set(LOG, "insert"), upload],
    ["the photo does not arrive", () => (arrived = false), upload],
    ["Shopify cannot read the photo", () => (store.nextFile.status = "FAILED"), upload],
    ["the photo has another size at Shopify", () => (store.nextFile.width = 10), upload],
    ["the photo cannot be saved to the look", () => broken.set("app_edit_photos", "insert"), upload],
    ["the login may only look", () => {}, () => upload(1, jpeg(1000, 1500), "looks@example.com")],
    ["there is no such look", () => {}, () => upload(77)],
  ])("the old photo stays when %s", async (_n, breakIt, act) => {
    breakIt();
    expect((await (act as () => ReturnType<typeof upload>)()).ok).toBe(false);
    expect(page()).toBe(BODY);
    expect(photos()).toHaveLength(1);
  });

  it("says that the page still shows the old photo when only the rebuild fails, and a retry puts it right", async () => {
    store.fail.set("pageUpdate", "refuse");
    expect(await upload()).toEqual({ ok: true, message: expect.stringContaining("still shows the old one") });
    expect(page()).toBe(BODY);
    store.fail.clear();
    expect(await rebuildEditPage(TABISH)).toMatchObject({ ok: true });
    expect(page()).not.toContain(first(1));
  });

  it("refuses to say yes for a look that is not on the page", async () => {
    expect(await upload(3)).toEqual({ ok: true, message: expect.stringContaining("Look 3 is not on the page") });
    expect(page()).toBe(BODY);
  });

  it("stops when the old laptop job (or anybody) changed the page, until Ata takes the page as it is", async () => {
    await upload();
    const job = BODY.replace("Rs 2,990", "Rs 1,990");
    store.pages[0].body = job;
    later();
    expect(await upload(2, other())).toEqual({ ok: true, message: expect.stringContaining("changed outside this app") });
    expect(page()).toBe(job);
    later();
    await on();
    expect(await rebuildEditPage(TABISH)).toMatchObject({ ok: true });
    expect(page()).toContain("Rs 1,990");
    expect(page()).not.toContain("firstversion");
  });

  it("an SEO app that rewrites its own block does not stop it", async () => {
    store.pages[0].body = `<!-- AHUB_SEO_BEGIN --><meta><!-- AHUB_SEO_END -->${BODY}`;
    expect(await upload()).toEqual({ ok: true, message: expect.stringContaining("new photo of look 1") });
  });

  it("an undo puts the old photo back, and the next upload does not bring the undone one again", async () => {
    await upload();
    const change = log().at(-1)!;
    later();
    expect(await undoChange(TABISH, change.id)).toMatchObject({ ok: true });
    expect(page()).toBe(BODY);
    expect(log().find((c) => c.id === change.id)!.status).toBe("undone");
    await photosTakenOff(change.id);
    later();
    expect((await upload(2, other())).ok).toBe(true);
    expect(page()).toContain(first(1));
    expect(page()).not.toContain(first(2));
  });

  it("an undo is refused when the page was changed since", async () => {
    await upload();
    store.pages[0].body += "<p>New</p>";
    expect(await undoChange(TABISH, log().at(-1)!.id)).toMatchObject({ ok: false, error: expect.stringContaining("changed in Shopify after") });
    expect(page()).toContain("<p>New</p>");
  });
});
