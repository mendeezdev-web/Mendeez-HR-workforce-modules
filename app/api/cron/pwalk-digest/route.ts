import { cronAuthorized } from "@/lib/cron/auth";
import { logged } from "@/lib/cron/job-log";
import { runPwalkDigest } from "@/lib/cron/run-pwalk-digest";

export const dynamic = "force-dynamic";

// Scheduled daily at 17:00 Pakistan time (12:00 UTC). Reads the photo walks in the database, not the old JSON files.
export const GET = logged("pwalk-digest", async (req) => {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  try {
    const { digest, pushed } = await runPwalkDigest();
    return Response.json({ ok: true, date: digest.date, line: digest.line, pushed });
  } catch (e) {
    const error = e instanceof Error ? e.message : "pwalk-digest failed";
    return Response.json({ ok: false, error }, { status: 502 });
  }
});
