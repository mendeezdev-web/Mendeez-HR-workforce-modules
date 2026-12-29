import { describe, expect, it } from "vitest";
import { checkWebPhoto, jpegSize, lookFileName, pageHash, photosOnPage, restHash, swapLookPhotos } from "@/lib/edit-page";
import { jpeg } from "@/lib/testing/jpeg";

const FILES = "https://cdn.shopify.com/s/files/1/0011/4992/7436/files";
const OLD5 = `${FILES}/mdz-winter-edit-look5-monochrome-firstversion.jpg?v=1`;
const OLD15 = `${FILES}/mdz-look15-lounging-maroon-creative-202612041609.jpg?v=2`;
const NEW5 = `${FILES}/mdz-look5-monochrome-creative-202612290900.jpg?v=9`;

describe("the photo check", () => {
  it("reads the size from the file, not from what the browser says", () => {
    expect(jpegSize(jpeg(1000, 1500))).toEqual({ width: 1000, height: 1500 });
    expect(checkWebPhoto("image/jpeg", jpeg(1000, 1500))).toEqual({ width: 1000, height: 1500 });
  });
  it.each([
    ["landscape", jpeg(1500, 1000), "portrait"],
    ["square", jpeg(1000, 1000), "portrait"],
    ["under 40 KB", jpeg(1000, 1500, 40 * 1024 - 1), "at least 40 KB"],
    ["cut off", jpeg(1000, 1500).subarray(0, 45_000), "damaged or was cut off"],
    ["not a picture", Buffer.alloc(50_000, 65), "not a JPEG"],
    ["empty", Buffer.alloc(0), "Empty"],
  ])("refuses a photo that is %s", (_n, bytes, why) => {
    expect(checkWebPhoto("image/jpeg", bytes)).toEqual({ error: expect.stringContaining(why) });
  });
  it("takes a photo of exactly 40 KB", () => expect(checkWebPhoto("image/jpeg", jpeg(1000, 1500, 40 * 1024))).toMatchObject({ height: 1500 }));
  it("names the file so that its look can be found again", () => {
    const name = lookFileName(15, "Lounging Maroon", "20261229090000");
    expect(name).toBe("mdz-look15-lounging-maroon-creative-20261229090000.jpg");
    expect(Object.keys(photosOnPage(`<img src="${FILES}/${name}">`))).toEqual(["15"]);
  });
});

describe("swapping photos on the page", () => {
  const body = `<h1>The Edit</h1><img src="${OLD5}"><img src="${OLD15}&width=600"><script>var L={"img":"${OLD5.replace(/\//g, "\\/")}"}</script><a href="https://mendeez.com/products/look5">x</a>`;

  it("changes only the address of that look, in the page and in its script", () => {
    const r = swapLookPhotos(body, [{ look: 5, url: NEW5 }], 5);
    if ("error" in r) throw new Error(r.error);
    expect(r.changed).toEqual([5]);
    expect(r.body).toBe(body.replace(OLD5, NEW5).replace(OLD5.replace(/\//g, "\\/"), NEW5.replace(/\//g, "\\/")));
    expect(restHash(r.body)).toBe(restHash(body));
    expect(pageHash(r.body)).not.toBe(pageHash(body));
  });
  it("look 1 does not touch look 15", () => {
    const r = swapLookPhotos(body, [{ look: 1, url: NEW5 }]);
    expect(r).toEqual({ body, changed: [] });
  });
  it("keeps a width that came first in the old address", () => {
    const page = `<img src="${OLD5.replace("?v=1", "?width=600")}">`;
    const r = swapLookPhotos(page, [{ look: 5, url: NEW5 }]);
    if ("error" in r) throw new Error(r.error);
    expect(r.body).toBe(`<img src="${NEW5}&width=600">`);
    expect(restHash(r.body)).toBe(restHash(page));
  });
  it("leaves the SEO app's own block alone and does not look at it", () => {
    const seo = `<!-- AHUB_SEO_BEGIN --><meta content="${OLD5}"><!-- AHUB_SEO_END -->`;
    const r = swapLookPhotos(seo + body, [{ look: 5, url: NEW5 }]);
    if ("error" in r) throw new Error(r.error);
    expect(r.body.startsWith(seo)).toBe(true);
    expect(pageHash(seo + body)).toBe(pageHash(body));
  });
  it("refuses a look that is not on the page, another page, and an address that is not the store's", () => {
    expect(swapLookPhotos(body, [{ look: 9, url: NEW5 }], 9)).toEqual({ error: expect.stringContaining("Look 9 is not on the page") });
    expect(swapLookPhotos("<p>Hello</p>", [{ look: 5, url: NEW5 }])).toEqual({ error: expect.stringContaining("not the page this app knows") });
    expect(swapLookPhotos(body, [{ look: 5, url: 'https://cdn.shopify.com/a.jpg"onload="x' }])).toEqual({ error: expect.stringContaining("not one of the store's own") });
  });
});
