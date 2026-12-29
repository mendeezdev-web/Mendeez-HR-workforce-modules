import { cronAuthorized } from "@/lib/cron/auth";
import { logged } from "@/lib/cron/job-log";
import { runFeedHealth } from "@/lib/cron/feed-health";

export const dynamic = "force-dynamic";

// Feed and job health. Pushes when a live feed fails or is old, or a scheduled job failed or did not run, once a day for
// each problem. On Monday morning it also says that it is alive. Called every 30 minutes by Supabase Cron
// (scripts/sql/cron-jobs.sql) and once a day by Vercel Cron (vercel.json), so one of them still speaks when the other stops.
// ?test=1 sends a test ping. Needs the Bearer CRON_SECRET header.
export const GET = logged("feed-health", async (req) => {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const test = new URL(req.url).searchParams.get("test") === "1";
  try {
    const result = await runFeedHealth({ test });
    return Response.json(result.ok ? result : { ...result, error: "A message was due and could not be sent." }, { status: result.ok ? 200 : 502 });
  } catch (e) {
    const error = e instanceof Error ? e.message : "feed-health failed";
    return Response.json({ ok: false, error }, { status: 502 });
  }
});
