// The e-com targets form: which fields it edits, and how a submitted form becomes the document.
// Plain data and pure functions, so the rules can be tested without a database.
//
// Only the fields listed in FIELD_GROUPS are changed. Everything else in the document (the weekly spend plans, the
// category overrides, the notes, the status text) is kept exactly as it was.

import { FIELD_GROUPS } from "@/lib/constants";
import type { EcomTargets, FieldDef, FormResult } from "@/lib/types";

export const ALL_FIELDS: FieldDef[] = FIELD_GROUPS.flatMap((g) => g.fields);

export const fieldName = (f: FieldDef) => f.path.join(".");

/** The value of a field in a document, as text for the form. Missing values read as empty. */
export function valueAt(doc: EcomTargets, path: string[]): string {
  let cur: unknown = doc;
  for (const key of path) {
    if (!cur || typeof cur !== "object") return "";
    cur = (cur as Record<string, unknown>)[key];
  }
  if (cur === null || cur === undefined) return "";
  if (typeof cur === "boolean") return cur ? "on" : "";
  return String(cur);
}

function parseField(text: string, f: FieldDef): number | string | boolean | null {
  const t = text.trim();
  if (f.kind === "check") return text === "on";
  if (f.kind === "text") return t === "" ? null : t;
  if (t === "") return null;
  const pattern = f.kind === "int" ? /^\d+$/ : /^\d+(\.\d{1,2})?$/;
  if (!pattern.test(t)) return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  if (f.min !== undefined && n < f.min) return null;
  if (f.max !== undefined && n > f.max) return null;
  return n;
}

/**
 * Reads the submitted form into a new document. `current` is the stored document, which is copied, not changed. `fields`
 * are the ones this person may change: anything else in the form is not looked at.
 * Errors are short codes the page shows: "invalid:<field>", "channel" (split does not add to 100), "month"
 * (next month is not YYYY-MM).
 */
export function readEcomTargetsForm(form: Record<string, string>, current: EcomTargets, fields: FieldDef[] = ALL_FIELDS): FormResult {
  const value = structuredClone(current) as Record<string, unknown>;
  for (const f of fields) {
    const name = fieldName(f);
    const raw = form[name] ?? "";
    const parsed = parseField(raw, f);
    if (parsed === null && f.kind !== "check") {
      // An empty optional text field (the next month may be left blank) is kept as it was, not cleared.
      if (f.kind === "text") continue;
      // A blank optional number is "no target": stored as null. Anything typed must still be a valid number.
      if (!(f.optional && raw.trim() === "")) return { ok: false, error: `invalid:${name}` };
    }
    let parent: Record<string, unknown> = value;
    for (const key of f.path.slice(0, -1)) {
      const next = parent[key];
      if (!next || typeof next !== "object") parent[key] = {};
      parent = parent[key] as Record<string, unknown>;
    }
    parent[f.path[f.path.length - 1]] = parsed;
  }

  const split = ["meta", "snapchat", "tiktok", "google"].reduce((s, k) => s + Number((value.channel_split_pct as Record<string, number>)[k] ?? 0), 0);
  if (split !== 100) return { ok: false, error: "channel" };

  const month = (value.next_month as Record<string, unknown> | undefined)?.month;
  if (month !== undefined && month !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month))) return { ok: false, error: "month" };

  return { ok: true, value };
}
