import { NO_FINANCE_INPUTS } from "@/lib/constants";
import type { AdjustmentEntry, DbRow, FinanceInputs } from "@/lib/types";
import { dbInsertIgnore, dbSelect, dbUpdate, dbUpsert, eq } from "@/lib/api/db";

// Figures typed by hand for a month. The adjustment to the ledger's profit is the CEO's alone, and its author, its time and
// every earlier figure are written in the same save as the figure (columns from supabase/migrations/0023_finance_guards.sql).
const TABLE = "app_finance_inputs";
const isMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

export async function inputsFor(month: string): Promise<FinanceInputs> {
  let row: DbRow | undefined;
  let ready = true;
  try {
    [row] = await dbSelect<DbRow>(TABLE, `select=input_gst,adjustment,note,adjustment_by,adjustment_at,adjustment_log&month=${eq(month)}`);
  } catch {
    // before 0023 the author columns are missing: the figures still show, and saving says what is needed
    [row] = await dbSelect<DbRow>(TABLE, `select=input_gst,adjustment,note&month=${eq(month)}`);
    ready = false;
  }
  if (!row) return { ...NO_FINANCE_INPUTS, ready };
  return {
    inputGst: row.input_gst == null ? null : Number(row.input_gst),
    adjustment: row.adjustment == null ? null : Number(row.adjustment),
    note: String(row.note || ""),
    adjustmentBy: row.adjustment_by || "",
    adjustmentAt: row.adjustment_at || "",
    log: Array.isArray(row.adjustment_log) ? row.adjustment_log : [],
    ready,
  };
}

/** Input GST only. The adjustment and its note are left as they are. */
export async function saveInputGst(month: string, inputGst: number | null): Promise<void> {
  if (!isMonth(month)) throw new Error("bad-month");
  await dbUpsert(TABLE, [{ month, input_gst: inputGst, updated_at: new Date().toISOString() }], "month");
}

/**
 * Saves the adjustment with its author and adds the save to the history, in one write. Returns false when somebody saved in
 * between, so no history line is lost. Throws "not-ready" before 0023 has been run.
 */
export async function saveAdjustment(month: string, amount: number | null, note: string, by: string): Promise<boolean> {
  if (!isMonth(month)) throw new Error("bad-month");
  let row: (DbRow & { updated_at: string }) | undefined;
  try {
    [row] = await dbSelect<DbRow & { updated_at: string }>(TABLE, `select=adjustment,note,adjustment_by,adjustment_at,adjustment_log,updated_at&month=${eq(month)}`);
  } catch (e) {
    throw new Error(/adjustment_(by|at|log)/.test(e instanceof Error ? e.message : "") ? "not-ready" : "save");
  }
  const at = new Date().toISOString();
  const log: AdjustmentEntry[] = Array.isArray(row?.adjustment_log) ? [...row.adjustment_log] : [];
  // a figure typed before authors were kept starts the history, so it is not lost
  if (row?.adjustment != null && !log.length) log.push({ amount: Number(row.adjustment), note: String(row.note || ""), by: "", at: "" });
  const text = note.trim().slice(0, 240);
  log.push({ amount, note: text, by, at });
  const values = { adjustment: amount, note: text, adjustment_by: by, adjustment_at: at, adjustment_log: log, updated_at: at };
  const saved = row
    ? await dbUpdate(TABLE, `month=${eq(month)}&updated_at=${eq(row.updated_at)}`, values)
    : await dbInsertIgnore(TABLE, [{ month, ...values }], "month");
  return saved.length === 1;
}
