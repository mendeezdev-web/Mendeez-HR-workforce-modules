// Courier payment statements, stored (rules: lib/courier-statements.ts). The table is made by
// scripts/sql/courier-statements.sql; until it exists nothing can be saved and the pending list has no evidence.
import { userMessage } from "@/lib/services/errors";
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { invalidatePrefix } from "@/lib/services/cache";
import { oldJson } from "@/lib/live/old-dashboard";
import {
  STATEMENT_COURIERS, STATEMENT_MAX_ROWS, buildEvidence, evidenceKeys, statementSig, summaryOf,
  type Evidence, type StatementLine, type StatementReturn, NO_EVIDENCE,
} from "@/lib/courier-statements";

const TABLE = "app_courier_statements";

export type StatementListItem = {
  id: number; courier: string; label: string; file_name: string; ref: string; by_name: string; at: string;
  summary: { rows?: number; paid?: number; cod?: number; charges?: number; from?: string; to?: string; returns?: number; net_payable?: number };
  removed: { by?: string; at?: string; reason?: string } | null;
};

/** The evidence from every kept statement. A missing table or a failed read means none: the page still works. */
export async function readEvidence(): Promise<Evidence> {
  try {
    const rows = await dbSelect<{ id: number; paid_keys: string[]; ret_keys: string[] }>(TABLE, "select=id,paid_keys,ret_keys&removed=is.null&order=id.asc&limit=2000");
    return buildEvidence(rows);
  } catch {
    return NO_EVIDENCE;
  }
}

export async function listStatements(): Promise<StatementListItem[]> {
  const rows = await dbSelect<StatementListItem>(TABLE, "select=id,courier,label,file_name,ref,by_name,at,summary,removed&order=id.desc&limit=500");
  return rows;
}

export type SaveStatementResult = { ok: true; id: number; rows: number; paid: number; returns: number } | { ok: false; error: "courier" | "big" | "duplicate" | "save"; detail?: string };

export async function saveStatement(input: {
  courier: string; label: string; fileName: string; ref: string; by: string; byName: string; lines: StatementLine[]; returns: StatementReturn[];
}): Promise<SaveStatementResult> {
  if (!(STATEMENT_COURIERS as readonly string[]).includes(input.courier)) return { ok: false, error: "courier" };
  if (input.lines.length > STATEMENT_MAX_ROWS) return { ok: false, error: "big" };
  const sig = statementSig(input.lines);
  const existing = await dbSelect<{ id: number; ref: string; sig: number | null }>(TABLE, `select=id,ref,sig&courier=${eq(input.courier)}&removed=is.null&limit=2000`);
  const ref = input.ref.trim().toUpperCase();
  if (existing.some((u) => u.sig === sig || (ref && String(u.ref || "").toUpperCase() === ref))) return { ok: false, error: "duplicate" };
  const summary = summaryOf(input.lines, input.returns.length);
  const keys = evidenceKeys(input.lines, input.returns);
  for (let attempt = 0; attempt < 3; attempt++) {
    const last = await dbSelect<{ id: number }>(TABLE, "select=id&order=id.desc&limit=1");
    const id = (last[0]?.id || 0) + 1;
    try {
      await dbInsert(TABLE, [{
        id, courier: input.courier, label: input.label.slice(0, 80), file_name: input.fileName.slice(0, 120), ref: input.ref.slice(0, 60),
        by_email: input.by, by_name: input.byName, at: new Date().toISOString(), summary, statement: {}, rows: input.lines, returns: input.returns,
        sig, removed: null, paid_keys: keys.paid, ret_keys: keys.ret,
      }]);
      invalidatePrefix("courier:pending");
      return { ok: true, id, rows: summary.rows, paid: summary.paid, returns: summary.returns };
    } catch (e) {
      if (/409|23505|duplicate key/i.test(e instanceof Error ? e.message : "")) continue;
      return { ok: false, error: "save", detail: userMessage(e, "the database did not accept it") };
    }
  }
  return { ok: false, error: "save", detail: "Another statement was saved at the same moment. Try again." };
}

