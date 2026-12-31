import type { CronReply, NotifyOptions, PromoteResult, Targets } from "@/lib/types";
import { CEO_TARGETS_PAGE } from "@/lib/constants";
import { notify } from "@/lib/cron/notify";
import { monthProblems, monthUsable, pakistanNow, planPromotion } from "@/lib/cron/promote-month";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";

const JOB = "cron:promote-month";
const ALERT: NotifyOptions = { priority: "high", tags: "warning" };

/** A push that never throws: a phone that cannot be reached must not make a finished promotion look failed. */
async function push(title: string, body: string, opts: NotifyOptions): Promise<boolean> {
  const sent = await notify(title, body, { ...opts, url: CEO_TARGETS_PAGE }).catch(() => false);
  if (!sent) console.error(`[promote-month] push not sent: ${title}`);
  return sent;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : "unknown error");

/**
 * Reads the `targets` document, activates this Pakistan month if it is approved, and writes it back only if nobody
 * changed it since the read (the lock is updated_at). When somebody did, it reads again and decides again, so a target
 * saved in the same second is kept, and a second run at the same moment finds the month active and writes nothing.
 */
export async function runPromoteMonth(now: Date = new Date()): Promise<PromoteResult> {
  const { month, stamp } = pakistanNow(now);
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await readAppConfigRow<Targets>("targets");
    if (!row) throw new Error("the targets document is not in app_config");

    const plan = planPromotion(row.value, month, stamp);
    if (plan.action === "none") {
      if (row.value.months?.[month]?.status !== "active") {
        await push(`${month} targets are NOT live`, monthProblems(row.value, month).join("\n"), ALERT);
      }
      return plan;
    }
    if (!(await writeAppConfigIf<Targets>("targets", plan.next, JOB, row.updated_at))) continue;
    await recordConfigChange({ key: "targets", by: JOB, screen: "cron", before: row.value, after: plan.next });

    const problems = monthProblems(plan.next, month);
    const numbers = `Retail Rs ${(plan.retail / 1e6).toFixed(2)}M, e-com Rs ${(plan.ecom / 1e6).toFixed(2)}M${plan.closed.length ? `, closed ${plan.closed.join(", ")}` : ""}`;
    // "new dashboard": the old dashboard's own job sends a push with nearly the same title.
    const pushed = await push(
      `${month} targets are live (new dashboard)${problems.length ? ": check them" : ""}`,
      [numbers, ...problems].join("\n"),
      problems.length ? ALERT : { tags: "dart" },
    );
    return { action: "activated", month, retail_total: plan.retail, ecom: plan.ecom, closed: plan.closed, problems, pushed };
  }
  throw new Error("targets kept changing while activating; nothing was written");
}

/** The scheduled job: runs the promotion and sends an alert when it fails. */
export async function promoteMonthReply(now: Date = new Date()): Promise<CronReply> {
  try {
    return { status: 200, body: { ok: true, ...(await runPromoteMonth(now)) } };
  } catch (e) {
    const error = errorText(e);
    const alerted = await push(`${pakistanNow(now).month} targets: the promotion FAILED`, error, ALERT);
    return { status: 502, body: { ok: false, error, alerted } };
  }
}

/**
 * The check ten minutes later. Reads only. It is called by Vercel Cron, not by the Supabase scheduler that calls the job,
 * so it still speaks when that scheduler is the thing that stopped. It alerts on any night this month is not live, and on
 * the 1st also when the month is not approved or a target is missing. 502 when an alert was due and could not be sent.
 */
export async function promoteMonthCheckReply(now: Date = new Date()): Promise<CronReply> {
  const { month, stamp } = pakistanNow(now);
  let title = "";
  let problems: string[];
  try {
    const row = await readAppConfigRow<Targets>("targets");
    if (!row) throw new Error("the targets document is not in app_config");
    const current = row.value.months?.[month];
    const live = current?.status === "active";
    problems = !live || stamp.slice(8, 10) === "01" ? monthProblems(row.value, month) : [];
    if (!live && monthUsable(current)) problems.unshift("The promotion did not run or did not finish. Run it by hand (docs/promote-month-runbook.md).");
    title = live ? `${month} targets are live but need attention` : `${month} targets are NOT live`;
  } catch (e) {
    title = `${month} targets could not be checked`;
    problems = [errorText(e)];
  }
  if (!problems.length) return { status: 200, body: { ok: true, month, problems } };
  const alerted = await push(title, problems.join("\n"), ALERT);
  return { status: alerted ? 200 : 502, body: { ok: false, month, problems, alerted } };
}
