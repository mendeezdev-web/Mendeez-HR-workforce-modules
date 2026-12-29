import { cronAuthorized } from "@/lib/cron/auth";
import { logged } from "@/lib/cron/job-log";
import { promoteMonthReply } from "@/lib/cron/run-promote-month";

export const dynamic = "force-dynamic";

// Supabase Cron calls this every day at 00:10 Pakistan time, 19:10 UTC (scripts/sql/cron-promote-month.sql). It writes
// only on the first run of a month; every later run finds the month active. Runbook: docs/promote-month-runbook.md.
export const GET = logged("promote-month", async (req) => {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const { status, body } = await promoteMonthReply();
  return Response.json(body, { status });
});
