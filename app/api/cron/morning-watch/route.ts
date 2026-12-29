import { cronAuthorized } from "@/lib/cron/auth";
import { logged } from "@/lib/cron/job-log";
import { runMorningWatch } from "@/lib/cron/morning-watch";

export const dynamic = "force-dynamic";

// The 08:00 Pakistan-time CEO brief. Scheduled at the switch-off (scripts/sql/cron-jobs-after-switch-off.sql).
// ?dryRun=1 returns the brief and facts without pushing or saving. Needs the Bearer CRON_SECRET header.
export const GET = logged("morning-watch", async (req) => {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
  try {
    const result = await runMorningWatch({ dryRun });
    return Response.json({ ok: true, ...result });
  } catch (e) {
    const error = e instanceof Error ? e.message : "morning-watch failed";
    return Response.json({ ok: false, error }, { status: 502 });
  }
});
