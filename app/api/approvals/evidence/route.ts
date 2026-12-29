import { getFile } from "@/lib/api/storage";
import { canOpen, person } from "@/lib/access";
import { maySee } from "@/lib/approval-rules";
import { getApproval } from "@/lib/records/approvals";
import { sessionEmail } from "@/lib/session";

export const dynamic = "force-dynamic";

// GET /api/approvals/evidence?id=<request id>&n=<0, 1, ...>   a picture given with a request, for the people who may see the request
export async function GET(request: Request) {
  const email = await sessionEmail();
  if (!email || !canOpen(email, "approvals")) return new Response("Sign in again.", { status: 401 });
  const q = new URL(request.url).searchParams;
  try {
    const row = await getApproval(q.get("id") || "");
    const path = row?.evidence[Number(q.get("n") || 0)];
    if (!row || !path || !path.startsWith("approvals/") || !maySee(row, { email, role: person(email)?.role || "" })) return new Response("Not found.", { status: 404 });
    const file = await getFile(path);
    if (!file) return new Response("Not found.", { status: 404 });
    return new Response(new Uint8Array(file.data), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
  } catch (e) {
    console.warn("[approvals] picture not read:", e instanceof Error ? e.message : e);
    return new Response("Could not be read.", { status: 502 });
  }
}
