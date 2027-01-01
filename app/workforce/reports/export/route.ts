import { canOpen } from "@/lib/access";
import { attendanceReport, payrollReport, performanceReport, REPORT_KINDS, type ReportKind } from "@/lib/live/workforce-reports";
import { csvResponse } from "@/lib/services/csv";
import { sessionEmail } from "@/lib/session";
import { managesWorkforce, seesWorkforcePay } from "@/lib/workforce/access";

export const dynamic = "force-dynamic";

// A Workforce report of one month as a CSV file. The same sign-in and module rule as the Reports page; the payroll
// file is only for the people who see pay. Reads only.
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const kind = REPORT_KINDS.find((k) => k === q.get("kind")) as ReportKind | undefined;
  const month = q.get("month") || "";
  if (!kind || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return Response.json({ error: "Give a report and a month." }, { status: 400 });

  const email = await sessionEmail();
  if (!email) return Response.json({ error: "Sign in again." }, { status: 401 });
  if (!canOpen(email, "workforce") || !managesWorkforce(email)) return Response.json({ error: "This login cannot open HR & Workforce." }, { status: 403 });
  if (kind === "payroll" && !seesWorkforcePay(email)) return Response.json({ error: "Pay is shown to HR, finance and the owner only." }, { status: 403 });

  try {
    const report = kind === "attendance" ? await attendanceReport(month) : kind === "performance" ? await performanceReport(month) : await payrollReport(month, true);
    return csvResponse([report.columns, ...report.rows], `workforce-${kind}-${month}.csv`);
  } catch {
    return Response.json({ error: "The report could not be built just now. Try again in a minute." }, { status: 502 });
  }
}
