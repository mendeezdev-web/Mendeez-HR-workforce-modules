"use server";

import { redirect } from "next/navigation";
import { saveCourierFile } from "@/lib/records/courier-file";
import { requireModule } from "@/lib/access";

export async function uploadCourier(formData: FormData) {
  await requireModule("finance");
  let n = 0;
  try {
    n = await saveCourierFile(String(formData.get("csv") || ""));
  } catch {
    redirect("/finance/courier?e=1");
  }
  redirect(`/finance/courier?added=${n}`);
}
