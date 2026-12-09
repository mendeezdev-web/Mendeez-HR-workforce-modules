// Reads the audited P&L document from app_config and turns it into one row per month (lib/finance-audited.ts).
import { AUDITED_KEY } from "@/lib/constants";
import type { AuditedBalanceSheet, AuditedMonth } from "@/lib/types";
import { readAppConfig } from "@/lib/live/app-config";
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
