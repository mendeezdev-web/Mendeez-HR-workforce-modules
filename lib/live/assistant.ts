import { ASK_MAX_CHARS, SYSTEM } from "@/lib/constants";
import type { AskDept } from "@/lib/types";
import { geminiConfigured, geminiText } from "@/lib/api/gemini";
import { getBillSales } from "@/lib/api/bill-sales";
import { getGlMonth, glConfigured } from "@/lib/api/gl";
import { inputsFor } from "@/lib/records/finance-inputs";
import { readBridge } from "@/lib/live/gst-bridge";
import { getStockCommand } from "@/lib/live/planning-command";

const money = (n: number) => Math.round(n);

async function financeContext(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  let month = "";
  if (glConfigured()) {
    try {
      const gl = await getGlMonth();
      month = gl.from.slice(6, 10) + "-" + gl.from.slice(0, 2);
      out.ledger = {
        from: gl.from,
        to: gl.to,
        income: money(gl.income),
        expense: money(gl.expense),
        net_before_month_end_close_too_high: money(gl.net),
        assets: money(gl.assets),
        liabilities: money(gl.liabilities),
        equity: money(gl.equity),
        result_still_on_pl: money(gl.resultOnPl),
        trial_balance_gap: money(gl.imbalance),
        accounts_not_classified: gl.unclassified,
        pl_lines: gl.pl.slice(0, 60).map((line) => ({ label: line.label, amount: money(line.amount) })),
      };
    } catch {
      out.ledger = null;
    }
  } else {
    out.ledger = null;
  }
  if (month) {
    try {
      const typed = await inputsFor(month);
      const gst = (await readBridge().catch(() => null))?.doc.months[month];
      out.typed_inputs = { month, input_gst: gst?.input ?? null, output_gst: gst?.output ?? null, pl_adjustment: typed.adjustment, adjustment_note: typed.note || "" };
    } catch {
      out.typed_inputs = null;
    }
  }
  try {
    const sales = await getBillSales();
    out.bill_sales = {
      from: sales.from,
      to: sales.to,
      total: money(sales.total),
      giftkarte: money(sales.gift),
      largest_slices: [...sales.slices]
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 40)
        .map((s) => ({ name: s.name, amount: money(s.amount), giftkarte: s.gift })),
    };
  } catch {
    out.bill_sales = null;
  }
  return out;
}

async function planningContext(): Promise<Record<string, unknown>> {
  const data = await getStockCommand({});
  if (!("sellable" in data)) return { stock_command: null, reason: data.error || "not available" };
  return {
    stock_command: {
      generated: data.generated,
      sellable_pieces: data.sellable,
      cover_months: data.cover,
      sold_per_month: data.perMonth,
      excess_pieces: data.excess,
      short_pieces: data.short,
      on_order_pieces: data.onOrder,
      categories_to_buy: data.buy,
      categories_over_policy: data.over,
      categories_on_hold: data.hold,
      buy_names: data.buyAll,
      over_names: data.overAll,
      classes: data.classes,
      cover_policy_months: data.policy,
    },
  };
}

/** Answers one question about a department from its live numbers. Throws missing-key when the key is not set. */
export async function askDept(dept: AskDept, question: string): Promise<string> {
  const q = question.trim().slice(0, ASK_MAX_CHARS);
  if (!q) throw new Error("empty");
  if (!geminiConfigured()) throw new Error("missing-key");
  const context = dept === "finance" ? await financeContext() : await planningContext();
  return geminiText(SYSTEM[dept], q + "\n\nCONTEXT\n" + JSON.stringify(context));
}
