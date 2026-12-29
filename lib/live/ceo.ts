import { GOAL } from "@/lib/constants";
import type { CeoNote, CeoNoteRow } from "@/lib/types";
import { geminiConfigured, geminiText } from "@/lib/api/gemini";
import { dbDelete, dbInsert, dbSelect } from "@/lib/api/db";
import { listAccounts } from "@/lib/records/bank";
import { inputsFor } from "@/lib/records/finance-inputs";
import { getGlMonth, glConfigured } from "@/lib/api/gl";
import { dbConfigured } from "@/lib/api/gtech";
import { getRetailMonth } from "@/lib/live/retail-month";
import { readAuditedMonths } from "@/lib/live/finance-audited";
import { goalBox } from "@/lib/finance/goal-box";
import { pktToday } from "@/lib/services/dates";

function fromRow(r: CeoNoteRow): CeoNote {
  return { at: new Date(r.at).toISOString(), question: r.question, answer: r.answer };
}

export function ceoConfigured() {
  return geminiConfigured();
}

/** The newest notes first. Throws when the table cannot be read. */
export async function ceoNotes(): Promise<CeoNote[]> {
  const rows = await dbSelect<CeoNoteRow>("app_ceo_notes", "select=*&order=id.desc&limit=8");
  return rows.map(fromRow);
}

/** The goal against the last audited month. Read apart from the ledger, so it shows when the ledger does not answer. */
export async function ceoGoal() {
  return goalBox(GOAL, await readAuditedMonths(), pktToday().slice(0, 7));
}

export async function ceoSnapshot() {
  const gl = glConfigured() ? await getGlMonth() : null;
  const month = gl ? gl.from.slice(6, 10) + "-" + gl.from.slice(0, 2) : "";
  const typed = month ? await inputsFor(month) : null;
  let shopNet: number | null = null;
  if (dbConfigured()) {
    try {
      shopNet = (await getRetailMonth()).net;
    } catch {
      shopNet = null;
    }
  }
  const banks = (await listAccounts()).map((a) => ({
    label: `${a.bank} · ${a.last4}`,
    movement: Math.round(a.credit - a.debit),
    lines: a.lines,
  }));
  return {
    goal: GOAL,
    gl,
    typed,
    shopNet,
    banks,
  };
}

export async function askCeo(question: string) {
  const q = question.trim().slice(0, 500);
  if (!q) throw new Error("empty");
  if (!geminiConfigured()) throw new Error("missing-key");
  const [snap, box] = await Promise.all([ceoSnapshot(), ceoGoal()]);
  const context = {
    goal_monthly_net_pkr: snap.goal,
    last_audited_month: box.closed ? { month: box.closed.month, net: Math.round(box.closed.net), short_of_goal_by: Math.round(box.closed.gap) } : null,
    months_ended_without_audited_accounts: box.waiting,
    open_month: { month: box.open, net: "not closed" },
    ledger_open_month_before_close: snap.gl
      ? {
          from: snap.gl.from,
          to: snap.gl.to,
          income: Math.round(snap.gl.income),
          expense: Math.round(snap.gl.expense),
          net_before_month_end_close_too_high: Math.round(snap.gl.net),
          typed_adjustment: snap.typed?.adjustment,
          adjustment_note: snap.typed?.note || "",
          assets: Math.round(snap.gl.assets),
          liabilities: Math.round(snap.gl.liabilities),
          equity: Math.round(snap.gl.equity),
          trial_balance_gap: Math.round(snap.gl.imbalance),
        }
      : null,
    shop_sales_gst_included_giftkarte_excluded: snap.shopNet == null ? null : Math.round(snap.shopNet),
    pasted_bank_movement_not_a_balance: snap.banks,
  };
  const answer = await geminiText(
    "You are the private strategist for Mendeez, a Karachi menswear retailer. Money is PKR. The monthly net goal is 1 crore. Use only the numbers in the context. If a number is missing, say it is missing. Do not invent sales, cash, or profit. Measure only the audited month against the goal. The ledger is before month-end close and its profit is too high, so never say it meets or misses the goal. Shop sales include GST and exclude GiftKarte. Pasted bank figures are movements in an uploaded file, not the bank balance. Be direct and short.",
    q + "\n\nCONTEXT\n" + JSON.stringify(context),
  );
  await dbInsert("app_ceo_notes", [{ at: new Date().toISOString(), question: q, answer: answer.slice(0, 4000) }]);
  // Keep the newest 20 notes, as the file did. Rows past the 20th are removed.
  const old = await dbSelect<{ id: number }>("app_ceo_notes", "select=id&order=id.desc&offset=20");
  if (old.length) await dbDelete("app_ceo_notes", `id=in.(${old.map((r) => r.id).join(",")})`);
}
