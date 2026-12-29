// Deposit-slip pictures for the shop cash book, in the database (app_cash_slips, bytea).
// Server-only. A picture is checked before it is stored with the same rule as the walk photos: JPEG, not empty, small enough.
import { MAX_SLIP_BYTES, SLIP_TABLE } from "@/lib/constants";
import { createHash } from "node:crypto";
import { dbInsert, dbSelect, eq } from "@/lib/api/db";
import { checkPhoto, fromBytea, toBytea } from "@/lib/records/photo-files";

/** The reason a slip picture is refused, or null when it may be stored. */
export function checkSlip(contentType: string, bytes: Buffer): string | null {
  if (bytes.length > MAX_SLIP_BYTES) return "Photo too large";
  return checkPhoto(contentType, bytes);
}

export async function saveCashSlip(input: { shopCode: string; entryId: string; bytes: Buffer; contentType: string; by: string; no?: number }): Promise<{ id: string }> {
  // `no` tells apart the pictures of one entry, which are stored in the same moment
  const id = `CS-${input.shopCode}-${Date.now()}${input.no == null ? "" : String(input.no).padStart(2, "0")}`;
  await dbInsert(SLIP_TABLE, [
    {
      id,
      shop_code: input.shopCode,
      entry_id: input.entryId,
      content_type: input.contentType,
      bytes: input.bytes.length,
      sha256: createHash("sha256").update(input.bytes).digest("hex"),
      data: toBytea(input.bytes),
      created_by: input.by,
    },
  ]);
  return { id };
}

export async function readCashSlip(id: string): Promise<{ shop_code: string; content_type: string; data: Buffer } | null> {
  const rows = await dbSelect<{ shop_code: string; content_type: string; data: string }>(SLIP_TABLE, `select=shop_code,content_type,data&id=${eq(id)}&limit=1`);
  const row = rows[0];
  if (!row) return null;
  return { shop_code: row.shop_code, content_type: row.content_type, data: fromBytea(row.data) };
}
