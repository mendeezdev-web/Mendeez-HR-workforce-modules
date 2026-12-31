import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/lib/constants";
import { sessionEmail } from "@/lib/session";
import { readSessionId } from "@/lib/services/auth";
import { alertsOf, hasBell } from "@/lib/services/alerts";

export const dynamic = "force-dynamic";

// GET /api/alerts: the signed-in person's own alerts, for the bell (components/alert-bell.tsx). Changes nothing.
export async function GET() {
  const email = await sessionEmail();
  if (!email || !hasBell(email)) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  try {
    const sid = readSessionId((await cookies()).get(SESSION_COOKIE)?.value) || "";
    return NextResponse.json(await alertsOf(email, sid), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The alerts could not be read." }, { status: 503 });
  }
}
