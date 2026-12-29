import { BEFORE_CLOSE } from "@/lib/constants";
import { getBillSales } from "@/lib/api/bill-sales";
import { getGlMonth, glConfigured } from "@/lib/api/gl";
import { requireModule } from "@/lib/access";
import { csvResponse } from "@/lib/services/csv";
import { inputsFor } from "@/lib/records/finance-inputs";

export const dynamic = "force-dynamic";

// The ledger is finance data: only the finance module may download it (sign-in alone is not enough).
export async function GET() {
  await requireModule("finance");
  if (!glConfigured()) return new Response("Ledger key is not set", { status: 503 });
  const data = await getGlMonth();
  const month = data.from.slice(6, 10) + "-" + data.from.slice(0, 2);
  const typed = await inputsFor(month);
  let salesTotal = "";
  try {
    salesTotal = String(Math.round((await getBillSales()).total));
  } catch {
    salesTotal = "";
  }
  const rows = [
    ["section", "label", "amount"],
    ...data.pl.map((l) => ["P&L", l.label, Math.round(l.amount)]),
    ["P&L", "Net before month-end close", Math.round(data.net)],
    ["P&L", `Before month-end close. ${BEFORE_CLOSE}`, ""],
    ["P&L", "Typed adjustment", typed.adjustment == null ? "" : Math.round(typed.adjustment)],
    ["P&L", "Adjustment note", typed.note],
    ["Balance sheet", "Assets", Math.round(data.assets)],
    ["Balance sheet", "Liabilities", Math.round(data.liabilities)],
    ["Balance sheet", "Equity", Math.round(data.equity)],
    ["Balance sheet", "Trial-balance gap", Math.round(data.imbalance)],
    ["Sales", "Bill sales", salesTotal],
  ];
  return csvResponse(rows, `mendeez-ledger-${month}.csv`);
}
