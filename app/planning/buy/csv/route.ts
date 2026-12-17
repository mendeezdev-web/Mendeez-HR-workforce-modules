import { NextResponse } from "next/server";
import { PO_DRAFTS_KEY } from "@/lib/constants";
import { canOpen } from "@/lib/access";
import { readAppConfig } from "@/lib/live/app-config";
import { draftsDoc } from "@/lib/buy-order";
import { csvResponse } from "@/lib/services/csv";
import { sessionEmail } from "@/lib/session";
import type { PoDraftsDoc } from "@/lib/types";

export const dynamic = "force-dynamic";

// One PO draft as a CSV, for entering the order in GTech. The same sign-in and module rule as the Planning screen.
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!/^PD-\d{4,6}$/.test(id)) return NextResponse.json({ error: "Bad draft id." }, { status: 400 });
  const email = await sessionEmail();
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!canOpen(email, "planning")) return NextResponse.json({ error: "This login cannot open Planning." }, { status: 403 });
  const draft = draftsDoc(await readAppConfig<PoDraftsDoc>(PO_DRAFTS_KEY)).drafts.find((d) => d.id === id);
  if (!draft) return NextResponse.json({ error: "That draft was not found." }, { status: 404 });
  const rows: unknown[][] = [["Draft", "Supplier", "Category", "Pieces", "Sizes", "Cost each", "Cost", "Need", "Lead months", "Cover months", "MOQ"]];
  for (const l of draft.lines) {
    rows.push([draft.id, draft.supplier, l.cat, l.pcs, Object.entries(l.sizes).map(([s, n]) => `${s} ${n}`).join(" "), l.cost_each, Math.round(l.pcs * l.cost_each), l.need ?? "", l.lead ?? "", l.cover ?? "", l.moq_note ?? ""]);
  }
  return csvResponse(rows, `${draft.id}.csv`);
}
