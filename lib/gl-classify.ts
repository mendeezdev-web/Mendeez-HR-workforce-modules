// Giving ledger accounts a class. An account GTech reports with a balance but the classification file does not place is
// left out of every balance-sheet and P&L figure; finance places it here. Pure, so the rules can be tested.
//
// The classification document (app_config gl_classification) keeps the shape it has: accounts keyed by the 14-digit code,
// each { c1, c2, c3, desc, sort, stmt }. An account already placed is never changed from here: moving one would shift
// every past and future figure, and that is a decision for a person editing the document with its history in front of them.

import { GL_SECTIONS } from "@/lib/constants";
import type { Account } from "@/lib/types";

export type ClassDoc = { accounts?: Record<string, Account & { c1?: string; c3?: string; stmt?: string; added_by?: string; added_at?: string }>; count?: number } & Record<string, unknown>;
export type Pick = { code: string; sort: number };
export type ClassifyError = "none" | "section" | "unknown" | "placed" | "many";

export const CLASSIFY_MAX = 50;

/** The classes finance can choose, in statement order (balance sheet first). */
export const CLASS_CHOICES = Object.entries(GL_SECTIONS)
  .map(([sort, s]) => ({ sort: Number(sort), label: s.label, stmt: s.stmt }))
  .sort((a, b) => a.sort - b.sort);

export function classifyAccounts(
  doc: ClassDoc | null,
  picks: Pick[],
  /** the accounts that are really unclassified right now, with the name GTech gives each */
  loose: Map<string, string>,
  by: string,
  at: string,
): { ok: true; doc: ClassDoc; added: number } | { ok: false; error: ClassifyError; code?: string } {
  if (!picks.length) return { ok: false, error: "none" };
  if (picks.length > CLASSIFY_MAX) return { ok: false, error: "many" };
  const accounts = { ...(doc?.accounts || {}) };
  const seen = new Set<string>();
  for (const p of picks) {
    const section = GL_SECTIONS[p.sort];
    if (!section) return { ok: false, error: "section", code: p.code };
    if (!loose.has(p.code) || seen.has(p.code)) return { ok: false, error: "unknown", code: p.code };
    if (accounts[p.code]?.sort != null) return { ok: false, error: "placed", code: p.code };
    seen.add(p.code);
    accounts[p.code] = { c1: section.label, c2: section.label, c3: section.label, desc: loose.get(p.code) || "", sort: p.sort, stmt: section.stmt, added_by: by, added_at: at };
  }
  return { ok: true, doc: { ...(doc || {}), accounts, count: Object.keys(accounts).length }, added: picks.length };
}

export const CLASSIFY_ERROR_TEXT: Record<ClassifyError | "who" | "save" | "changed", string> = {
  none: "Pick a class for at least one account.",
  section: "That class is not one the ledger knows.",
  unknown: "One of those accounts is not unplaced any more. Open the page again.",
  placed: "One of those accounts already has a class. It is not changed from here.",
  who: "Only the finance roles can give an account a class.",
  save: "The class could not be saved. Nothing was changed.",
  changed: "The classification was changed by someone else a moment ago. Nothing was saved; open the page again.",
  many: `At most ${CLASSIFY_MAX} accounts at a time.`,
};
