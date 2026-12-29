import { cronAuthorized } from "@/lib/cron/auth";
import { logged } from "@/lib/cron/job-log";
import { sendFifteenthPush } from "@/lib/cron/projection";

export const dynamic = "force-dynamic";

// The 15th push: next month's Low / Recommended / High to the CEO's phone, from the stored projection.
// Call it on the 15th (scripts/sql/cron-jobs-after-switch-off.sql). Needs the Bearer CRON_SECRET header.
export const GET = logged("projection-15th", async (req) => {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  try {
    const result = await sendFifteenthPush();
    return Response.json({ ok: true, ...result });
  } catch (e) {
    const error = e instanceof Error ? e.message : "projection push failed";
    return Response.json({ ok: false, error }, { status: 502 });
  }
});
