import { DbError, dbInsert, dbSelect, dbUpdate, dbUpsert, eq } from "@/lib/api/db";

export type Outcome = "confirmed" | "no_answer" | "call_back" | "cancel" | "fake";
export type Issue = { id: number; order: string; type: string; note: string; at: string; by: string; open: boolean };

type OutcomeRow = { order_ref: string; status: Outcome; at: string; by: string };
type IssueRow = { id: number; order_ref: string; type: string; note: string; at: string; by: string; open: boolean };

const TYPES = ["late", "wrong", "quality", "size", "refund", "rider", "other"];

function issueFromRow(r: IssueRow): Issue {
  return { id: r.id, order: r.order_ref, type: r.type, note: r.note, at: r.at, by: r.by, open: r.open };
}

function pkt() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
}

export async function deskState(): Promise<{ outcomes: Record<string, { s: Outcome; at: string; by: string }>; issues: Issue[] }> {
  const [outcomeRows, issueRows] = await Promise.all([
    dbSelect<OutcomeRow>("app_ecom_outcomes"),
    dbSelect<IssueRow>("app_ecom_issues", "select=*&order=id.asc"),
  ]);
  const outcomes: Record<string, { s: Outcome; at: string; by: string }> = {};
  for (const r of outcomeRows) outcomes[r.order_ref] = { s: r.status, at: r.at, by: r.by };
  return { outcomes, issues: issueRows.map(issueFromRow) };
}

export async function saveOutcome(order: string, outcome: Outcome, email: string) {
  const name = order.trim().toUpperCase();
  if (!/^#?\d{3,8}$/.test(name.replace("#", "")) && !/^MND-\d+$/.test(name) && !/^#\d+$/.test(order.trim())) {
    if (!/#?\d+/.test(order)) throw new Error("bad-order");
  }
  await dbUpsert("app_ecom_outcomes", [{ order_ref: order.trim(), status: outcome, at: pkt(), by: email }], "order_ref");
}

export async function addIssue(order: string, type: string, note: string, email: string): Promise<number> {
  if (!TYPES.includes(type) || !order.trim()) throw new Error("bad-issue");
  const [row] = await dbInsert<IssueRow>("app_ecom_issues", [
    { order_ref: order.trim(), type, note: note.trim().slice(0, 240), at: pkt(), by: email, open: true },
  ]);
  if (!row) throw new DbError("app_ecom_issues insert returned no row");
  return row.id;
}

export async function closeIssue(id: number) {
  const rows = await dbUpdate<IssueRow>("app_ecom_issues", `id=${eq(id)}`, { open: false });
  if (rows.length === 0) throw new Error("missing");
}
