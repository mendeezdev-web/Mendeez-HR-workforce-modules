// Vendor transport bills in Supabase (app_transport_bills, migration 0013). One row per bill; `doc` keeps the bill as the
// warehouse typed it, with its lines. The rate card is not here: it is the app_config document `transport_rates`.
// Server-only.
import { dbInsert, dbSelect } from "@/lib/api/db";

export const BILLS_TABLE = "app_transport_bills";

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
};

/** Every bill, oldest first. */
export async function listTransportBills(): Promise<BillDoc[]> {
  const rows = await dbSelect<{ doc: BillDoc }>(BILLS_TABLE, "select=doc&order=created_at.asc&limit=5000");
  return rows.map((row) => row.doc);
}

export async function insertTransportBill(doc: BillDoc): Promise<void> {
  await dbInsert(BILLS_TABLE, [{ id: doc.id, bill_date: doc.bill_date || null, doc }]);
}
