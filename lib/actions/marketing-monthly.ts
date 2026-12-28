"use server";

import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { saveMonthlyReport, writeMonthlyReport } from "@/lib/live/marketing-monthly";

/** Writes the performance report for one finished month, then stores it. Module marketing only. */
export async function runMonthlyReport(formData: FormData) {
  await requireModule("marketing");
  const month = String(formData.get("month") || "");
  let flag = "ok";
  try {
    const report = await writeMonthlyReport(month);
    await saveMonthlyReport(report);
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    flag = ["missing-key", "bad-month", "not-finished", "no-orders", "incomplete", "changed"].includes(code) ? code : "failed";
  }
  redirect(`/marketing?view=monthly&m=${encodeURIComponent(month)}&${flag === "ok" ? "ok=1" : `e=${flag}`}`);
}
