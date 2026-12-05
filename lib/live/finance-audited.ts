// Reads the audited P&L document from app_config and turns it into one row per month (lib/finance-audited.ts).
import { readAppConfig } from "@/lib/live/app-config";
import { auditedMonths, type AuditedMonth } from "@/lib/finance-audited";

export const AUDITED_KEY = "finance_pl_audited";

/** Rows oldest first. Empty when the document has not been imported yet. */
export async function readAuditedMonths(): Promise<AuditedMonth[]> {
  const doc = await readAppConfig<unknown>(AUDITED_KEY);
  return doc ? auditedMonths(doc) : [];
}
