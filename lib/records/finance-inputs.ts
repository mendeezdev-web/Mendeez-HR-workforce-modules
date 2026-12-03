import { dbSelect, dbUpsert, eq } from "@/lib/api/db";

export type FinanceInputs = { inputGst: number | null; adjustment: number | null; note: string };

type DbRow = { input_gst: number | null; adjustment: number | null; note: string };

export async function inputsFor(month: string): Promise<FinanceInputs> {
  const rows = await dbSelect<DbRow>("app_finance_inputs", `select=input_gst,adjustment,note&month=${eq(month)}`);
  const row = rows[0];
  return {
    inputGst: row?.input_gst == null ? null : Number(row.input_gst),
    adjustment: row?.adjustment == null ? null : Number(row.adjustment),
    note: String(row?.note || ""),
  };
}

export async function saveInputs(month: string, inputGst: number | null, adjustment: number | null, note: string): Promise<void> {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("bad-month");
  await dbUpsert(
    "app_finance_inputs",
    [{ month, input_gst: inputGst, adjustment, note: note.trim().slice(0, 240), updated_at: new Date().toISOString() }],
    "month",
  );
}
