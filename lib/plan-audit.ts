// The self-check on a generated movement plan. Pure. Port of the audit block of
// finance-dashboard/tools/refresh_planning.ps1 (the plan-level checks).
//
// The plan is a work order a warehouse picks from, so it is checked before anyone acts on it. The pill on the Movement
// Plan says "audited" only when none of these found anything, and lists what it found when it did not.

import type { MoveLine } from "@/lib/types";

export type AuditIssue = { severity: "CRITICAL" | "MAJOR"; check: string; detail: string };

/** Every check this file runs, so the pill can say how many ran. */
export const PLAN_CHECKS = [
  "plan-duplicate-lines",
  "plan-self-transfer",
  "plan-missing-barcode",
  "plan-missing-size",
  "zero-unit-move",
  "size-set-violation",
  "plan-nonsellable",
  "plan-rejects-to-shop",
  "plan-over-committed",
  "plan-busts-ceiling",
  "capacity-known",
] as const;

const REJECT = /reject|-rej\b/i;
const B_GRADE_NAME = /-B$/i;

export type AuditContext = {
  /** Shop codes (retail floors). */
  shops: ReadonlySet<string>;
  /** What each (location|barcode) holds. A source not in the map is outside the tracked stock and is not judged. */
  held: ReadonlyMap<string, number>;
  /** Shop code to its ceiling (0 or missing: none). */
  capacity: ReadonlyMap<string, number>;
  /** Shop code to the pieces on its floor now. */
  onHand: ReadonlyMap<string, number>;
  /** "shop|design|colour" to the pieces sold there in 90 days. */
  colourSold90: ReadonlyMap<string, number>;
  /** A line of something that is not a sellable garment (packaging, fixtures). */
  nonSellable: (line: MoveLine) => boolean;
  /** Names for the messages. */
  name: (code: string) => string;
};

const keyOf = (line: MoveLine) => `${line.stage}|${line.from_loc}|${line.to_loc}|${line.barcode}`;

export function auditPlanLines(lines: readonly MoveLine[], ctx: AuditContext): { issues: AuditIssue[]; notes: string[] } {
  const issues: AuditIssue[] = [];
  const notes: string[] = [];
  const add = (severity: AuditIssue["severity"], check: string, detail: string) => issues.push({ severity, check, detail });

  const seen = new Map<string, number>();
  for (const line of lines) seen.set(keyOf(line), (seen.get(keyOf(line)) || 0) + 1);
  const dup = [...seen.values()].filter((n) => n > 1);
  if (dup.length) add("CRITICAL", "plan-duplicate-lines", `${dup.length} plan line(s) repeat the same stage, source, destination and barcode; ${dup.reduce((a, n) => a + n - 1, 0)} redundant line(s)`);

  const self = lines.filter((l) => l.from_loc === l.to_loc).length;
  if (self) add("CRITICAL", "plan-self-transfer", `${self} plan line(s) move stock to where it already is`);

  const noBarcode = lines.filter((l) => !l.barcode).length;
  if (noBarcode) add("CRITICAL", "plan-missing-barcode", `${noBarcode} plan line(s) have no barcode, so a picker cannot execute them`);

  const noSize = lines.filter((l) => !l.size).length;
  if (noSize) add("MAJOR", "plan-missing-size", `${noSize} plan line(s) have no size on the master data`);

  const zero = lines.filter((l) => !(l.units >= 1)).length;
  if (zero) add("MAJOR", "zero-unit-move", `${zero} plan line(s) move less than one piece`);

  // no pull-back may take a size out of a colour that still sells at that shop
  const live = new Set<string>();
  for (const l of lines) {
    if (l.stage === "pull-back" && ctx.shops.has(l.from_loc) && (ctx.colourSold90.get(`${l.from_loc}|${l.design_no}|${l.colour}`) || 0) > 0) live.add(`${l.from_loc}|${l.design_no}|${l.colour}`);
  }
  if (live.size) add("CRITICAL", "size-set-violation", `${live.size} pull-back colour(s) still sell at their shop: ${[...live].slice(0, 3).map((k) => { const [shop, design, colour] = k.split("|"); return `${design} ${colour} at ${ctx.name(shop)}`; }).join("; ")}${live.size > 3 ? "…" : ""}`);

  const nonSell = lines.filter(ctx.nonSellable);
  if (nonSell.length) add("CRITICAL", "plan-nonsellable", `${nonSell.length} line(s) / ${nonSell.reduce((a, l) => a + l.units, 0)} piece(s) move packaging or fixtures: ${[...new Set(nonSell.map((l) => l.category))].join(", ")}`);

  const rejects = lines.filter((l) => ctx.shops.has(l.to_loc) && (REJECT.test(`${l.item_name} ${l.design_desc} ${l.design_no}`) || /\d+B$/.test(l.design_no) || B_GRADE_NAME.test(l.item_name) || B_GRADE_NAME.test(l.barcode)));
  if (rejects.length) add("CRITICAL", "plan-rejects-to-shop", `${rejects.length} line(s) send reject or B-grade stock to a shop floor; it belongs to the factory outlet only`);

  // every source must hold what the plan takes out of it
  const out = new Map<string, number>();
  for (const l of lines) out.set(`${l.from_loc}|${l.barcode}`, (out.get(`${l.from_loc}|${l.barcode}`) || 0) + l.units);
  let over = 0;
  let phantom = 0;
  for (const [key, units] of out) {
    if (!ctx.held.has(key)) continue;
    const extra = units - (ctx.held.get(key) || 0);
    if (extra > 0.0001) {
      over += 1;
      phantom += extra;
    }
  }
  if (over) add("CRITICAL", "plan-over-committed", `${over} (source, barcode) pair(s) ship more than they hold; ${Math.round(phantom)} phantom piece(s)`);

  // Only a plan that SENDS stock into a shop and leaves it over its ceiling is wrong. A shop already over before the plan
  // that gets nothing in is a fact, so it is a note and does not block the list (Ata 2026-11-24).
  const inbound = new Map<string, number>();
  const outbound = new Map<string, number>();
  for (const l of lines) {
    if (ctx.shops.has(l.to_loc)) inbound.set(l.to_loc, (inbound.get(l.to_loc) || 0) + l.units);
    if (ctx.shops.has(l.from_loc)) outbound.set(l.from_loc, (outbound.get(l.from_loc) || 0) + l.units);
  }
  const bust: string[] = [];
  for (const code of ctx.shops) {
    const cap = ctx.capacity.get(code) || 0;
    if (cap <= 0) continue;
    const end = (ctx.onHand.get(code) || 0) + (inbound.get(code) || 0) - (outbound.get(code) || 0);
    if (end <= cap) continue;
    if ((inbound.get(code) || 0) > 0) bust.push(`${ctx.name(code)} ends at ${Math.round(end)} against a ceiling of ${Math.round(cap)} after ${Math.round(inbound.get(code) || 0)} sent in`);
    else notes.push(`${ctx.name(code)} was already over its ceiling (${Math.round(ctx.onHand.get(code) || 0)} on hand against ${Math.round(cap)}); this plan sends nothing in and takes ${Math.round(outbound.get(code) || 0)} out, ending ${Math.round(end - cap)} over.`);
  }
  if (bust.length) add("MAJOR", "plan-busts-ceiling", bust.join("; "));

  return { issues, notes };
}

export const formatIssue = (i: AuditIssue) => `${i.severity}: ${i.check} - ${i.detail}`;
