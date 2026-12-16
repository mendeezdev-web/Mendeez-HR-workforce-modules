import { cronAuthorized } from "@/lib/cron/auth";
import { saveAdChannels } from "@/lib/live/ad-channels";

export const dynamic = "force-dynamic";

// Stores TikTok / Snapchat ad figures pulled through Supermetrics. Needs the Bearer CRON_SECRET header. Body:
// { "channels": { "tiktok": { "accountId", "currency": "PKR"|"USD", "asOf": "YYYY-MM-DD",
//   "month": { "spend", "purchases", "revenue" }, "week": { "spend", "purchases", "revenue" } }, "snapchat": { ... } } }
// month = month to date, week = last 7 days, both in the account's own currency. A channel left out is not changed.
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "The body is not JSON" }, { status: 400 });
  }
  try {
    const saved = await saveAdChannels(body, "supermetrics pull");
    return Response.json({ ok: true, saved });
  } catch (e) {
    const error = e instanceof Error ? e.message : "save failed";
    return Response.json({ ok: false, error }, { status: /app_config|Supabase/.test(error) ? 502 : 400 });
  }
}
