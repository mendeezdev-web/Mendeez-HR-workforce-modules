"use server";

import { redirect } from "next/navigation";
import { decideApproval, NotApproverError, OwnApprovalError, raiseApproval } from "@/lib/records/approvals";
import { requireModule } from "@/lib/access";

export async function raise(formData: FormData) {
  const email = await requireModule("approvals");
  try {
    await raiseApproval({
      type: String(formData.get("type") || ""),
      title: String(formData.get("title") || ""),
      amount: String(formData.get("amount") || ""),
      note: String(formData.get("note") || ""),
      by: email,
    });
  } catch {
    redirect("/approvals?e=1");
  }
  redirect("/approvals");
}

export async function decide(formData: FormData) {
  const email = await requireModule("approvals");
  const status = String(formData.get("status") || "");
  if (status !== "approved" && status !== "rejected" && status !== "cancelled") redirect("/approvals?e=1");
  try {
    await decideApproval(String(formData.get("id") || ""), status, String(formData.get("note") || ""), email);
  } catch (e) {
    redirect(e instanceof OwnApprovalError ? "/approvals?e=own" : e instanceof NotApproverError ? "/approvals?e=who" : "/approvals?e=1");
  }
  redirect("/approvals");
}
