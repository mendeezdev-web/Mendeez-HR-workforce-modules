// Shop cash records in Supabase (app_shop_cash_entries). The whole record is kept in `doc`, so the readers keep their shape.
// Server-only. Every call throws when Supabase cannot be read or written, so a save never overwrites what it could not see.
import { CASH_TABLE, PAGE_ROWS, SHOPIFY_MAX_PAGES } from "@/lib/constants";
import type { CashDoc } from "@/lib/types";
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

/** Every stored record, grouped by shop code the way the cash reader expects: { stores: { code: { entries } } }. */
export async function listCashStores(): Promise<{ stores: Record<string, { entries: CashDoc[] }> }> {
  // Supabase returns at most 1000 rows per request whatever `limit` asks for, so the book is read page by page.
  // Reading it in one request silently dropped every shop after the first 1000 rows (the go-live count, deposits, top-ups).
  const rows: { doc: CashDoc }[] = [];
  for (let page = 0; page < SHOPIFY_MAX_PAGES; page++) {
    const batch = await dbSelect<{ doc: CashDoc }>(CASH_TABLE, `select=doc&order=id.asc&limit=${PAGE_ROWS}&offset=${rows.length}`);
    rows.push(...batch);
    if (batch.length === 0) break;
    if (page === SHOPIFY_MAX_PAGES - 1) throw new Error("cash book larger than the reader allows");
  }
  const stores: Record<string, { entries: CashDoc[] }> = {};
  for (const row of rows) {
    const code = String(row.doc.store || "");
    if (!code) continue;
    (stores[code] ||= { entries: [] }).entries.push(row.doc);
  }
  return { stores };
}

/** When the newest entry was saved, "" for an empty book. Every save and every void adds an entry, so this moves with both. */
export async function newestCashStamp(): Promise<string> {
  const rows = await dbSelect<{ created_at: string }>(CASH_TABLE, "select=created_at&order=created_at.desc&limit=1");
  return rows[0]?.created_at ?? "";
}

/** The next id for a shop: '017-00042' after '017-00041'. The suffix is the last three digits of the shop code. */
export async function nextCashId(store: string): Promise<string> {
  const suffix = store.slice(-3);
  const rows = await dbSelect<{ id: string }>(CASH_TABLE, `select=id&store=${eq(store)}&order=id.desc&limit=1`);
  const last = rows[0] ? Number(String(rows[0].id).split("-")[1]) : 0;
  return `${suffix}-${String((Number.isFinite(last) ? last : 0) + 1).padStart(5, "0")}`;
}

export async function getCashDoc(id: string): Promise<CashDoc | null> {
  const rows = await dbSelect<{ doc: CashDoc }>(CASH_TABLE, `select=doc&id=${eq(id)}&limit=1`);
  return rows[0]?.doc ?? null;
}

export async function insertCashDoc(doc: CashDoc): Promise<void> {
  await dbInsert(CASH_TABLE, [{ id: doc.id, store: doc.store, type: doc.type, entry_date: doc.date, doc }]);
}

export async function replaceCashDoc(doc: CashDoc): Promise<void> {
  await dbUpdate(CASH_TABLE, `id=${eq(doc.id)}`, { doc });
}

/**
 * Marks an entry void only if it is not void already, in one statement. False when another request voided it first,
 * so two people cannot both void the same entry and leave two void records.
 */
export async function markCashVoid(doc: CashDoc): Promise<boolean> {
  const rows = await dbUpdate<{ id: string }>(CASH_TABLE, `id=${eq(doc.id)}&or=(doc->>void.is.null,doc->>void.eq.false)`, { doc: { ...doc, void: true } });
  return rows.length > 0;
}

/** Every entry of one shop, oldest first (the void and back-date rules read the whole book). */
export async function listCashStore(store: string): Promise<CashDoc[]> {
  const rows: { doc: CashDoc }[] = [];
  for (;;) {
    const batch = await dbSelect<{ doc: CashDoc }>(CASH_TABLE, `select=doc&store=${eq(store)}&order=id.asc&limit=${PAGE_ROWS}&offset=${rows.length}`);
    rows.push(...batch);
    if (batch.length === 0) break;
    if (rows.length >= PAGE_ROWS * SHOPIFY_MAX_PAGES) throw new Error("cash book larger than the reader allows");
  }
  return rows.map((row) => row.doc);
}

/** One shop's entries for one day (used to refuse a repeated save). */
export async function listCashDay(store: string, date: string): Promise<CashDoc[]> {
  const rows = await dbSelect<{ doc: CashDoc }>(CASH_TABLE, `select=doc&store=${eq(store)}&entry_date=${eq(date)}&order=id.asc&limit=1000`);
  return rows.map((row) => row.doc);
}

/** One shop's entries of one type (used to check a till reward has not been paid already). */
export async function listCashOfType(store: string, type: string): Promise<CashDoc[]> {
  const rows: { doc: CashDoc }[] = [];
  for (;;) {
    const batch = await dbSelect<{ doc: CashDoc }>(CASH_TABLE, `select=doc&store=${eq(store)}&type=${eq(type)}&order=id.asc&limit=${PAGE_ROWS}&offset=${rows.length}`);
    rows.push(...batch);
    if (batch.length === 0 || rows.length >= PAGE_ROWS * SHOPIFY_MAX_PAGES) break;
  }
  return rows.map((row) => row.doc);
}
