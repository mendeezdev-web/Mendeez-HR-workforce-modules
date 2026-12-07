import { cronAuthorized } from "@/lib/cron/auth";
import { runFeedHealth } from "@/lib/cron/feed-health";

export const dynamic = "force-dynamic";

// Feed health check. Pushes when a live feed fails or is stale. On Monday mornings (Pakistan time) it also sends a
// weekly heartbeat when all is well, so a silent Monday means the check itself has stopped. ?test=1 sends a test ping.
// Schedule it once a day in the morning (e.g. 07:00 PKT) at cutover, so the heartbeat goes out once a week.
// Not scheduled: the live check (lib/live/feed-health-live.ts, the strip on /ceo and /finance) replaces it. Kept for
// ?test=1 and manual runs. Needs the Bearer CRON_SECRET header.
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
