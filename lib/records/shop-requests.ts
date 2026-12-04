// The shop request book (Admin & IT desk) in Supabase: one row per request, the whole request document in `doc`.
// Keeping the document whole means the reader and the pages keep the same shape they had when this was a JSON file.
//
// Server-only. Every call throws when Supabase cannot be read or written (see lib/api/db.ts), so a page shows an error
// instead of an empty book, and a save never overwrites what it could not see.
import { dbSelect, dbUpsert } from "@/lib/api/db";

export const REQUESTS_TABLE = "app_shop_requests";

export type ShopRequestDoc = Record<string, unknown> & { id: string; store_code?: string; status?: string };

/** Every stored request document, oldest id first. Requests are a few hundred a year; the limit is well above that. */
export async function listShopRequestDocs(): Promise<ShopRequestDoc[]> {
  const rows = await dbSelect<{ doc: ShopRequestDoc }>(REQUESTS_TABLE, "select=doc&order=id.asc&limit=5000");
  return rows.map((row) => row.doc);
}

/** Inserts or replaces one request by id. The caller sets the id (see nextShopRequestId) and the history entry. */
export async function saveShopRequest(doc: ShopRequestDoc): Promise<void> {
  await dbUpsert(
    REQUESTS_TABLE,
    [
      {
        id: doc.id,
        store_code: String(doc.store_code || ""),
        status: String(doc.status || "new"),
        doc,
        updated_at: new Date().toISOString(),
      },
    ],
    "id",
  );
}

/** The next free id, "R-0005" after "R-0004". Reads the highest stored id, so it is only as safe as one writer at a time. */
export async function nextShopRequestId(): Promise<string> {
  const rows = await dbSelect<{ id: string }>(REQUESTS_TABLE, "select=id&order=id.desc&limit=1");
  const last = rows[0] ? Number(String(rows[0].id).replace(/^R-/, "")) : 0;
  return "R-" + String((Number.isFinite(last) ? last : 0) + 1).padStart(4, "0");
}
