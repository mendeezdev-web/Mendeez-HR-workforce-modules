import { SESSION_COOKIE } from "@/lib/constants";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { canOpen } from "@/lib/access";
import { isSignInAllowed, refreshAccess } from "@/lib/access-store";
import { canSeeShop } from "@/lib/access-shops";
import { readCashSlip } from "@/lib/records/cash-slips";
import { readSession } from "@/lib/services/auth";

export const dynamic = "force-dynamic";

// GET /api/cash/slip?id=<slip id>   the slip picture of a cash entry, for people who may see that shop's cash
export async function GET(request: Request) {
  const jar = await cookies();
  const email = readSession(jar.get(SESSION_COOKIE)?.value);
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  await refreshAccess();
  if (!isSignInAllowed(email) || !canOpen(email, "outlets")) return NextResponse.json({ error: "Sign in again." }, { status: 401 });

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
