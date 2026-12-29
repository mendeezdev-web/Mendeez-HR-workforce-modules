import { cronAuthorized } from "@/lib/cron/auth";
import { logged } from "@/lib/cron/job-log";
import { runTieOut } from "@/lib/cron/tie-out";

export const dynamic = "force-dynamic";
// it reads nine GTech feeds again, so that all of them come from one run
export const maxDuration = 300;

// The daily tie-out. Schedule: scripts/sql/cron-jobs.sql, 06:45 Pakistan time (01:45 UTC), after the old dashboard's 06:00 refresh.
// A second run at 08:30 (03:30 UTC) catches a morning when that refresh was late. Not later: the office then books orders on past days.
// ?dryRun=1 compares and answers without storing or queueing anything. Needs the Bearer CRON_SECRET header.
export const GET = logged("tie-out", async (req) => {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
  try {
    const run = await runTieOut({ dryRun });
    // Without the read key there is nothing to compare, which is not a failure. A finding or a message that was lost is.
    const lost = run.old.state === "no_table" || run.old.state === "failed" || run.messages.some((m) => m === "failed" || m === "not_set_up");
    return Response.json({ ok: !lost, ...run }, { status: lost ? 502 : 200 });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : "tie-out failed" }, { status: 502 });
  }
});
