"use server";

import { redirect } from "next/navigation";
import { person, requireWrite } from "@/lib/access";
import { canSeeShop } from "@/lib/access-shops";
import { changeLog } from "@/lib/live/special-discount";
import { saveCashSlip } from "@/lib/records/cash-slips";
import { pktToday } from "@/lib/services/dates";
import { userMessage } from "@/lib/services/errors";
import { isCeoApprover } from "@/lib/powers";
import { buildEntry, checkApprovalPicture, reviewEntry } from "@/lib/special-discount";

const stamp = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
const back = (shop: string, flag: string): never => redirect(`/outlets/special-discount?${shop ? `shop=${encodeURIComponent(shop)}&` : ""}${flag}`);

/** A shop (or head office) records one use of the special discount, with the CEO's approval attached. */
export async function recordSpecialDiscount(formData: FormData) {
  const email = await requireWrite("outlets");
  const shop = String(formData.get("shop") ?? "").trim();
  if (!shop || !(await canSeeShop(email, shop))) return back("", "e=shop");

  // the approval screenshot is optional when the message is typed in; it is stored before the entry so it can be pointed to
  let slip = "";
  const file = formData.get("approval_photo");
  if (file && typeof file === "object" && "arrayBuffer" in file && file.size > 0) {
    const bytes = Buffer.from(await file.arrayBuffer());
    const type = String(file.type || "").toLowerCase();
    if (checkApprovalPicture(type, bytes)) return back(shop, "e=photo");
    try {
      slip = (await saveCashSlip({ shopCode: shop, entryId: `special discount ${String(formData.get("bill") ?? "").slice(0, 30)}`, bytes, contentType: type, by: email })).id;
    } catch (e) {
      console.warn("[special-discount] approval picture not saved:", userMessage(e, "failed"));
      return back(shop, "e=save");
    }
  }

  const who = person(email)?.name || email;
  let result: Awaited<ReturnType<typeof changeLog>>;
  try {
    result = await changeLog(email, (doc) => {
      const r = buildEntry(doc, {
        shop, customer: formData.get("customer"), phone: formData.get("phone"), bill: formData.get("bill"), pct: formData.get("pct"), amount: formData.get("amount"),
        category: formData.get("category"), reason: formData.get("reason"), approvalText: formData.get("approval_text"), approvalSlip: slip,
      }, who, stamp(), pktToday());
      return r.ok ? { doc: { entries: [...doc.entries, r.entry] }, entry: r.entry } : { error: r.error };
    });
  } catch {
    return back(shop, "e=save");
  }
  if (!result.ok) return back(shop, `e=${result.error === "clash" ? "save" : result.error}`);
  return back(shop, `saved=${result.entry?.id ?? "1"}`);
}

/** The CEO confirms an entry, or disputes it with a reason. Only people who may open the CEO screen. */
export async function reviewSpecialDiscount(formData: FormData) {
  const email = await requireWrite("ceo");
  if (!isCeoApprover(email)) redirect("/read-only?why=role");
  const shop = String(formData.get("shop") ?? "");
  const status = formData.get("status") === "disputed" ? "disputed" : "confirmed";
  const id = String(formData.get("id") ?? "");
  let result: Awaited<ReturnType<typeof changeLog>>;
  try {
    result = await changeLog(email, (doc) => {
      const r = reviewEntry(doc, id, status, formData.get("note"), person(email)?.name || email, stamp());
      return r.ok ? { doc: r.doc } : { error: r.error };
    });
  } catch {
    return back(shop, "e=save");
  }
  if (!result.ok) return back(shop, `e=${result.error === "clash" ? "save" : result.error}`);
  return back(shop, "reviewed=1");
}
