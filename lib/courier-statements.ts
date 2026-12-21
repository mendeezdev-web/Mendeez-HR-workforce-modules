// Courier payment statements: what a courier says it paid and what it says came back. Pure rules; the saving is in
// lib/live/courier-statements.ts.
//
// A line the courier PAID cash for was delivered. A parcel on the statement's return sheet came back. These are the
// only things that let the pending list close a problem without a GTech fix or a hand clear:
//   in transit too long          -> a statement paid it (delivered) or listed it as returned
//   returned, no return in GTech -> a statement paid its cash (it was delivered)
//   delivered, GTech posted return -> a statement lists it as returned (GTech's return is right)

import type { Flag } from "@/lib/types";
import { keyOf } from "@/lib/finance/courier-recon";

export const STATEMENT_COURIERS = ["BlueEx", "M&P", "TCS", "Leopards", "Dex", "Other"] as const;
export const STATEMENT_MAX_ROWS = 20000;

export type StatementLine = { cn: string; order: string; cod: number; charges: number; paid: number; date: string; ref: string };
export type StatementReturn = { cn: string; order: string; date: string };
export type Evidence = { paid: Record<string, number>; ret: Record<string, number> };

const s = (v: unknown, max = 60) => String(v ?? "").trim().slice(0, max);
const money = (v: unknown) => {
  const raw = String(v ?? "").replace(/[^0-9.\-]/g, "");
  const x = Number(raw);
  return raw !== "" && Number.isFinite(x) ? Math.round(x) : 0;
};
const day = (v: unknown) => {
  const t = String(v ?? "").trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  const dmy = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/.exec(t);
  const out = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : dmy ? `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}` : "";
  return out && !Number.isNaN(Date.parse(out)) ? out : "";
};

