import { cronAuthorized } from "@/lib/cron/auth";
import { runProjection } from "@/lib/cron/projection";

export const dynamic = "force-dynamic";

// The nightly projection. Saves the result to app_config (projection), and freezes next month on or after the 15th.
// ?dryRun=1 computes and returns the summary without saving. Not scheduled yet: schedules are added at cutover.
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
  try {
    const result = await runProjection({ dryRun });
    return Response.json({ ok: true, ...result });
  } catch (e) {
    const error = e instanceof Error ? e.message : "projection failed";
    return Response.json({ ok: false, error }, { status: 502 });
  }
}
