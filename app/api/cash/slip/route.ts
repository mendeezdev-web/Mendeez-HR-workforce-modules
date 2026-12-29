import { NextResponse } from "next/server";
import { canOpen, canOpenCash } from "@/lib/access";
import { canSeeShop } from "@/lib/access-shops";
import { readCashSlip } from "@/lib/records/cash-slips";
import { sessionEmail } from "@/lib/session";

export const dynamic = "force-dynamic";

// GET /api/cash/slip?id=<slip id>   a shop evidence picture: the slip of a cash entry, or the photo given with the reason
// for a stock-count difference. For people who may see that shop.
export async function GET(request: Request) {
  const email = await sessionEmail();
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!canOpenCash(email) && !canOpen(email, "ceo")) return NextResponse.json({ error: "Sign in again." }, { status: 401 });

  const id = new URL(request.url).searchParams.get("id") || "";
  if (!/^CS-\d{11}-\d{10,16}$/.test(id)) return NextResponse.json({ error: "Unknown slip." }, { status: 400 });
  try {
    const slip = await readCashSlip(id);
    if (!slip) return NextResponse.json({ error: "Unknown slip." }, { status: 404 });
    if (!(await canSeeShop(email, slip.shop_code))) return NextResponse.json({ error: "Not allowed for this shop." }, { status: 403 });
    return new Response(new Uint8Array(slip.data), {
      headers: { "Content-Type": slip.content_type, "Cache-Control": "private, max-age=3600" },
    });
  } catch {
    return NextResponse.json({ error: "The slip could not be read. Try again." }, { status: 502 });
  }
}
