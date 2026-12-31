import { cronAuthorized } from "@/lib/cron/auth";
import { logged } from "@/lib/cron/job-log";
import { runCategoryOrder } from "@/lib/live/category-order";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Puts the products of each website category in order. Schedule: scripts/sql/cron-category-order.sql, 07:40 Pakistan time.
// It does nothing until Ata switches it on (Website > Category order). ?dryRun=1 says what it would do and changes nothing.
// Needs the Bearer CRON_SECRET header.
export const GET = logged("category-order", async (req) => {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
  try {
    const run = await runCategoryOrder({ dryRun });
    const error = run.failed.map((f) => `${f.title}: ${f.error}`).join(" ");
    return Response.json({ ok: !error, ...(error ? { error } : {}), ...run }, { status: error ? 502 : 200 });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : "category-order failed" }, { status: 502 });
  }
});