/** Marks a statement removed, with who and why. Its evidence stops counting; the statement stays on file. */
export async function removeStatement(id: number, by: string, reason: string): Promise<boolean> {
  const done = await dbUpdate<{ id: number }>(TABLE, `id=${eq(id)}&removed=is.null`, { removed: { by, at: new Date().toISOString(), reason } });
  invalidatePrefix("courier:pending");
  return done.length > 0;
}

// ---- the old dashboard's statements --------------------------------------------------------------------------------------------
type OldIndex = { uploads?: { id: number; courier?: string; label?: string; file_name?: string; ref?: string; at?: string; by?: string; by_name?: string; summary?: { rows?: number; paid?: number }; removed?: { by?: string; at?: string; reason?: string } | null; sig?: number }[] };
type OldPay = { rows?: Partial<StatementLine>[]; returns?: Partial<StatementReturn>[]; statement?: object; removed?: { by?: string; at?: string; reason?: string } | null };

export type OldStatementPlan = { id: number; courier: string; label: string; at: string; rows: number; paid: number; state: "new" | "here"; removed: boolean };

export async function oldStatementPlan(): Promise<OldStatementPlan[]> {
  const idx = await oldJson<OldIndex>("data/app/courier_payments/index.json");
  if (!idx) throw new Error("The old dashboard has no courier statements (data/app/courier_payments/index.json is not there).");
  const here = new Set((await dbSelect<{ id: number }>(TABLE, "select=id&limit=5000")).map((r) => r.id));
  return (idx.uploads || []).filter((u) => Number(u.id) > 0).map((u) => ({
    id: Number(u.id), courier: String(u.courier ?? ""), label: String(u.label ?? ""), at: String(u.at ?? ""),
    rows: Number(u.summary?.rows) || 0, paid: Number(u.summary?.paid) || 0, state: here.has(Number(u.id)) ? "here" as const : "new" as const, removed: !!u.removed,
  })).sort((a, b) => a.id - b.id);
}

/** Copies the old statements not kept here yet, with their own numbers, so the statement numbers shown beside a parcel stay the same. */
export async function importOldStatements(ids: number[]) {
  const plan = new Map((await oldStatementPlan()).map((p) => [p.id, p]));
  const idx = await oldJson<OldIndex>("data/app/courier_payments/index.json");
  let added = 0;
  const skipped: number[] = [];
  for (const id of ids) {
    const p = plan.get(id);
    const meta = idx?.uploads?.find((u) => Number(u.id) === id);
    const old = p && p.state === "new" ? await oldJson<OldPay>(`data/app/courier_payments/pay_${id}.json`) : null;
    if (!p || !meta || !old) { skipped.push(id); continue; }
    const num = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? Math.round(x) : 0; };
    const lines: StatementLine[] = (old.rows || []).map((r) => ({ cn: String(r.cn ?? ""), order: String(r.order ?? ""), cod: num(r.cod), charges: num(r.charges), paid: num(r.paid), date: String(r.date ?? ""), ref: String(r.ref ?? "") }));
    const returns: StatementReturn[] = (old.returns || []).map((r) => ({ cn: String(r.cn ?? ""), order: String(r.order ?? ""), date: String(r.date ?? "") }));
    const removed = meta.removed || old.removed || null;
    const keys = evidenceKeys(lines, returns);
    await dbInsert(TABLE, [{
      id, courier: p.courier || "Other", label: p.label.slice(0, 80), file_name: String(meta.file_name ?? "").slice(0, 120), ref: String(meta.ref ?? "").slice(0, 60),
      by_email: String(meta.by ?? ""), by_name: String(meta.by_name ?? ""), at: p.at || new Date().toISOString(),
      summary: summaryOf(lines, returns.length), statement: old.statement ?? {}, rows: lines, returns, sig: statementSig(lines),
      removed: removed ? { by: removed.by || "", at: removed.at || "", reason: removed.reason || "" } : null, paid_keys: keys.paid, ret_keys: keys.ret,
    }]);
    added++;
  }
  if (added) invalidatePrefix("courier:pending");
  return { added, skipped };
}
