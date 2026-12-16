import { NextResponse } from "next/server";
import { canOpen } from "@/lib/access";
import { getMovementPlan, moveScope, moveSheet } from "@/lib/live/planning-moves";
import { sessionEmail } from "@/lib/session";
import { sheetResponse } from "@/lib/services/xlsx";

export const dynamic = "force-dynamic";

// The Movement Plan work order as a CSV or Excel file (?format=xlsx): the lines the Moves view shows for the same
// ?stage, ?shop and ?q, in the same ?sort and ?dir order. A filtered file is named PARTIAL and says so on every row. Only for people who can open the
// Planning screen; the cost column only for finance and the CEO module.
export async function GET(request: Request) {
  const email = await sessionEmail();
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!canOpen(email, "planning")) return NextResponse.json({ error: "This login cannot open Planning." }, { status: 403 });

  const url = new URL(request.url);
  const cost = canOpen(email, "finance") || canOpen(email, "ceo");
  const data = await getMovementPlan({ stage: url.searchParams.get("stage") || undefined, shop: url.searchParams.get("shop") || undefined, q: url.searchParams.get("q") || undefined, offer: url.searchParams.get("offer") || undefined, sort: (!cost && url.searchParams.get("sort") === "value" ? "" : url.searchParams.get("sort")) || undefined, dir: url.searchParams.get("dir") || undefined });
  if (data.error || !("rows" in data)) return NextResponse.json({ error: data.error || "The movement plan could not be read." }, { status: 502 });
  if (!data.rows.length) return NextResponse.json({ error: "Nothing to export." }, { status: 404 });
  const base = `mendeez_movement_plan_${moveScope(data).file}_${data.refreshed.slice(0, 10) || "today"}`;
  return sheetResponse(moveSheet(data, cost), base, url.searchParams.get("format"));
}
