// Shop cash records in Supabase (app_shop_cash_entries). The whole record is kept in `doc`, so the readers keep their shape.
// Server-only. Every call throws when Supabase cannot be read or written, so a save never overwrites what it could not see.
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

export const CASH_TABLE = "app_shop_cash_entries";

export type CashDoc = Record<string, unknown> & { id: string; store: string; type: string; date: string; void?: boolean };

/** Every stored record, grouped by shop code the way the cash reader expects: { stores: { code: { entries } } }. */
export async function listCashStores(): Promise<{ stores: Record<string, { entries: CashDoc[] }> }> {
  const rows = await dbSelect<{ doc: CashDoc }>(CASH_TABLE, "select=doc&order=id.asc&limit=20000");
  const stores: Record<string, { entries: CashDoc[] }> = {};
  for (const row of rows) {
    const code = String(row.doc.store || "");
    if (!code) continue;
    (stores[code] ||= { entries: [] }).entries.push(row.doc);
  }
  return { stores };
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
