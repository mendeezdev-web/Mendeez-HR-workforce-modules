"use server";

import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { putFile } from "@/lib/api/storage";
import { person, requireModule } from "@/lib/access";
import { getPendingPos } from "@/lib/live/pending-pos";
import { isCeoApprover } from "@/lib/powers";
import { ApprovalError, decideApproval, raiseApproval, signOffPo } from "@/lib/records/approvals";
import { checkSlip } from "@/lib/records/cash-slips";

const flagOf = (e: unknown) => (e instanceof ApprovalError ? e.message : "save");
const whoIs = (email: string) => ({ email, role: person(email)?.role || "" });

export async function raise(formData: FormData) {
  const email = await requireModule("approvals");
  let flag = "";
  try {
    const evidence: string[] = [];
    const file = formData.get("slip");
    if (file && typeof file === "object" && "arrayBuffer" in file && file.size > 0) {
      const bytes = Buffer.from(await file.arrayBuffer());
      if (checkSlip(String(file.type || ""), bytes)) throw new ApprovalError("picture");
      const path = `approvals/${randomUUID()}.jpg`;
      await putFile(path, bytes, "image/jpeg");
      evidence.push(path);
    }
    await raiseApproval({
      type: String(formData.get("type") || ""),
      title: String(formData.get("title") || ""),
      amount: String(formData.get("amount") || ""),
      note: String(formData.get("note") || ""),
      by: whoIs(email),
      evidence,
    });
  } catch (e) {
    flag = flagOf(e);
  }
  redirect(flag ? `/approvals?e=${flag}` : "/approvals?ok=raised");
}

export async function decide(formData: FormData) {
  const email = await requireModule("approvals");
  const status = String(formData.get("status") || "");
  if (status !== "approved" && status !== "rejected" && status !== "cancelled") redirect("/approvals?e=save");
  let to = "/approvals?ok=decided";
  try {
    if ((await decideApproval(String(formData.get("id") || ""), status, String(formData.get("note") || ""), whoIs(email))) === "next") to = "/approvals?ok=next";
  } catch (e) {
    to = `/approvals?e=${flagOf(e)}`;
  }
  redirect(to);
}

/** Ata's sign-off of a purchase order waiting in GTech. The order is read again here, never taken from the form. */
export async function signOffPoAction(formData: FormData) {
  const email = await requireModule("approvals");
  if (!isCeoApprover(email)) redirect("/approvals?e=not-yours");
  const status = String(formData.get("status") || "");
  if (status !== "approved" && status !== "rejected") redirect("/approvals?e=save");
  let to = status === "approved" ? "/approvals?ok=next" : "/approvals?ok=decided";
  try {
    const po = (await getPendingPos()).find((p) => p.po === String(formData.get("po") || ""));
    if (!po) throw new ApprovalError("closed");
    await signOffPo(
      { po: po.po, title: `PO ${po.po}, ${po.supplier}, ${po.pieces} pieces${po.currency === "PKR" ? "" : ` (${po.currency} ${po.value.toLocaleString("en-US")})`}`, amount: po.currency === "PKR" ? po.value : null, by: po.by },
      status,
      String(formData.get("note") || ""),
      whoIs(email),
    );
  } catch (e) {
    to = `/approvals?e=${flagOf(e)}`;
  }
  redirect(to);
}
