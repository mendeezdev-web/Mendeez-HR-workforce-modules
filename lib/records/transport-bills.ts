// Vendor transport bills in Supabase (app_transport_bills, migration 0013). One row per bill; `doc` keeps the bill as the
// warehouse typed it, with its lines and its history. The rate card is not here: it is the app_config document `transport_rates`.
// Server-only.
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

export const BILLS_TABLE = "app_transport_bills";

export type BillHistory = { from: string; to: string; by: string; at: string; note: string };

export type BillDoc = Record<string, unknown> & {
  id: string;
  month: string;
  vendor: string;
  bill_no: string;
  bill_date: string;
  total: number;
  note: string;
  lines: Record<string, unknown>[];
  status: string;
  by: string;
  at: string;
  history?: BillHistory[];
};

/** Every bill, oldest first. */
export async function listTransportBills(): Promise<BillDoc[]> {
  const rows = await dbSelect<{ doc: BillDoc }>(BILLS_TABLE, "select=doc&order=created_at.asc&limit=5000");
  return rows.map((row) => row.doc);
}

/** One bill by id, or null. */
export async function getTransportBill(id: string): Promise<BillDoc | null> {
  const rows = await dbSelect<{ doc: BillDoc }>(BILLS_TABLE, `select=doc&id=${eq(id)}&limit=1`);
  return rows[0]?.doc ?? null;
}

export async function insertTransportBill(doc: BillDoc): Promise<void> {
  await dbInsert(BILLS_TABLE, [{ id: doc.id, bill_date: doc.bill_date || null, doc }]);
}

/**
 * Replaces the bill only if it is still in the status the caller read. Returns false when someone else changed it first,
 * so two people cannot both act on the same version of a bill.
 */
export async function replaceBillIf(id: string, fromStatus: string, doc: BillDoc): Promise<boolean> {
  const rows = await dbUpdate<{ id: string }>(BILLS_TABLE, `id=${eq(id)}&doc->>status=${eq(fromStatus)}`, { doc });
  return rows.length === 1;
}
