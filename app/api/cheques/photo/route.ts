import { NextResponse } from "next/server";
import { canOpen } from "@/lib/access";
import { isChequeId, readChequePhoto } from "@/lib/services/cheques";
import { sessionEmail } from "@/lib/session";

export const dynamic = "force-dynamic";

// GET /api/cheques/photo?id=<photo id>   the picture of a cheque. Only for logins with the Cheques screen, not Production: it shows the bank account number.
export async function GET(request: Request) {
  const email = await sessionEmail();
  if (!email) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!canOpen(email, "cheques")) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!isChequeId(id)) return NextResponse.json({ error: "Unknown photo." }, { status: 400 });
  try {
    const photo = await readChequePhoto(id);
    if (!photo) return NextResponse.json({ error: "Unknown photo." }, { status: 404 });
    return new Response(new Uint8Array(photo), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return NextResponse.json({ error: "The photo could not be read. Try again." }, { status: 502 });
  }
}
