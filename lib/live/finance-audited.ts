// Reads the audited P&L document from app_config and turns it into one row per month (lib/finance-audited.ts).
import { AUDITED_KEY } from "@/lib/constants";
import type { AuditedBalanceSheet, AuditedMonth, AuditedPlan, AuditedUpload } from "@/lib/types";
import { readAppConfig } from "@/lib/live/app-config";
import { dbRpc, dbSelect } from "@/lib/api/db";
import { invalidate } from "@/lib/services/cache";
import { auditedMonths } from "@/lib/finance-audited";
import { auditedBalanceSheet } from "@/lib/finance/balance-sheet";

/** Rows oldest first. Empty when the document has not been imported yet. */
export async function readAuditedMonths(): Promise<AuditedMonth[]> {
  const doc = await readAppConfig<unknown>(AUDITED_KEY);
  return doc ? auditedMonths(doc) : [];
}

/** The audited balance sheet's last two snapshots. Null when the document or its balance sheet is missing. */
export async function readAuditedBalanceSheet(): Promise<AuditedBalanceSheet | null> {
  const doc = await readAppConfig<unknown>(AUDITED_KEY);
  return doc ? auditedBalanceSheet(doc) : null;
}

/** The saved uploads, newest first (without the copies they replaced). Null when the history cannot be read or is not set up. */
export async function auditedUploads(limit = 20): Promise<AuditedUpload[] | null> {
  try {
    return await dbSelect<AuditedUpload>("app_audited_uploads", `select=id,at,by,file,months,first,last,added,changed,dropped&order=id.desc&limit=${limit}`);
  } catch {
    return null;
  }
}

/**
 * Saves the accounts and their history line in one database step, only if nobody saved since `seen`. Returns false when
 * somebody did. Throws "not-ready" before 0024 has been run, and "save" on any other failure.
 */
export async function saveAudited(doc: unknown, seen: string | null, row: AuditedPlan & { file: string; by: string }): Promise<boolean> {
  const { asOf, ...rest } = row;
  try {
    return await dbRpc<boolean>("app_audited_save", { p_key: AUDITED_KEY, p_doc: doc, p_seen: seen, p_row: { ...rest, as_of: asOf, ref: crypto.randomUUID() } });
  } catch (e) {
    const text = e instanceof Error ? e.message : "failed";
    console.warn("[finance] audited accounts not saved:", text.slice(0, 160));
    throw new Error(/PGRST202|PGRST205|42883|42P01/.test(text) ? "not-ready" : "save");
  } finally {
    // also after a failure: the answer may have been lost after the save was made
    invalidate(`app-config:${AUDITED_KEY}`);
  }
}
