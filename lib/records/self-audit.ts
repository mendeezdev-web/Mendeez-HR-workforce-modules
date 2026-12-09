// The self-audit records and config, read from Supabase.
//
// Two tables:
//   - app_config row "self_audit_config": the shop-wide rules (working days, deadlines, categories, reasons).
//   - app_self_audit_docs: one row per file. key "<shop code>" is the shop's round book (rounds, variances, found
//     history); key "<shop code>_<YYYY-MM>" is that shop's daily counts for the month.
//
// The readers are synchronous, so each async entry point first calls warmSelfAudit(keys) with the keys it needs, and
// then reads them with selfAuditDoc(key) / selfAuditConfig(). A document is refetched after 60 seconds.
// Server-only. warmSelfAudit throws when Supabase cannot be read, so a page shows an error instead of an empty audit.
import { FRESH_MS_1_MIN, SELF_AUDIT_CONFIG_KEY, SELF_AUDIT_TABLE, selfAuditHeld } from "@/lib/constants";
import type { SelfAuditDoc } from "@/lib/types";
import { dbSelect, dbUpsert } from "@/lib/api/db";
import { readAppConfig } from "@/lib/live/app-config";

let heldConfig: { at: number; doc: SelfAuditDoc | null } | null = null;

/** Loads the config and the given documents into memory. Documents fetched within the last minute are reused. */
export async function warmSelfAudit(keys: string[]): Promise<void> {
  const now = Date.now();
  if (!heldConfig || now - heldConfig.at >= FRESH_MS_1_MIN) {
    heldConfig = { at: now, doc: await readAppConfig<SelfAuditDoc>(SELF_AUDIT_CONFIG_KEY, { fresh: true }) };
  }
  const want = [...new Set(keys)].filter((key) => {
    const hit = selfAuditHeld.get(key);
    return !hit || now - hit.at >= FRESH_MS_1_MIN;
  });
  if (!want.length) return;
  // Keys are shop codes and months: digits, dashes and underscores only, so they need no escaping.
  const rows = await dbSelect<{ key: string; doc: SelfAuditDoc }>(SELF_AUDIT_TABLE, `select=key,doc&key=in.(${want.join(",")})&limit=1000`);
  const found = new Map(rows.map((row) => [row.key, row.doc]));
  for (const key of want) selfAuditHeld.set(key, { at: now, doc: found.get(key) ?? null });
}

/** A loaded document, or null when the file was never saved. Throws if warmSelfAudit did not load it first. */
export function selfAuditDoc(key: string): SelfAuditDoc | null {
  const hit = selfAuditHeld.get(key);
  if (!hit) throw new Error(`self-audit document ${key} was read before it was loaded`);
  return hit.doc;
}

/** The loaded shop-wide config, or an empty object when none is saved. Throws if warmSelfAudit did not load it first. */
export function selfAuditConfig(): SelfAuditDoc {
  if (!heldConfig) throw new Error("self-audit config was read before it was loaded");
  return heldConfig.doc || {};
}

/** Reads one document straight from the database, skipping the 60 second copy. The count's writes read this first, so
 *  they never save over a newer version. Returns null when the document was never saved. */
export async function readSelfAuditDoc(key: string): Promise<SelfAuditDoc | null> {
  const rows = await dbSelect<{ doc: SelfAuditDoc }>(SELF_AUDIT_TABLE, `select=doc&key=eq.${encodeURIComponent(key)}&limit=1`);
  return rows[0]?.doc ?? null;
}

/** Saves one document (used by the import script and the count forms). */
export async function saveSelfAuditDoc(key: string, shop: string, month: string | null, doc: SelfAuditDoc): Promise<void> {
  await dbUpsert(SELF_AUDIT_TABLE, [{ key, shop, month, doc, updated_at: new Date().toISOString() }], "key");
  selfAuditHeld.delete(key);
}

/** Keys for a shop's round book and its month files. */
export const roundKey = (code: string) => code;
export const monthKey = (code: string, month: string) => `${code}_${month}`;

/** Every key a set of shops and months needs: each shop's round book, and its month file for each month. Months that
 *  are not 'YYYY-MM' are dropped, so a bad query value can never reach the database filter. */
export function keysFor(codes: string[], months: string[]): string[] {
  const valid = months.filter((m) => /^\d{4}-\d{2}$/.test(m));
  return codes.flatMap((code) => [roundKey(code), ...valid.map((m) => monthKey(code, m))]);
}
