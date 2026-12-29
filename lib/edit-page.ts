// The photos on mendeez.com/pages/the-edit. Pure: checks one photo file, and swaps look photos inside the page's HTML.
//
// The page itself (its layout, products, sizes and prices) was built by a script on the old laptop, which this app does not
// have. So a rebuild here changes one thing only: the address of a look's photo. The number of the look is in the file name
// of every look photo ("mdz-winter-edit-look12-evening-....jpg", "mdz-look12-evening-creative-....jpg"), and that is how a
// photo's place on the page is found.
import { createHash } from "node:crypto";
import { EDIT_PHOTO_MIN_BYTES } from "@/lib/constants";
import { checkPhoto } from "@/lib/records/photo-files";

/** Width and height from the file itself, or null when it is not a whole JPEG. The browser's word is not taken for it. */
export function jpegSize(b: Buffer): { width: number; height: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  // a cut-off upload has no end marker; some programs add a few bytes after it
  if (b.lastIndexOf(Buffer.from([0xff, 0xd9])) < b.length - 1024) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) {
      i++;
      continue;
    }
    // the frame header holds the size; C4, C8 and CC are other tables in the same range
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      const height = b.readUInt16BE(i + 5);
      const width = b.readUInt16BE(i + 7);
      return width && height ? { width, height } : null;
    }
    if (m === 0xda || m === 0xd9) return null;
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

/** Why this file may not be a website photo, or its size when it may. */
export function checkWebPhoto(contentType: string, bytes: Buffer): { error: string } | { width: number; height: number } {
  const wrong = checkPhoto(contentType, bytes);
  if (wrong) return { error: wrong };
  if (bytes.length < EDIT_PHOTO_MIN_BYTES) return { error: `The photo is only ${Math.round(bytes.length / 1024)} KB. It must be at least ${EDIT_PHOTO_MIN_BYTES / 1024} KB, or it looks poor on the website.` };
  const size = jpegSize(bytes);
  if (!size) return { error: "The photo is damaged or was cut off. Save it again and upload it again." };
  if (size.height <= size.width) return { error: `The photo must be portrait (taller than it is wide). This one is ${size.width} by ${size.height}.` };
  return size;
}

export const lookFileName = (no: number, name: string, stamp: string) => `mdz-look${no}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-creative-${stamp}.jpg`;

// A look photo's address, with Shopify's ?v= version when it has one. A slash may be written \/ inside a script block.
// Group 1 is the look's number. Group 2 is a "?" that starts something else ("photo.jpg?width=600").
const LOOK_PHOTO = /(?:https?:)?(?:\\?\/){2}cdn\.shopify\.com(?:\\?\/[\w.-]+)*?\\?\/files\\?\/mdz-(?:[a-z0-9]+-)*?look(\d+)-[a-z0-9_-]+\.(?:jpe?g|png|webp)(?:\?v=\d+|(\?))?/gi;

const code = (text: string) => createHash("sha256").update(text.replace(/\s+/g, " ").trim()).digest("hex").slice(0, 24);
// An SEO app writes this block and rewrites it by itself, so it is not looked at and never changed here.
const SEO_BLOCK = /(<!--\s*AHUB_SEO_BEGIN\s*-->[\s\S]*?<!--\s*AHUB_SEO_END\s*-->)/;
const ours = (body: string) => body.split(SEO_BLOCK).filter((_p, i) => i % 2 === 0).join("");

/** Every look on the page with the photo addresses it shows. */
export function photosOnPage(body: string): Record<string, string[]> {
  const out: Record<string, Set<string>> = {};
  for (const m of ours(body).matchAll(LOOK_PHOTO)) (out[m[1]] ??= new Set()).add(m[0].replace(/\\\//g, "/").replace(/^https?:/, "").replace(/\?$/, ""));
  return Object.fromEntries(Object.entries(out).map(([no, urls]) => [no, [...urls].sort()]));
}
/** The page as this app knows it, in one short code. */
export const pageHash = (body: string) => code(ours(body));
/** Everything on the page that is not a look photo. A rebuild must leave this exactly as it was. (An "&" after an address may have been a "?".) */
export const restHash = (body: string) => code(ours(body).replace(LOOK_PHOTO, (_m, no: string) => `[look ${no}]`).replace(/(\[look \d+\])(?:&amp;|&)/g, "$1"));

export type LookPhoto = { look: number; url: string };

/**
 * The page with the newest photo of each look. `must` is the look that was just uploaded: when it has no place on the page
 * the rebuild is refused, so nobody believes a photo is live that is not. A look that has left the page is passed over.
 */
export function swapLookPhotos(body: string, photos: LookPhoto[], must?: number): { body: string; changed: number[] } | { error: string } {
  const there = photosOnPage(body);
  if (!Object.keys(there).length) return { error: "No look photo was found on the page, so it is not the page this app knows." };
  if (must !== undefined && !there[must]) return { error: `Look ${must} is not on the page, so its photo has no place there.` };
  const urls = new Map(photos.map((p) => [p.look, p.url]));
  for (const url of urls.values()) if (!/^https:\/\/cdn\.shopify\.com\/[^\s"'<>\\]+$/.test(url)) return { error: "A photo's address is not one of the store's own." };
  const changed = new Set<number>();
  const swap = (old: string, no: string, open?: string) => {
    const url = urls.get(Number(no));
    if (!url) return old;
    // the new address brings its own "?v=", so what follows an old "?" goes on with "&"
    const end = open ? (url.includes("?") ? "&" : "?") : "";
    const put = (old.includes("\\/") ? url.replace(/\//g, "\\/") : url) + end;
    if (put !== old) changed.add(Number(no));
    return put;
  };
  const next = body.split(SEO_BLOCK).map((part, i) => (i % 2 ? part : part.replace(LOOK_PHOTO, swap))).join("");
  return { body: next, changed: [...changed].sort((a, b) => a - b) };
}
