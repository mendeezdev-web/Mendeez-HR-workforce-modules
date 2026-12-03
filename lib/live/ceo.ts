import { anthropicConfigured, anthropicText } from "@/lib/api/anthropic";
import { dbDelete, dbInsert, dbSelect } from "@/lib/api/db";
import { listAccounts } from "@/lib/records/bank";
import { inputsFor } from "@/lib/records/finance-inputs";
import { getGlMonth, glConfigured } from "@/lib/api/gl";
import { dbConfigured } from "@/lib/api/gtech";
import { getRetailMonth } from "@/lib/live/retail-month";

const GOAL = 10_000_000;

export type CeoNote = { at: string; question: string; answer: string };

type NoteRow = { id: number; at: string; question: string; answer: string };

function fromRow(r: NoteRow): CeoNote {
  return { at: new Date(r.at).toISOString(), question: r.question, answer: r.answer };
}

export function ceoConfigured() {
  return anthropicConfigured();
}

/** The newest notes first. Throws when the table cannot be read. */
export async function ceoNotes(): Promise<CeoNote[]> {
  const rows = await dbSelect<NoteRow>("app_ceo_notes", "select=*&order=id.desc&limit=8");
  return rows.map(fromRow);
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
  const net = gl ? gl.net + (typed?.adjustment || 0) : null;
  return {
    goal: GOAL,
    gl,
    typed,
    net,
    gap: net == null ? null : GOAL - net,
    shopNet,
    banks,
  };
}

export async function askCeo(question: string) {
  const q = question.trim().slice(0, 500);
  if (!q) throw new Error("empty");
  if (!anthropicConfigured()) throw new Error("missing-key");
  const snap = await ceoSnapshot();
  const context = {
    goal_monthly_net_pkr: snap.goal,
    ledger: snap.gl
      ? {
          from: snap.gl.from,
          to: snap.gl.to,
          income: Math.round(snap.gl.income),
          expense: Math.round(snap.gl.expense),
          net_pre_close: Math.round(snap.gl.net),
          typed_adjustment: snap.typed?.adjustment,
          adjustment_note: snap.typed?.note || "",
          net_after_adjustment: snap.net == null ? null : Math.round(snap.net),
          assets: Math.round(snap.gl.assets),
          liabilities: Math.round(snap.gl.liabilities),
          equity: Math.round(snap.gl.equity),
          trial_balance_gap: Math.round(snap.gl.imbalance),
        }
      : null,
    shop_sales_gst_included_giftkarte_excluded: snap.shopNet == null ? null : Math.round(snap.shopNet),
    pasted_bank_movement_not_a_balance: snap.banks,
  };
  const answer = await anthropicText(
    "You are the private strategist for Mendeez, a Karachi menswear retailer. Money is PKR. The monthly net goal is 1 crore. Use only the numbers in the context. If a number is missing, say it is missing. Do not invent sales, cash, or profit. The ledger is pre-close. Shop sales include GST and exclude GiftKarte. Pasted bank figures are movements in an uploaded file, not the bank balance. Be direct and short.",
    q + "\n\nCONTEXT\n" + JSON.stringify(context),
  );
  await dbInsert("app_ceo_notes", [{ at: new Date().toISOString(), question: q, answer: answer.slice(0, 4000) }]);
  // Keep the newest 20 notes, as the file did. Rows past the 20th are removed.
  const old = await dbSelect<{ id: number }>("app_ceo_notes", "select=id&order=id.desc&offset=20");
  if (old.length) await dbDelete("app_ceo_notes", `id=in.(${old.map((r) => r.id).join(",")})`);
}
