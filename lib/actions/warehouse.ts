"use server";

import { DEMAND_ADMIN_ROLES, DEMAND_DECIDER_ROLES, DEMAND_STATUSES, WAREHOUSE_PAGE } from "@/lib/constants";
import type { DemandStatus } from "@/lib/types";
import { redirect } from "next/navigation";
import { person, requireWrite } from "@/lib/access";
import { clearDemandCache } from "@/lib/live/outlet-demand";
import { pktStamp } from "@/lib/demand-rules";
import { moveDemandRow } from "@/lib/records/demands";
import { invalidatePrefix } from "@/lib/services/cache";

function back(flag: string): never {
  redirect(`${WAREHOUSE_PAGE}?e=${encodeURIComponent(flag)}`);
}

// The warehouse's decision on a shop's request: approve, decline (with a reason), mark on the way (with the dispatch
// reference), or mark received. Warehouse module only. Refused when the request changed since the screen was opened.
export async function decideDemand(formData: FormData) {
  const email = await requireWrite("warehouse");
  if (!DEMAND_DECIDER_ROLES.has(person(email)?.role || "")) redirect("/read-only?why=role");
  const id = Number(formData.get("id"));
  const seen = Number(formData.get("seen"));
  const to = String(formData.get("to") ?? "") as DemandStatus;
  const note = String(formData.get("note") ?? "");
  const ref = String(formData.get("ref") ?? "");
  if (!Number.isInteger(id) || !Number.isInteger(seen)) back("missing");
  if (!(DEMAND_STATUSES as readonly string[]).includes(to)) back("bad-status");

  let result: Awaited<ReturnType<typeof moveDemandRow>>;
  try {
    result = await moveDemandRow(id, seen, { to, by: email, at: pktStamp(), side: "warehouse", admin: DEMAND_ADMIN_ROLES.has(person(email)?.role || ""), note, ref });
  } catch {
    back("save");
  }
  clearDemandCache();
  invalidatePrefix("outlet:");
  if (result !== "ok") back(result);
  back("moved");
}
