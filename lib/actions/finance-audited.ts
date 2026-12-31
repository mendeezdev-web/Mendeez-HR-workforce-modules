"use server";

import { AUDITED_KEY } from "@/lib/constants";
import { redirect } from "next/navigation";
import { requireFinanceWrite, requireModule } from "@/lib/access";
import { auditedMonths, planAudited } from "@/lib/finance-audited";
import { closedMonthsSheet, oldClosedMonths, type ClosedMonth } from "@/lib/finance/old-closed-months";
import { readAppConfigRow } from "@/lib/live/app-config";
import { saveAudited } from "@/lib/live/finance-audited";
import { oldJson } from "@/lib/live/old-dashboard";
import { userMessage } from "@/lib/services/errors";

const TOO_BIG = 2_000_000;

/** Checks a chosen file against the stored accounts. Writes nothing. Returns what saving it would do, for the page to show. */
export async function checkAuditedUpload(text: string, kind: string) {
  await requireModule("finance");
  if (text.length > TOO_BIG) return { ok: false as const, error: "The file is larger than 2 MB. Check that it is the management accounts file." };
  let row: Awaited<ReturnType<typeof readAppConfigRow>>;
  try {
    row = await readAppConfigRow<unknown>(AUDITED_KEY);
  } catch {
    // without the stored copy nobody can say which months the file would drop
    return { ok: false as const, error: "The stored accounts could not be read, so the file cannot be compared with them. Try again in a minute." };
  }
  const res = planAudited(row?.value ?? null, text, kind);
  if (!res.ok) return { ok: false as const, error: res.error };
  return { ok: true as const, plan: res.plan, seen: row?.updated_at ?? "" };
}

/**
 * Reads the closed months the stored accounts do not have yet from the old dashboard, as a sheet for the same check. Writes
 * nothing: they are saved like any file, once somebody says Shoaib has signed them.
 */
export async function readOldClosedMonths(): Promise<{ ok: true; text: string; months: ClosedMonth[] } | { ok: false; error: string }> {
  await requireFinanceWrite();
  try {
    const [row, old] = await Promise.all([readAppConfigRow<unknown>(AUDITED_KEY), oldJson<unknown>("data/pnl_book.json")]);
    if (!old) return { ok: false, error: "The old dashboard has no file with Shoaib's closed months." };
    const have = new Set(auditedMonths(row?.value ?? null).filter((m) => m.net != null).map((m) => m.month));
    const months = oldClosedMonths(old).filter((m) => !have.has(m.month));
    if (!months.length) return { ok: false, error: "The old dashboard has no closed month that is missing here." };
    return { ok: true, text: closedMonthsSheet(months), months };
  } catch (e) {
    return { ok: false, error: userMessage(e, "The old dashboard could not be read. Try again in a minute.") };
  }
}

/**
 * Saves the checked accounts with a line in the upload history. Finance only. Refused unless the person says Shoaib has signed
 * them, and refused when stored months would go unless that was ticked too.
 */
export async function saveAuditedUpload(formData: FormData): Promise<void> {
  const email = await requireFinanceWrite();
  const go = (flag: string): never => redirect(`/finance/pl/import?${flag}`);
  const text = String(formData.get("data") || "");
  const seen = String(formData.get("seen") || "") || null;
  if (formData.get("signed") !== "on") return go("e=signed");
  if (text.length > TOO_BIG) return go("e=check");
  let row: Awaited<ReturnType<typeof readAppConfigRow>>;
  try {
    row = await readAppConfigRow<unknown>(AUDITED_KEY);
  } catch {
    return go("e=save");
  }
  if ((row?.updated_at ?? null) !== seen) return go("e=changed");
  const res = planAudited(row?.value ?? null, text, String(formData.get("kind") || ""));
  if (!res.ok) return go("e=check");
  if (res.plan.dropped.length && formData.get("drop") !== "on") return go("e=drop");
  let flag = "saved=1";
  try {
    if (!(await saveAudited(res.doc, seen, { ...res.plan, file: String(formData.get("file") || ""), by: email }))) flag = "e=changed";
  } catch (e) {
    flag = e instanceof Error && e.message === "not-ready" ? "e=not-ready" : "e=save";
  }
  return go(flag);
}
