"use server";

// Mark someone as left, or put them back on the active list (a mistake). HR only: the people who may change HR figures
// (hrFullAccess), the same as the tab forms. The document is saved only if nobody saved it in between.
import { HR_LEAVE_REASONS, HR_LEAVERS_KEY } from "@/lib/constants";
import type { HrLeavers } from "@/lib/types";
import { redirect } from "next/navigation";
import { person, requireModule } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { getHr, hrFullAccess } from "@/lib/live/hr";

const back = (flag: string, tab = "workforce"): never => redirect(`/hr?tab=${tab}&e=${flag}`);

function pktToday() {
  return new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
}

async function change(email: string, edit: (doc: HrLeavers) => HrLeavers | null, tab: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await readAppConfigRow<HrLeavers>(HR_LEAVERS_KEY);
    const doc: HrLeavers = { rows: { ...(row?.value?.rows || {}) } };
    const next = edit(doc);
    if (!next) back("left-missing", tab);
    if (await writeAppConfigIf(HR_LEAVERS_KEY, next, email, row?.updated_at ?? null)) return;
  }
  back("left-busy", tab);
}

export async function markLeft(formData: FormData) {
  const email = await requireModule("hr");
  if (!hrFullAccess(email)) back("left-hr-only");
  const id = String(formData.get("id") || "").trim().slice(0, 40);
  const left = String(formData.get("left") || "");
  const reason = String(formData.get("reason") || "");
  const note = String(formData.get("note") || "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(left) || left > pktToday()) back("left-date");
  if (!(HR_LEAVE_REASONS as readonly string[]).includes(reason)) back("left-reason");
  const hr = await getHr();
  const record = hr.ok ? hr.data.employees.find((e) => e.id === id) : undefined;
  if (!record) back("left-missing");
  const by = person(email)?.name || email;
  try {
    await change(email, (doc) => ({ rows: { ...doc.rows, [id]: { id, name: record!.name, left, reason, note, by, at: new Date().toISOString(), record: record! } } }), "workforce");
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    back("left-save");
  }
  redirect(`/hr?tab=workforce&e=left-saved&who=${encodeURIComponent(record!.name)}`);
}

export async function restoreActive(formData: FormData) {
  const email = await requireModule("hr");
  if (!hrFullAccess(email)) back("left-hr-only", "left");
  const id = String(formData.get("id") || "").trim().slice(0, 40);
  try {
    await change(email, (doc) => {
      if (!doc.rows[id]) return null;
      const rows = { ...doc.rows };
      delete rows[id];
      return { rows };
    }, "left");
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    back("left-save", "left");
  }
  redirect("/hr?tab=left&e=left-restored");
}
