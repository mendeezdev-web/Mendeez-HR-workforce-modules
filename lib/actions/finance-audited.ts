"use server";

import { AUDITED_KEY } from "@/lib/constants";
import { redirect } from "next/navigation";
import { requireModule, requireWrite } from "@/lib/access";
import { checkAuditedText } from "@/lib/finance-audited";
import { writeAppConfig } from "@/lib/live/app-config";

/** Checks the text of a chosen file. Writes nothing. Returns the summary for the page to show. */
export async function checkAuditedUpload(text: string) {
  await requireModule("finance");
  if (text.length > 2_000_000) return { ok: false as const, error: "The file is larger than 2 MB. Check that it is the management accounts file." };
  const res = checkAuditedText(text);
  if (!res.ok) return { ok: false as const, error: res.error };
  const { doc: _doc, ...summary } = res;
  return { ok: true as const, summary };
}

/** Replaces the stored audited P&L with the checked file. Module finance only. */
export async function saveAuditedUpload(formData: FormData) {
  const email = await requireWrite("finance");
  const text = String(formData.get("data") || "");
  const res = checkAuditedText(text);
  if (!res.ok || !("doc" in res)) redirect("/finance/pl/import?e=check");
  await writeAppConfig(AUDITED_KEY, res.doc, email);
  redirect("/finance/pl/import?saved=1");
}
