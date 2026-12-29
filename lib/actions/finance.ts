"use server";

import { RETURN } from "@/lib/constants";
import { redirect } from "next/navigation";
import { saveAdjustment, saveInputGst } from "@/lib/records/finance-inputs";
import { requireFinanceWrite } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { isCeoApprover } from "@/lib/powers";

/** A typed amount in whole rupees: null when left blank, NaN when it is not a number. */
const typedRupees = (v: FormDataEntryValue | null) => {
  const s = String(v || "").replace(/,/g, "").trim();
  return s === "" ? null : Math.round(Number(s));
};

export async function saveFinanceInputs(formData: FormData) {
  await requireFinanceWrite();
  const month = String(formData.get("month") || "");
  const inputGst = typedRupees(formData.get("inputGst"));
  const back = RETURN[String(formData.get("back") || "")] ?? "/finance/ledger";
  if (inputGst != null && !Number.isFinite(inputGst)) redirect(`${back}?e=1&m=${encodeURIComponent(month)}`);
  await saveInputGst(month, inputGst);
  redirect(back === "/finance/ledger" ? back : `${back}?m=${encodeURIComponent(month)}&saved=${encodeURIComponent(month)}`);
}

/** The adjustment to the ledger's profit. Ata only: finance and the tech logins see it and cannot type it. */
export async function saveAdjustmentAction(formData: FormData): Promise<void> {
  const email = await requireUser({ module: "ceo" });
  const month = String(formData.get("month") || "");
  const back = formData.get("back") === "ceo" ? "/ceo" : "/finance/pl/inputs";
  const go = (flag: string): never => redirect(`${back}?m=${encodeURIComponent(month)}&adj=${flag}#adjustment`);
  if (!isCeoApprover(email)) return go("ceo-only");
  const amount = typedRupees(formData.get("adjustment"));
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || (amount != null && !Number.isFinite(amount))) return go("money");
  const note = String(formData.get("note") || "").trim();
  if (amount != null && note.length < 3) return go("note");
  let flag = "saved";
  try {
    if (!(await saveAdjustment(month, amount, note, email))) flag = "changed";
  } catch (e) {
    flag = e instanceof Error && e.message === "not-ready" ? "not-ready" : "save";
    console.warn("[finance] adjustment not saved:", e instanceof Error ? e.message.slice(0, 160) : "failed");
  }
  return go(flag);
}
