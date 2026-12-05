"use server";

import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { briefingFor } from "@/lib/live/marketing-briefing";
import { pktToday } from "@/lib/services/dates";

/** Writes today's briefing again from live data. Module marketing only. */
export async function regenerateBriefing() {
  await requireModule("marketing");
  let flag = "ok";
  try {
    await briefingFor(pktToday(), { regenerate: true });
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    flag = code === "missing-key" ? "key" : code === "no-orders" ? "orders" : code === "changed" ? "changed" : "failed";
  }
  redirect(`/marketing?view=briefing&${flag === "ok" ? "ok=1" : `e=${flag}`}`);
}
