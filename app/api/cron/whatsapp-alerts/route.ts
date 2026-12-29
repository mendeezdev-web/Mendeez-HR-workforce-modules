import { cronAuthorized } from "@/lib/cron/auth";
import { queueAlerts } from "@/lib/whatsapp/sources";

export const dynamic = "force-dynamic";

// Writes the alerts over Rs 50,000 and the day's ad verdicts to the WhatsApp outbox. It sends nothing itself.
// Not scheduled yet; meant for every hour from 09:00 to 22:00 Pakistan time.
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const { money, ads, unread } = await queueAlerts();
  // "repeat" is the normal answer on most runs. These two mean the message is not in the outbox at all.
  const lost = [...money, ads].filter((r) => r === "failed" || r === "not_set_up").length;
  return Response.json({ ok: !lost, money, ads, unread }, { status: lost ? 502 : 200 });
}
