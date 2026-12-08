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

const SHOP = /^\d{11}$/;

/** One shop's walks (its own and the ASM visits) dated from `from` to `to` inclusive. A whole walk is about 50 KB
 *  (every picture's AI verdict), so a page about one shop reads only that shop's rows. */
export async function walksOfShop(code: string, from: string, to: string): Promise<WalkDoc[]> {
  if (!SHOP.test(code)) throw new Error("walksOfShop needs a shop code");
  if (!DATE.test(from) || !DATE.test(to)) throw new Error("walksOfShop needs YYYY-MM-DD dates");
  const rows = await allRows<{ doc: WalkDoc }>(
    "app_photo_walks",
    `select=doc&shop_code=eq.${code}&walk_date=gte.${from}&walk_date=lte.${to}&order=id.asc`,
  );
  return rows.map((row) => row.doc);
}

/** Walks dated from `from` to `to`, without the pictures: store, date, role, status, finish time, GPS, scores and the
 *  visit form. About 3 KB a walk instead of 50 KB, for the pages that rank every shop. */
export async function walkSummariesBetween(from: string, to: string): Promise<WalkDoc[]> {
  if (!DATE.test(from) || !DATE.test(to)) throw new Error("walkSummariesBetween needs YYYY-MM-DD dates");
  return allRows<WalkDoc>(
    "app_photo_walks",
    "select=store:doc->>store,date:doc->>date,role:doc->>role,status:doc->>status,finished_at:doc->>finished_at,gps:doc->gps,scores:doc->scores,visit:doc->visit" +
      `&walk_date=gte.${from}&walk_date=lte.${to}&order=id.asc`,
  );
}

/** One shop's defects, open and closed. */
export async function defectDocsOfShop(code: string): Promise<Record<string, unknown>[]> {
  if (!SHOP.test(code)) throw new Error("defectDocsOfShop needs a shop code");
  const rows = await allRows<{ doc: Record<string, unknown> }>("app_photo_walk_defects", `select=doc&shop_code=eq.${code}&order=id.asc`);
  return rows.map((row) => row.doc);
}

export type PinDoc =Record<string, unknown> & { provisional?: boolean; set_at?: string; confirmed_at?: string };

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

/** Every defect in the book with only the fields a board needs (no picture verdicts or history): about a fifth of the
 *  whole documents, for the pages that rank every shop. */
export async function defectSummaries(): Promise<Record<string, unknown>[]> {
  return allRows<Record<string, unknown>>(
    "app_photo_walk_defects",
    "select=id:doc->>id,store:doc->>store,date:doc->>date,station:doc->>station,severity:doc->>severity,category:doc->>category," +
      "text:doc->>text,status:doc->>status,opened_at:doc->>opened_at,seen_count:doc->seen_count,closed_at:doc->>closed_at&order=id.asc",
  );
}
