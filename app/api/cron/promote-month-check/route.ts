import { cronAuthorized } from "@/lib/cron/auth";
import { logged } from "@/lib/cron/job-log";
import { promoteMonthCheckReply } from "@/lib/cron/run-promote-month";

export const dynamic = "force-dynamic";

// Vercel Cron calls this every day at 00:20 Pakistan time, 19:20 UTC (vercel.json), with the Bearer CRON_SECRET header.
// Reads only: it sends an alert when this month's targets did not go live. Runbook: docs/promote-month-runbook.md.
export const GET = logged("promote-month-check", async (req) => {
  if (!cronAuthorized(req)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const { status, body } = await promoteMonthCheckReply();
  return Response.json(body, { status });
});
