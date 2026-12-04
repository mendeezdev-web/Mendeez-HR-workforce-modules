import { cronAuthorized } from "@/lib/cron/auth";
import { runFeedHealth } from "@/lib/cron/feed-health";

export const dynamic = "force-dynamic";

// Feed health check. Pushes only when a live feed fails or is stale. ?test=1 sends a test ping instead.
// Not scheduled yet: schedules are added at cutover. Needs the Bearer CRON_SECRET header.
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const test = new URL(req.url).searchParams.get("test") === "1";
  try {
    const result = await runFeedHealth({ test });
    return Response.json(result);
  } catch (e) {
    const error = e instanceof Error ? e.message : "feed-health failed";
    return Response.json({ ok: false, error }, { status: 502 });
  }
}
