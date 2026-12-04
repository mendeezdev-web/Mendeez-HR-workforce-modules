// Photo-walk photos in the database (app_photo_files, bytea). Server-only.
// A photo is checked before it is stored: JPEG only, not empty, at most 4.4 MB, and the file really starts with a JPEG marker.
import { createHash } from "node:crypto";
import { dbInsert, dbSelect, eq } from "@/lib/api/db";

export const MAX_PHOTO_BYTES = Math.floor(4.4 * 1024 * 1024);
const WALK_ID = /^(PW|PWA)-(\d{11})-(\d{4}-\d{2}-\d{2})$/;
const STATION = /^[a-z0-9_]{1,40}$/;

/** The shop code in a walk id ("PW-00100010009-2026-11-01" -> "00100010009"), or null when the id is not a walk id. */
export function walkStore(walkId: string): string | null {
  const m = walkId.match(WALK_ID);
  return m ? m[2] : null;
}

export function validStation(key: string): boolean {
  return STATION.test(key);
}

/** The reason a photo is refused, or null when it may be stored. */
export function checkPhoto(contentType: string, bytes: Buffer): string | null {
  if (contentType !== "image/jpeg") return "Send the photo as JPEG";
  if (bytes.length === 0) return "Empty photo";
  if (bytes.length > MAX_PHOTO_BYTES) return "Photo too large (max 4 MB)";
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) return "That is not a JPEG photo";
  return null;
}

// PostgREST sends and returns bytea as hex text with a \x prefix.
export function toBytea(bytes: Buffer): string {
  return "\\x" + bytes.toString("hex");
}

export function fromBytea(value: string): Buffer {
  if (!value.startsWith("\\x")) throw new Error("unexpected bytea encoding");
  return Buffer.from(value.slice(2), "hex");
}

export async function walkExists(walkId: string): Promise<boolean> {
  const rows = await dbSelect<{ id: string }>("app_photo_walks", `select=id&id=${eq(walkId)}&limit=1`);
  return rows.length > 0;
}

export async function saveStationPhoto(input: {
  walkId: string;
  station: string;
  bytes: Buffer;
  contentType: string;
  by: string;
}): Promise<{ id: string; sha256: string }> {
  const shop = walkStore(input.walkId);
  if (!shop) throw new Error("not a walk id");
  const sha256 = createHash("sha256").update(input.bytes).digest("hex");
  const id = `PF-${input.walkId}-${input.station}-${Date.now()}`;
  await dbInsert("app_photo_files", [
    {
      id,
      walk_id: input.walkId,
      shop_code: shop,
      station: input.station,
      content_type: input.contentType,
      bytes: input.bytes.length,
      sha256,
      data: toBytea(input.bytes),
      created_by: input.by,
    },
  ]);
  return { id, sha256 };
}

export async function readPhoto(id: string): Promise<{ shop_code: string; content_type: string; data: Buffer } | null> {
  const rows = await dbSelect<{ shop_code: string; content_type: string; data: string }>(
    "app_photo_files",
    `select=shop_code,content_type,data&id=${eq(id)}&limit=1`,
  );
  const row = rows[0];
  if (!row) return null;
  return { shop_code: row.shop_code, content_type: row.content_type, data: fromBytea(row.data) };
}
