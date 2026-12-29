import { cronAuthorized } from "@/lib/cron/auth";
import { runProductList } from "@/lib/cron/product-list";

export const dynamic = "force-dynamic";

// Ata's daily list of products: what went on the website in the last 24 hours, and what waits for Sufyan. To read, not to
// approve. Not scheduled yet; once a day in the evening is meant. ?dryRun=1 returns the text without pushing.
// Needs the Bearer CRON_SECRET header.
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
  try {
    return Response.json({ ok: true, ...(await runProductList({ dryRun })) });
  } catch (e) {
    const error = e instanceof Error ? e.message : "product-list failed";
    return Response.json({ ok: false, error }, { status: 502 });
  }
}
