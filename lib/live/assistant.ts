import { anthropicConfigured, anthropicText } from "@/lib/api/anthropic";
import { getBillSales } from "@/lib/api/bill-sales";
import { getGlMonth, glConfigured } from "@/lib/api/gl";
import { inputsFor } from "@/lib/records/finance-inputs";
import { getStockCommand } from "@/lib/live/planning-command";

// Ask-AI for the screens that have a department. The answer is returned to the caller and not stored.
export const ASK_DEPTS = ["finance", "planning"] as const;
export type AskDept = (typeof ASK_DEPTS)[number];

export const ASK_MAX_CHARS = 1500;

const SYSTEM: Record<AskDept, string> = {
  finance:
    "You are the finance assistant for Mendeez, a Karachi menswear retailer. Money is PKR. Use only the numbers in the context. " +
    "If a source is null, say it did not answer and do not guess its figures. The ledger is pre-close. Bill sales include GiftKarte, which is also " +
    "given as its own figure. Ex-GST sales are not shown, so do not work out GST as 18% of a total. The trial-balance gap is the ledger's own. " +
    "Do not invent sales, cash or profit. Be direct and short.",
  planning:
    "You are the stock and buying assistant for Mendeez, a Karachi menswear retailer. Quantities are pieces. Use only the numbers in the context. " +
    "If the stock picture is null, say it is not available. Everything you say is a suggestion: nothing you write places an order or changes GTech. " +
    "Be direct and short.",
};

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
        net_before_adjustment: money(gl.net),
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
      out.typed_inputs = { month, input_gst: typed.inputGst, pl_adjustment: typed.adjustment, adjustment_note: typed.note || "" };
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
      buy_names: data.buyNames,
      over_names: data.overNames,
      classes: data.classes,
      cover_policy_months: data.policy,
    },
  };
}

/** Answers one question about a department from its live numbers. Throws missing-key when the key is not set. */
export async function askDept(dept: AskDept, question: string): Promise<string> {
  const q = question.trim().slice(0, ASK_MAX_CHARS);
  if (!q) throw new Error("empty");
  if (!anthropicConfigured()) throw new Error("missing-key");
  const context = dept === "finance" ? await financeContext() : await planningContext();
  return anthropicText(SYSTEM[dept], q + "\n\nCONTEXT\n" + JSON.stringify(context));
}
