"use server";

import { redirect } from "next/navigation";
import { invalidatePrefix } from "@/lib/services/cache";
import { addComplaint, judgeComplaint } from "@/lib/records/complaints";
import { clearMaterialPos } from "@/lib/live/production-extra";
import { saveDecision } from "@/lib/records/po-decisions";
import { requireModule, requireWrite } from "@/lib/access";

function back(view = "", error = ""): never {
  const q = new URLSearchParams();
  if (view && view !== "open") q.set("view", view);
  if (error) q.set("e", error);
  const s = q.toString();
  redirect(s ? `/production?${s}` : "/production");
}

export async function createComplaint(formData: FormData) {
  const email = await requireModule("production");
  try {
    await addComplaint(String(formData.get("shop") || ""), String(formData.get("item") || ""), String(formData.get("note") || ""), email);
    invalidatePrefix("production:");
  } catch {
    back("complaints", "complaint");
  }
  back("complaints");
}

export async function closeComplaint(formData: FormData) {
  const email = await requireModule("production");
  const verdict = String(formData.get("verdict") || "");
  if (verdict !== "justified" && verdict !== "not_justified") back("complaints", "verdict");
  try {
    await judgeComplaint(Number(formData.get("id")), verdict, email);
    invalidatePrefix("production:");
  } catch {
    back("complaints", "verdict");
  }
  back("complaints");
}

export async function decidePo(formData: FormData) {
  const email = await requireWrite("production");
  const kind = String(formData.get("kind") || "");
  const status = String(formData.get("status") || "");
  if ((kind !== "fabric" && kind !== "trims") || (status !== "approved" && status !== "rejected" && status !== "on_hold")) {
    back(kind === "trims" ? "trims" : "fabric", "decision");
  }
  try {
    await saveDecision(kind as "fabric" | "trims", String(formData.get("po") || ""), status as "approved" | "rejected" | "on_hold", String(formData.get("note") || ""), email);
    clearMaterialPos();
    invalidatePrefix("production:");
  } catch {
    back(kind === "trims" ? "trims" : "fabric", "decision");
  }
  back(kind === "trims" ? "trims" : "fabric");
}
