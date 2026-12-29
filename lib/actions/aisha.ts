"use server";

import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { sendReply, setFlag } from "@/lib/records/aisha";

export async function flagMessage(formData: FormData) {
  await requireModule("aisha");
  try {
    await setFlag(String(formData.get("id") || ""), String(formData.get("flag") || ""));
  } catch {
    redirect("/aisha?e=1");
  }
  redirect("/aisha");
}

export async function replyMessage(formData: FormData) {
  const email = await requireModule("aisha");
  let result: string;
  try {
    result = await sendReply(String(formData.get("id") || ""), String(formData.get("text") || ""), email);
  } catch {
    redirect("/aisha?e=1");
  }
  redirect(`/aisha?r=${result}`);
}
