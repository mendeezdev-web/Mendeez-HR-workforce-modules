import { ECOM_DESK_TYPES, OUTCOME_LOG_ROWS } from "@/lib/constants";
import type { EcomDeskIssue, EcomDeskOutcome, IssueRow, OutcomeLogRow, OutcomeRow, OutcomeStory } from "@/lib/types";
import { outcomeStories } from "@/lib/ecom-desk-rules";
import { DbError, dbInsert, dbSelect, dbUpdate, dbUpsert, eq } from "@/lib/api/db";

function issueFromRow(r: IssueRow): EcomDeskIssue {
  return { id: r.id, order: r.order_ref, type: r.type, note: r.note, at: r.at, by: r.by, open: r.open };
}

function pkt() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
}

// The call-result log. Missing table (scripts/sql/ecom-desk.sql not run yet) or a failed read: no history, said once
// in the server log, and the desk still shows the latest result of every order.
let logWarned = false;
async function outcomeLog(): Promise<OutcomeLogRow[]> {
  try {
    return await dbSelect<OutcomeLogRow>("app_ecom_outcome_log", `select=id,order_ref,status,at,by&order=id.desc&limit=${OUTCOME_LOG_ROWS}`);
  } catch (e) {
    if (!logWarned) console.warn("[ecom-desk] call history not available (run scripts/sql/ecom-desk.sql):", e instanceof Error ? e.message.slice(0, 120) : "read failed");
    logWarned = true;
    return [];
  }
}

export async function deskState(): Promise<{
  outcomes: Record<string, { s: EcomDeskOutcome; at: string; by: string }>;
  stories: Record<string, OutcomeStory>;
  issues: EcomDeskIssue[];
}> {
  const [outcomeRows, issueRows, logRows] = await Promise.all([
    dbSelect<OutcomeRow>("app_ecom_outcomes"),
    dbSelect<IssueRow>("app_ecom_issues", "select=*&order=id.asc"),
    outcomeLog(),
  ]);
  const outcomes: Record<string, { s: EcomDeskOutcome; at: string; by: string }> = {};
  for (const r of outcomeRows) outcomes[r.order_ref] = { s: r.status, at: r.at, by: r.by };
  return { outcomes, stories: outcomeStories(logRows), issues: issueRows.map(issueFromRow) };
}

export async function saveOutcome(order: string, outcome: EcomDeskOutcome, email: string) {
  const name = order.trim().toUpperCase();
  if (!/^#?\d{3,8}$/.test(name.replace("#", "")) && !/^MND-\d+$/.test(name) && !/^#\d+$/.test(order.trim())) {
    if (!/#?\d+/.test(order)) throw new Error("bad-order");
  }
  const row = { order_ref: order.trim(), status: outcome, at: pkt(), by: email };
  // The first result of an order that was saved before the log existed is copied into the log, so it is not lost
  // when this save replaces it.
  let earlier: OutcomeRow[] = [];
  try {
    const [logged] = await dbSelect<{ id: number }>("app_ecom_outcome_log", `select=id&order_ref=${eq(row.order_ref)}&limit=1`);
    if (!logged) earlier = await dbSelect<OutcomeRow>("app_ecom_outcomes", `select=order_ref,status,at,by&order_ref=${eq(row.order_ref)}&limit=1`);
  } catch {
    earlier = [];
  }
  await dbUpsert("app_ecom_outcomes", [row], "order_ref");
  // The latest result above is what the desk works from. The log keeps every result; if it cannot be written the
  // save still stands and the gap is reported in the server log.
  try {
    await dbInsert("app_ecom_outcome_log", [...earlier, row]);
  } catch (e) {
    console.warn("[ecom-desk] call history not saved (run scripts/sql/ecom-desk.sql):", e instanceof Error ? e.message.slice(0, 120) : "write failed");
  }
}

export async function addIssue(order: string, type: string, note: string, email: string): Promise<number> {
  if (!ECOM_DESK_TYPES.includes(type) || !order.trim()) throw new Error("bad-issue");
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
