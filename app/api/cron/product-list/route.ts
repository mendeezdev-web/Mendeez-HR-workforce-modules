import { cronAuthorized } from "@/lib/cron/auth";
import { logged } from "@/lib/cron/job-log";
import { runProductList } from "@/lib/cron/product-list";

export const dynamic = "force-dynamic";

// Ata's daily list of products: what went on the website in the last 24 hours, and what waits for Sufyan. To read, not to
// approve. Scheduled at the switch-off, 18:00 (scripts/sql/cron-jobs-after-switch-off.sql). ?dryRun=1 returns the text without pushing.
// Needs the Bearer CRON_SECRET header.
export const GET = logged("product-list", async (req) => {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
  try {
    return Response.json({ ok: true, ...(await runProductList({ dryRun })) });
  } catch (e) {
    const error = e instanceof Error ? e.message : "product-list failed";
    return Response.json({ ok: false, error }, { status: 502 });
  }
});
