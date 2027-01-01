import { cronAuthorized } from "@/lib/cron/auth";
import { logged } from "@/lib/cron/job-log";
import { runWorkforceReminders } from "@/lib/cron/workforce-reminders";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Workforce reminders: a shift about to start, a task due today or gone overdue, a meeting about to start; and once a
// day the old location rows are deleted. Called every 15 minutes by Supabase Cron (scripts/sql/cron-workforce.sql).
// Needs the Bearer CRON_SECRET header. Each reminder is sent once (app_wf_sent).
export const GET = logged("workforce-reminders", async (req) => {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  try {
    return Response.json(await runWorkforceReminders());
  } catch (e) {
    const error = e instanceof Error ? e.message : "workforce-reminders failed";
    return Response.json({ ok: false, error }, { status: 502 });
  }
});
