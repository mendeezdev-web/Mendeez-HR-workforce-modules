import { cronAuthorized } from "@/lib/cron/auth";
import { sendFifteenthPush } from "@/lib/cron/projection";

export const dynamic = "force-dynamic";

// The 15th push: next month's Low / Recommended / High to the CEO's phone, from the stored projection.
// Call it on the 15th (the schedule is added at cutover). Needs the Bearer CRON_SECRET header.
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  try {
    const result = await sendFifteenthPush();
    return Response.json({ ok: true, ...result });
  } catch (e) {
    const error = e instanceof Error ? e.message : "projection push failed";
    return Response.json({ ok: false, error }, { status: 502 });
  }
}
