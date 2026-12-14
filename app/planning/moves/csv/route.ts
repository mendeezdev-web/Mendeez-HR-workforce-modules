import { SESSION_COOKIE } from "@/lib/constants";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { canOpen } from "@/lib/access";
import { isSignInAllowed, refreshAccess } from "@/lib/access-store";
import { getMovementPlan, moveScope, moveSheet } from "@/lib/live/planning-moves";
import { readSession } from "@/lib/services/auth";
import { sheetResponse } from "@/lib/services/xlsx";

export const dynamic = "force-dynamic";

// The Movement Plan work order as a CSV or Excel file (?format=xlsx): the lines the Moves view shows for the same
// ?stage, ?shop and ?q, in the same ?sort and ?dir order. A filtered file is named PARTIAL and says so on every row. Signed-in people only, as the
// Planning screen; the cost column only for finance and the CEO module.
export async function GET(request: Request) {
  const jar = await cookies();
  const email = readSession(jar.get(SESSION_COOKIE)?.value);
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  await refreshAccess();
  if (!isSignInAllowed(email)) return NextResponse.json({ error: "This login cannot open Planning." }, { status: 403 });

  const url = new URL(request.url);
  const cost = canOpen(email, "finance") || canOpen(email, "ceo");
  const data = await getMovementPlan({ stage: url.searchParams.get("stage") || undefined, shop: url.searchParams.get("shop") || undefined, q: url.searchParams.get("q") || undefined, offer: url.searchParams.get("offer") || undefined, sort: (!cost && url.searchParams.get("sort") === "value" ? "" : url.searchParams.get("sort")) || undefined, dir: url.searchParams.get("dir") || undefined });
  if (data.error || !("rows" in data)) return NextResponse.json({ error: data.error || "The movement plan could not be read." }, { status: 502 });
  if (!data.rows.length) return NextResponse.json({ error: "Nothing to export." }, { status: 404 });
  const base = `mendeez_movement_plan_${moveScope(data).file}_${data.refreshed.slice(0, 10) || "today"}`;
  return sheetResponse(moveSheet(data, cost), base, url.searchParams.get("format"));
}
