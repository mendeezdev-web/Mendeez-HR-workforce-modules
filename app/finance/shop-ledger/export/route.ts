import { requireModule } from "@/lib/access";
import { sheetResponse } from "@/lib/services/xlsx";
import { pktToday } from "@/lib/services/dates";
import { ledgerQuery, shopReason } from "@/lib/finance/shop-ledger";
import { getShopLedger, getShopLedgerFromDocuments } from "@/lib/live/shop-ledger";
import { userMessage } from "@/lib/services/errors";
import { SHOP_STATUS, TOLERANCE } from "@/lib/constants";

export const dynamic = "force-dynamic";

// The shop ledger's two tables as CSV, or Excel with &format=xlsx: ?view=ecom for e-commerce, else the shop-days.
// Finance data: only the finance module may download it.
export async function GET(req: Request) {
  await requireModule("finance");
  const u = new URL(req.url);
  const { from, to, shop } = ledgerQuery(Object.fromEntries(u.searchParams), pktToday());
  const format = u.searchParams.get("format");
  let data;
  try {
    // the page asks for the documents while it is still waiting for the ledger, so the file matches what is on screen
    data = await (u.searchParams.get("source") === "documents" ? getShopLedgerFromDocuments : getShopLedger)(from, to);
  } catch (e) {
    return new Response(`The file could not be built: ${userMessage(e, "GTech did not answer")}`, { status: 503 });
  }

  if (u.searchParams.get("view") === "ecom") {
    const day = new Map(data.ecomParties.map((p) => [p.day, { sales: 0, returns: 0 }]));
    for (const p of data.ecomParties) {
      const x = day.get(p.day)!;
      x.sales += p.charged;
      x.returns += p.chargedReturns;
    }
    return sheetResponse([
      ["date", "delivery_note_sales", "order_total", "finance_invoice", "sales_difference", "delivery_note_returns", "return_order_total", "finance_return", "return_difference", "result"],
      ...data.ecom.map((r) => {
        const ds = r.debit - r.sales;
        const dr = r.credit - r.returns;
        const ok = Math.abs(ds) <= TOLERANCE && Math.abs(dr) <= TOLERANCE;
        return [r.day, r.sales, Math.round(day.get(r.day)?.sales ?? 0), r.debit, ds, r.returns, Math.round(day.get(r.day)?.returns ?? 0), r.credit, dr, ok ? "Matched" : "Amount differs"];
      }),
    ], `shop-ledger-ecommerce-${from}-to-${to}`, format);
  }

  return sheetResponse([
    ["date", "shop", "gtech_code", "sales", "returns", "loyalty", "a_net", "invoice", "srb", "b_net", "a_minus_b", "status", "why", "finance_figures_from"],
    ...data.shops.filter((r) => !shop || r.key === shop).map((r) => [r.day, r.name, r.gtech, Math.round(r.sale.module), Math.round(r.ret.module), r.redeem ?? 0, Math.round(r.net.module), Math.round(r.sale.finance), Math.round(r.ret.finance), Math.round(r.net.finance), Math.round(r.net.difference), r.net.status === "none" ? "" : SHOP_STATUS[r.net.status].text, shopReason(r, TOLERANCE), r.source ?? "ledger"]),
  ], `shop-ledger-shops-${from}-to-${to}`, format);
}
