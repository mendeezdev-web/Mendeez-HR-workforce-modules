"use server";

import { redirect } from "next/navigation";
import { saveInputs } from "@/lib/records/finance-inputs";
import { requireModule } from "@/lib/access";

// Where to return after saving. The forms say which screen they came from; anything else goes to the ledger screen.
const RETURN: Record<string, string> = {
  pl: "/finance/pl",
  inputs: "/finance/pl/inputs",
  ledger: "/finance/ledger",
};

export async function saveFinanceInputs(formData: FormData) {
  await requireModule("finance");
  const month = String(formData.get("month") || "");
  const gstRaw = String(formData.get("inputGst") || "").replace(/,/g, "").trim();
  const adjRaw = String(formData.get("adjustment") || "").replace(/,/g, "").trim();
  const inputGst = gstRaw === "" ? null : Math.round(Number(gstRaw));
  const adjustment = adjRaw === "" ? null : Math.round(Number(adjRaw));
  const back = RETURN[String(formData.get("back") || "")] ?? "/finance/ledger";
  if ((inputGst != null && !Number.isFinite(inputGst)) || (adjustment != null && !Number.isFinite(adjustment))) redirect(`${back}?e=1&m=${encodeURIComponent(month)}`);
  await saveInputs(month, inputGst, adjustment, String(formData.get("note") || ""));
  redirect(back === "/finance/ledger" ? back : `${back}?m=${encodeURIComponent(month)}&saved=${encodeURIComponent(month)}`);
}
