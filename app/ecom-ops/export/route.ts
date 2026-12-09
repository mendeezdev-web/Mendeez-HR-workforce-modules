import { BOARD_CSV_HEAD, COURIER_STATES } from "@/lib/constants";
import { requireModule } from "@/lib/access";
import { csvResponse } from "@/lib/services/csv";
import { boardCsvRow, cardRows, courierRows, getBoard } from "@/lib/live/ecom-board";

export const dynamic = "force-dynamic";

// CSV of the orders behind one E-com Ops card (?card=<key>[&clock=late|soon]) or one courier card
// (?courier=<name>[&state=<state>]). Same rows as the page, with the delivery name and phone.
export async function GET(request: Request) {
  await requireModule("ecom-ops");
  const url = new URL(request.url);
  const board = await getBoard();
  const day = board.built.slice(0, 10);
  const courier = url.searchParams.get("courier");
  if (courier) {
    const state = COURIER_STATES.find((s) => s.key === url.searchParams.get("state"))?.key;
    const rows = courierRows(board, courier, state);
    const head = ["courier", "dispatched", "gtech_challan", "order", "name", "phone", "cn", "state", "courier_status", "shopify", "days", "amount_rs", "gtech_return_challan", "gtech_return_date"];
    const body = rows.map((s) => [s.courier, s.date, s.dc, s.order, s.contact, s.phone, s.cn, s.state, s.status, s.shopify, s.days, s.amount ?? "", s.retDc, s.retDate]);
    return csvResponse([head, ...body], `courier-${courier}-${state || "all"}-${day}.csv`);
  }
  const card = String(url.searchParams.get("card") || "");
  const clock = url.searchParams.get("clock") || undefined;
  const got = cardRows(board, card, clock === "late" || clock === "soon" ? clock : undefined);
  if (!got) return new Response("Unknown card", { status: 404 });
  const head = card === "dispatch_lag" ? [...BOARD_CSV_HEAD, "dispatch_took_hours"] : BOARD_CSV_HEAD;
  const body = got.rows.map((r) => (card === "dispatch_lag" ? [...boardCsvRow(r), r.dispatchLagH ?? ""] : boardCsvRow(r)));
  return csvResponse([head, ...body], `ecom-${card}${clock ? `-${clock}` : ""}-${day}.csv`);
}
