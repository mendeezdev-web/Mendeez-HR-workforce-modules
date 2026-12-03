import { getBillSales } from "@/lib/api/bill-sales";
import { inputsFor } from "@/lib/records/finance-inputs";
import { getGlMonth, glConfigured } from "@/lib/api/gl";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

function cell(v: string | number) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET() {
  await requireUser();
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
  const lines = [
    ["section", "label", "amount"],
    ...data.pl.map((l) => ["P&L", l.label, Math.round(l.amount)]),
    ["P&L", "Net", Math.round(data.net)],
    ["P&L", "Typed adjustment", typed.adjustment == null ? "" : Math.round(typed.adjustment)],
    ["P&L", "Adjustment note", typed.note],
    ["Balance sheet", "Assets", Math.round(data.assets)],
    ["Balance sheet", "Liabilities", Math.round(data.liabilities)],
    ["Balance sheet", "Equity", Math.round(data.equity)],
    ["Balance sheet", "Trial-balance gap", Math.round(data.imbalance)],
    ["Sales", "Bill sales", salesTotal],
  ];
  const body = lines.map((row) => row.map(cell).join(",")).join("\n");
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="mendeez-ledger-${month}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
