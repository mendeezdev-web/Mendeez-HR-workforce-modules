import { BOARD_CSV_HEAD, COURIER_HISTORY_FROM, COURIER_STATES, OLDER_COURIER_STATES } from "@/lib/constants";
import { requireModule } from "@/lib/access";
import { sheetResponse } from "@/lib/services/xlsx";
import { COURIER_UPLOAD_HEAD } from "@/lib/finance/courier-recon";
import { pktToday } from "@/lib/services/dates";
import { boardCsvRow, cardRows, courierRows, getBoard, getOlderCourierParcels, olderRows } from "@/lib/live/ecom-board";
import { isDelayed } from "@/lib/courier-delay";
import { boardFor, fileLevel, dropContactColumns, seesCustomers, seesParcelCustomers } from "@/lib/desk-level";

export const dynamic = "force-dynamic";

// The orders behind one E-com Ops card (?card=<key>[&clock=late|soon]) or one courier card
// (?courier=<name>[&state=<state>]), as CSV, or as Excel with &format=xlsx. Same rows as the page, with the delivery
// name and phone for the people who may see them (lib/desk-level.ts). A courier with no dispatch in the board's 60 days (blueEX) is listed from GTech and the courier's
// uploaded file for &from=..&to=.., the same as its page.
export async function GET(request: Request) {
  const level = fileLevel(await requireModule("ecom-ops"));
  const url = new URL(request.url);
  const format = url.searchParams.get("format");
  const board = boardFor(await getBoard(), level);
  const day = board.built.slice(0, 10);
  const courier = url.searchParams.get("courier");
  if (courier && !board.couriers.some((c) => c.courier === courier)) {
    const today = pktToday();
    const ok = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && v <= today && v >= "2020-01-01" ? v : "");
    let from = ok(url.searchParams.get("from")) || COURIER_HISTORY_FROM;
    let to = ok(url.searchParams.get("to")) || today;
    if (from > to) [from, to] = [to, from];
    const st = OLDER_COURIER_STATES.find((s) => s.key === url.searchParams.get("state"));
    let all;
    try {
      all = await getOlderCourierParcels(courier, from, to);
    } catch {
      return new Response("GTech or the courier files did not answer. Try again in a minute.", { status: 503 });
    }
    const rows = olderRows(all, st?.key);
    const word = { delivered: "Delivered", returned: "Returned", other: "Other or no status", unlisted: "Not in any file" };
    // The standard upload format: the last column, Actual Status, is the one to fill in and upload back. It starts as
    // what the courier's files already say (delivered or returned), and blank where no file has the parcel.
    const body = rows.map((r) => [courier, r.date, r.dc, r.order, r.cn, word[r.file], r.amount ?? "", r.retDc, r.retDate, r.file === "delivered" || r.file === "returned" ? word[r.file] : ""]);
    return sheetResponse([COURIER_UPLOAD_HEAD, ...body], `courier-${courier}-${st?.key || "all"}-${from}-to-${to}`, format);
  }
  if (courier) {
    const wanted = url.searchParams.get("state");
    const state = wanted === "delayed" ? "delayed" : COURIER_STATES.find((s) => s.key === wanted)?.key;
    const rows = courierRows(board, courier, state);
    const head = ["courier", "dispatched", "gtech_challan", "order", "name", "phone", "city", "cn", "state", "courier_status", "shopify", "age_days", "delayed", "amount_rs", "gtech_return_challan", "gtech_return_date"];
    const body = rows.map((s) => [s.courier, s.date, s.dc, s.order, s.contact, s.phone, s.city ?? "", s.cn, s.state, s.status, s.shopify, s.days, isDelayed(s) ? "yes" : "", s.amount ?? "", s.retDc, s.retDate]);
    const [cols, cells] = seesParcelCustomers(level) ? [head, body] : dropContactColumns(head, body);
    return sheetResponse([cols, ...cells], `courier-${courier}-${state || "all"}-${day}`, format);
  }
  const card = String(url.searchParams.get("card") || "");
  const clock = url.searchParams.get("clock") || undefined;
  const got = cardRows(board, card, clock === "late" || clock === "soon" ? clock : undefined);
  if (!got) return new Response("Unknown card", { status: 404 });
  const head = card === "dispatch_lag" ? [...BOARD_CSV_HEAD, "dispatch_took_hours"] : BOARD_CSV_HEAD;
  const body = got.rows.map((r) => (card === "dispatch_lag" ? [...boardCsvRow(r), r.dispatchLagH ?? ""] : boardCsvRow(r)));
  const [cols, cells] = seesCustomers(level) ? [head, body] : dropContactColumns(head, body);
  return sheetResponse([cols, ...cells], `ecom-${card}${clock ? `-${clock}` : ""}-${day}`, format);
}
