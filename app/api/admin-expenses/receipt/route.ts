import { readCashSlip } from "@/lib/records/cash-slips";
import { expensesOf, seesExpense, usesExpenses } from "@/lib/services/admin-expenses";
import { sessionEmail } from "@/lib/session";

export const dynamic = "force-dynamic";

// GET /api/admin-expenses/receipt?month=2026-12&id=<entry id>   the receipt photo of one admin expense, for the people who may
// see that entry: its author, and once it is sent Ata and finance. The photo is found through the entry, never by its own id.
export async function GET(request: Request) {
  const email = await sessionEmail();
  if (!email || !usesExpenses(email)) return new Response("Sign in again.", { status: 401 });
  const q = new URL(request.url).searchParams;
  try {
    const entry = (await expensesOf(q.get("month") || "")).find((e) => e.id === q.get("id"));
    if (!entry?.receipt || !seesExpense(entry, email)) return new Response("Not found.", { status: 404 });
    const photo = await readCashSlip(entry.receipt);
    if (!photo) return new Response("Not found.", { status: 404 });
    return new Response(new Uint8Array(photo.data), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (e) {
    console.warn("[admin-expenses] receipt not read:", e instanceof Error ? e.message : e);
    return new Response("Could not be read.", { status: 502 });
  }
}
