// The RM pay form: the tiers and the start month of regional sales manager commission (app_config key "rm_pay").
// Plain data and pure functions. The tiers pay the highest tier the achievement reaches.
//
// Access: finance only (the finance module). Shop logins never reach this, and the amounts are not shown anywhere else.

import { MAX_TIERS, RM_PAY_ERRORS } from "@/lib/constants";
import type { RmPayDoc, RmPayResult, RmTier } from "@/lib/types";

/**
 * Reads the submitted tier rows into a new document. `mins` and `amounts` are the rows in order; a row with both boxes
 * blank is dropped (that is how a tier is removed). Returns the document with the tiers sorted highest first.
 * Error codes: "none" (no tiers), "row:<n>" (row n is half filled or not a valid number), "dup" (two tiers with the
 * same achievement), "from" (start month is not a date), "too-many".
 */
export function readRmPayForm(input: { mins: string[]; amounts: string[]; from: string }, current: RmPayDoc): RmPayResult {
  const rows: RmTier[] = [];
  const n = Math.max(input.mins.length, input.amounts.length);
  for (let i = 0; i < n; i++) {
    const min = (input.mins[i] ?? "").trim();
    const amount = (input.amounts[i] ?? "").trim();
    if (min === "" && amount === "") continue;
    if (min === "" || amount === "") return { ok: false, error: `row:${i + 1}` };
    if (!/^\d{1,3}$/.test(min) || Number(min) > 300) return { ok: false, error: `row:${i + 1}` };
    if (!/^\d{1,9}$/.test(amount)) return { ok: false, error: `row:${i + 1}` };
    rows.push({ min_achievement_pct: Number(min), amount: Number(amount) });
  }
  if (rows.length === 0) return { ok: false, error: "none" };
  if (rows.length > MAX_TIERS) return { ok: false, error: "too-many" };

  const seen = new Set<number>();
  for (const r of rows) {
    if (seen.has(r.min_achievement_pct)) return { ok: false, error: "dup" };
    seen.add(r.min_achievement_pct);
  }

  const from = input.from.trim();
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(from) && !Number.isNaN(Date.parse(from + "T00:00:00Z"));
  if (!validDate) return { ok: false, error: "from" };

  rows.sort((a, b) => b.min_achievement_pct - a.min_achievement_pct);
  return { ok: true, value: { ...structuredClone(current), from, tiers: rows } };
}

export function rmPayError(code: string | undefined): string {
  if (!code) return "";
  if (code.startsWith("row:")) return `Tier row ${code.slice(4)}: fill both the achievement and the amount, or leave both blank to remove it. Achievement is 0 to 300 (%), amount is whole rupees.`;
  return RM_PAY_ERRORS[code] ?? "";
}
