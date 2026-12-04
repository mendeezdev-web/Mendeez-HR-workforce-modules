// Photo walks, pins and the defect book, read from Supabase (app_photo_walks, app_photo_walk_pins, app_photo_walk_defects).
// Server-only. The API returns at most 1000 rows per request, so every read pages through the whole result.
// Each read throws when the database cannot be read, so a page shows an error instead of looking empty.
import { dbSelect } from "@/lib/api/db";

const PAGE = 1000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function allRows<T>(table: string, query: string): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await dbSelect<T>(table, `${query}&limit=${PAGE}&offset=${offset}`);
    out.push(...page);
    if (page.length < PAGE) return out;
  }
}

/** One walk as the app wrote it (the same shape as the old monthly file's entries). */
export type WalkDoc = Record<string, unknown> & { store?: string; date?: string };

/** Walks dated from `from` to `to` inclusive, both YYYY-MM-DD. */
export async function walksBetween(from: string, to: string): Promise<WalkDoc[]> {
  if (!DATE.test(from) || !DATE.test(to)) throw new Error("walksBetween needs YYYY-MM-DD dates");
  const rows = await allRows<{ doc: WalkDoc }>(
    "app_photo_walks",
    `select=doc&walk_date=gte.${from}&walk_date=lte.${to}&order=id.asc`,
  );
  return rows.map((row) => row.doc);
}

export type PinDoc = Record<string, unknown> & { provisional?: boolean; set_at?: string; confirmed_at?: string };

/** The pinned location of each shop, keyed by shop code. */
export async function pinsByStore(): Promise<Record<string, PinDoc>> {
  const rows = await allRows<{ shop_code: string; doc: PinDoc }>("app_photo_walk_pins", "select=shop_code,doc&order=id.asc");
  return Object.fromEntries(rows.map((row) => [row.shop_code, row.doc]));
}

/** Every defect in the book, open and closed. */
export async function defectDocs(): Promise<Record<string, unknown>[]> {
  const rows = await allRows<{ doc: Record<string, unknown> }>("app_photo_walk_defects", "select=doc&order=id.asc");
  return rows.map((row) => row.doc);
}
