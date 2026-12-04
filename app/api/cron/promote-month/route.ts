import { cronAuthorized } from "@/lib/cron/auth";
import { runPromoteMonth } from "@/lib/cron/run-promote-month";

export const dynamic = "force-dynamic";

// Scheduled daily at 00:10 Pakistan time (19:10 UTC). Idempotent, so a missed day heals on the next run.
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  try {
    const result = await runPromoteMonth();
    return Response.json({ ok: true, ...result });
  } catch (e) {
    const error = e instanceof Error ? e.message : "promote-month failed";
    return Response.json({ ok: false, error }, { status: 502 });
  }
}
