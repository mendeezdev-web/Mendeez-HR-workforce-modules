import { NextResponse } from "next/server";
import { canOpen } from "@/lib/access";
import { getPriceRows } from "@/lib/live/planning-prices";
import { csvResponse } from "@/lib/services/csv";
import { sessionEmail } from "@/lib/session";

export const dynamic = "force-dynamic";

// The designs whose offer the rules would change, for entering at the till. Same sign-in and module rule as Planning.
export async function GET() {
  const email = await sessionEmail();
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!canOpen(email, "planning")) return NextResponse.json({ error: "This login cannot open Planning." }, { status: 403 });
  const list = await getPriceRows();
  if (!list) return NextResponse.json({ error: "The price list could not be read." }, { status: 503 });
  const rows: unknown[][] = [["Design", "Name", "Category", "Now", "Rules say", "Pieces", "Cover months", "Age days", "Sold 30d", "Why"]];
  for (const r of list.filter((x) => x.reco !== x.now)) {
    rows.push([r.design, r.name, r.category, r.now, r.reco, r.all, r.months == null ? "" : r.months.toFixed(1), r.age, r.sold, r.why]);
  }
  return csvResponse(rows, "discount-plan-suggestions.csv");
}
