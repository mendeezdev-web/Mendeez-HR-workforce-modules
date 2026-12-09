"use server";

import { FINANCE_GIFTKARTE_PAGE } from "@/lib/constants";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { readGiftkarteForm } from "@/lib/finance/giftkarte";
import { saveGiftkarteSettlement } from "@/lib/records/giftkarte";

// Records GiftKarte's statement and payment for one month of redemptions. Finance module only.
export async function saveGiftkarte(formData: FormData) {
  const email = await requireModule("finance");
  const field = (name: string) => String(formData.get(name) ?? "");
  const result = readGiftkarteForm({
    month: field("month"),
    statement_pkr: field("statement_pkr"),
    paid_pkr: field("paid_pkr"),
    paid_date: field("paid_date"),
    reference: field("reference"),
    note: field("note"),
  });
  if (!result.ok) redirect(`${FINANCE_GIFTKARTE_PAGE}?gk=${result.error}#giftkarte`);

  // The version of this month the form was opened with (0 = no entry yet). The month is part of the field name, so a
  // version from another month can never be sent with this one.
  const seen = Number(formData.get(`seen_${result.value.month}`) ?? 0);
  if (!Number.isInteger(seen) || seen < 0) redirect(`${FINANCE_GIFTKARTE_PAGE}?gk=changed#giftkarte`);

  let saved: boolean;
  try {
    saved = await saveGiftkarteSettlement(result.value, seen, email);
  } catch {
    redirect(`${FINANCE_GIFTKARTE_PAGE}?gk=save#giftkarte`);
  }
  if (!saved) redirect(`${FINANCE_GIFTKARTE_PAGE}?gk=changed#giftkarte`);
  redirect(`${FINANCE_GIFTKARTE_PAGE}?gk=ok&m=${result.value.month}#giftkarte`);
}
