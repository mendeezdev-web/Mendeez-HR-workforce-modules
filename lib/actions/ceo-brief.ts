"use server";

import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { runMorningWatch } from "@/lib/cron/morning-watch";

/** Writes the morning brief now from the live feeds and saves it for the CEO page. No phone push. Module ceo only. */
export async function writeMorningBrief() {
  const email = await requireModule("ceo");
  let flag = "ok";
  try {
    const r = await runMorningWatch({ push: false, by: email });
    if (!r.saved) flag = "save";
  } catch {
    flag = "feeds";
  }
  redirect(`/ceo?brief=${flag}`);
}
