// Deposit-slip pictures for the shop cash book, in the database (app_cash_slips, bytea; supabase/migrations/0016_cash_slips.sql).
// Server-only. A picture is checked before it is stored with the same rule as the walk photos: JPEG, not empty, small enough.
import { createHash } from "node:crypto";
import { dbInsert, dbSelect, eq } from "@/lib/api/db";
import { checkPhoto, fromBytea, toBytea } from "@/lib/records/photo-files";

export const SLIP_TABLE = "app_cash_slips";

/** A slip is sent inside the save form, so it must stay under the 1 MB form limit. The phone shrinks it first. */
export const MAX_SLIP_BYTES = 900 * 1024;

/** The reason a slip picture is refused, or null when it may be stored. */
export function checkSlip(contentType: string, bytes: Buffer): string | null {
  if (bytes.length > MAX_SLIP_BYTES) return "Photo too large";
  return checkPhoto(contentType, bytes);
}

export async function saveCashSlip(input: { shopCode: string; entryId: string; bytes: Buffer; contentType: string; by: string }): Promise<{ id: string }> {
  const id = `CS-${input.shopCode}-${Date.now()}`;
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