const ALIAS: Record<keyof StatementLine | "tax", RegExp> = {
  cn: /^(cn|c\.?n\.?|consignment( ?(no|number|#))?|tracking( ?(no|number|#|id))?|cn ?(no|number|#))$/i,
  order: /^(order( ?(no|number|id|#|ref))?|reference( ?(no|number))?|customer ?ref|ref ?no)$/i,
  cod: /^(cod|cod ?amount|amount|collected( ?amount)?|invoice ?amount|cash ?collected)$/i,
  charges: /^(charges|delivery ?charges|shipping ?charges|service ?charges|fee|fees)$/i,
  tax: /^(tax|gst|sales ?tax|fed|tax ?amount)$/i,
  paid: /^(paid|net|net ?amount|payable|net ?payable|amount ?paid|payment)$/i,
  date: /^(date|delivery ?date|delivered ?(on|date)|booking ?date|dispatch ?date)$/i,
  ref: /^(statement|statement ?(no|ref)|voucher|payment ?ref|batch)$/i,
};

/** Which column is which, by the header words. -1 when a column is not there. */
export function guessStatementCols(header: string[]) {
  const at = (key: keyof typeof ALIAS) => header.findIndex((h) => ALIAS[key].test(String(h ?? "").trim()));
  return { cn: at("cn"), order: at("order"), cod: at("cod"), charges: at("charges"), tax: at("tax"), paid: at("paid"), date: at("date"), ref: at("ref") };
}

/** Reads a pasted statement (rows of cells, header first). Lines with no CN or order, or no amount, are left out. */
export function parseStatement(rows: string[][]): { lines: StatementLine[]; error: string; header: string[] } {
  if (rows.length < 2) return { lines: [], error: "Paste the header row and at least one line.", header: [] };
  const hi = rows.findIndex((r) => {
    const c = guessStatementCols(r);
    return (c.cn >= 0 || c.order >= 0) && (c.cod >= 0 || c.paid >= 0);
  });
  if (hi < 0) return { lines: [], error: "The header needs a CN (or order no) column and a COD or paid column.", header: rows[0].map((x) => String(x ?? "")) };
  const header = rows[hi].map((x) => String(x ?? ""));
  const c = guessStatementCols(header);
  const g = (r: string[], i: number) => (i >= 0 && i < r.length ? String(r[i] ?? "").trim() : "");
  const lines: StatementLine[] = [];
  for (const r of rows.slice(hi + 1)) {
    const cod = money(g(r, c.cod));
    const charges = money(g(r, c.charges)) + money(g(r, c.tax));
    let paid = money(g(r, c.paid));
    if (!paid && cod) paid = cod - charges;
    const line: StatementLine = { cn: s(g(r, c.cn), 40), order: s(g(r, c.order), 40), cod, charges, paid, date: day(g(r, c.date)), ref: s(g(r, c.ref)) };
    if ((line.cn || line.order) && (line.paid || line.cod)) lines.push(line);
  }
  return lines.length ? { lines, error: "", header } : { lines: [], error: "No lines with a CN (or order number) and an amount.", header };
}

/** The statement's return sheet: one CN (or order no) per line or separated by commas. */
export function parseReturns(text: string): StatementReturn[] {
  const seen = new Set<string>();
  const out: StatementReturn[] = [];
  for (const part of String(text ?? "").split(/[\n,;\t]+/)) {
    const v = s(part, 40);
    const k = keyOf(v, "");
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push({ cn: v, order: "", date: "" });
  }
  return out;
}

export function summaryOf(lines: StatementLine[], returns: number) {
  const dates = lines.map((l) => l.date).filter(Boolean).sort();
  return {
    rows: lines.length,
    cod: lines.reduce((a, l) => a + l.cod, 0),
    charges: lines.reduce((a, l) => a + l.charges, 0),
    paid: lines.reduce((a, l) => a + l.paid, 0),
    from: dates[0] || "",
    to: dates[dates.length - 1] || "",
    returns,
  };
}

/** A fingerprint of the money lines, so uploading the same statement twice is caught but a corrected one is not. */
export function statementSig(lines: StatementLine[]): number {
  const text = lines.map((l) => [l.cn || l.order, l.cod, l.charges, l.paid].join(":")).sort().join("|");
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return h;
}

/** The keys a statement is evidence for: paid cash (delivered) and returned. */
export function evidenceKeys(lines: StatementLine[], returns: StatementReturn[]) {
  const paid = new Set<string>();
  const ret = new Set<string>();
  for (const l of lines) {
    const k = keyOf(l.cn, l.order);
    if (k && l.paid > 0) paid.add(k);
  }
  for (const r of returns) {
    const k = keyOf(r.cn, r.order);
    if (k) ret.add(k);
  }
  return { paid: [...paid], ret: [...ret] };
}

/** Every kept statement's keys as one map, the earliest statement speaking for a key. */
export function buildEvidence(statements: { id: number; paid_keys: string[]; ret_keys: string[] }[]): Evidence {
  const ev: Evidence = { paid: {}, ret: {} };
  for (const st of [...statements].sort((a, b) => a.id - b.id)) {
    for (const k of st.paid_keys || []) if (!(k in ev.paid)) ev.paid[k] = st.id;
    for (const k of st.ret_keys || []) if (!(k in ev.ret)) ev.ret[k] = st.id;
  }
  return ev;
}

export const NO_EVIDENCE: Evidence = { paid: {}, ret: {} };

/** A problem a statement settles, with the words shown beside it. Null when the statement says nothing about it. */
export function settledByStatement(now: Flag, key: string, ev: Evidence): { now: Flag; how: string } | null {
  const paid = ev.paid[key];
  const ret = ev.ret[key];
  if (now === "stuck" && (paid || ret)) return paid ? { now: "ok_delivered", how: `paid on courier statement #${paid}` } : { now: "ok_returned", how: `returned on courier statement #${ret}` };
  if (now === "return_not_posted" && paid) return { now: "ok_delivered", how: `courier statement #${paid} paid its cash - it was delivered` };
  if (now === "delivered_but_return_posted" && ret) return { now: "ok_returned", how: `courier statement #${ret} lists it as returned - GTech's return is right` };
  return null;
}

export const STATEMENT_ERROR_TEXT = {
  courier: "Pick the courier.",
  reason: "Say why this statement is removed (a few words).",
  duplicate: "This statement is already uploaded.",
  big: `More than ${STATEMENT_MAX_ROWS} lines. Split the file.`,
} as const;
