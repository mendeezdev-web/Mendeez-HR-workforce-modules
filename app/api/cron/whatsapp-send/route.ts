import { cronAuthorized } from "@/lib/cron/auth";
import { logged } from "@/lib/cron/job-log";
import { outboxMissing, runOutbox } from "@/lib/whatsapp/outbox";

export const dynamic = "force-dynamic";

// Sends what is waiting in the WhatsApp outbox. Not scheduled yet; meant for every 5 minutes. Safe to call twice at once.
// It sends nothing while there is no provider, in preview, in quiet hours or with the kill switch on.
export const GET = logged("whatsapp-send", async (req) => {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  try {
    return Response.json({ ok: true, ...(await runOutbox()) });
  } catch (e) {
    const error = outboxMissing(e) ? "The outbox is not set up yet: run 0029_whatsapp_outbox.sql. Nothing was sent." : "The outbox run stopped on an error.";
    console.warn("[whatsapp] send run:", e instanceof Error ? e.message.slice(0, 200) : "failed");
    return Response.json({ ok: false, error }, { status: 502 });
  }
});
