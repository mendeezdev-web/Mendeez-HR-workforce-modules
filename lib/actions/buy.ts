"use server";

import { BUY_ERRORS, BUY_POLICY_KEY, BUY_POLICY_ROLES, PO_DRAFTS_KEY } from "@/lib/constants";
import type { PoDraftsDoc } from "@/lib/types";
import { redirect } from "next/navigation";
import { person, requireWrite, shopLock } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { getBuyRow } from "@/lib/live/planning-buy";
import { addDraftLine, draftsDoc, moqCheck, orderFor, removeDraftLine, setDraftStatus, splitSizes } from "@/lib/buy-order";

// The Buy tab's writes: add a category to a supplier's PO draft, take it out, move a draft along, and set the
// open-to-buy. Planning writes drafts; the owner and tech admin set the ceiling. Nothing here writes to GTech: a draft
// is what planning enters in GTech by hand. The cost, the size curve and the need are recomputed here from the stock
// picture, never taken from the form.

/** The page the person was on, carried through the save. Only known keys, only safe characters. */
function keepOf(formData: FormData): string {
  const q = new URLSearchParams({ view: "buy" });
  for (const key of ["rank", "q", "cat", "lead", "cover"]) {
    const value = String(formData.get(`keep_${key}`) ?? "").slice(0, 60);
    if (value && /^[\w .\/&()-]+$/.test(value)) q.set(key, value);
  }
  return q.toString();
}

const stamp = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);

function back(keep: string, flag: string): never {
  redirect(`/planning?${keep}&${flag}#drafts`);
}

type Change = (doc: PoDraftsDoc, who: { by: string; byName: string; at: string }) => { ok: true; doc: PoDraftsDoc; id: string } | { ok: false; error: string };

async function saveDrafts(formData: FormData, done: (id: string) => string, change: Change): Promise<never> {
  const email = await requireWrite("planning");
  const keep = keepOf(formData);
  if (shopLock(email)) back(keep, "e=who");
  let row: Awaited<ReturnType<typeof readAppConfigRow<PoDraftsDoc>>>;
  try {
    row = await readAppConfigRow<PoDraftsDoc>(PO_DRAFTS_KEY);
  } catch {
    back(keep, "e=save");
  }
  const result = change(draftsDoc(row?.value), { by: email, byName: person(email)?.name || email, at: stamp() });
  if (!result.ok) back(keep, `e=${encodeURIComponent(result.error)}`);
  // the write carries the version that was read, so two people drafting at once cannot overwrite each other
  let wrote = false;
  try {
    wrote = await writeAppConfigIf<PoDraftsDoc>(PO_DRAFTS_KEY, result.doc, email, row?.updated_at ?? null);
  } catch {
    back(keep, "e=save");
  }
  if (!wrote) back(keep, "e=changed");
  back(keep, done(result.id));
}

const clamp = (value: FormDataEntryValue | null, min: number, max: number): number | null => {
  const n = Number(String(value ?? "").trim());
  return String(value ?? "").trim() !== "" && Number.isFinite(n) && n >= min && n <= max ? n : null;
};

export async function addBuyLine(formData: FormData) {
  const cat = String(formData.get("cat") ?? "");
  const row = await getBuyRow(cat);
  const keep = keepOf(formData);
  if (!row) back(keep, "e=cat");
  const picked = String(formData.get("supplier") ?? "");
  const supplier = (picked === "other" ? String(formData.get("supplier_other") ?? "") : picked).trim();
  const lead = clamp(formData.get("lead"), 0, 24) ?? row.lead;
  const cover = row.cls === "winter" ? null : (clamp(formData.get("cover"), 0, 24) ?? row.policy);
  const pcs = Math.round(Number(String(formData.get("pcs") ?? "").replace(/,/g, "")));
  const { need, toOrder } = orderFor(row, lead, cover ?? 0);
  const moq = row.moq > 0 ? moqCheck(toOrder, row.moq, row.perMonth) : null;
  const moqNote = row.moq > 0 ? `MOQ ${row.moq}/colour${moq?.rounded && pcs === moq.minOrder ? `: rounded up from ${toOrder}` : ""}` : null;
  await saveDrafts(formData, () => `ok=${encodeURIComponent(supplier.split(" (")[0])}`, (doc, who) =>
    addDraftLine(doc, { supplier, cat: row.category, pcs, sizes: splitSizes(row.curve, Number.isFinite(pcs) ? Math.max(0, pcs) : 0), cost_each: row.costEach, moq_note: moqNote, need, lead, cover, note: String(formData.get("note") ?? "") }, who),
  );
}

export async function removeBuyLine(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const cat = String(formData.get("cat_line") ?? "");
  await saveDrafts(formData, () => "ok=removed", (doc, who) => removeDraftLine(doc, id, cat, who));
}

export async function setBuyStatus(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  await saveDrafts(formData, () => `ok=${encodeURIComponent(`${id} ${status}`)}`, (doc, who) => setDraftStatus(doc, id, status, who));
}

/** The month's open-to-buy ceiling, at cost. Blank clears it. Owner and tech admin only. */
export async function setOpenToBuy(formData: FormData) {
  const email = await requireWrite("planning");
  const keep = keepOf(formData);
  if (shopLock(email) || !BUY_POLICY_ROLES.has(person(email)?.role || "")) back(keep, "e=policy");
  const text = String(formData.get("amount") ?? "").replace(/[,\s]/g, "");
  if (text && !/^\d{1,12}$/.test(text)) back(keep, "e=amount");
  let row: Awaited<ReturnType<typeof readAppConfigRow<Record<string, unknown>>>>;
  try {
    row = await readAppConfigRow<Record<string, unknown>>(BUY_POLICY_KEY);
  } catch {
    back(keep, "e=save");
  }
  if (!row) back(keep, "e=save");
  const at = stamp();
  const next = { ...row.value, open_to_buy_pkr: text ? Number(text) : null, open_to_buy_month: at.slice(0, 7), updated_at: at, updated_by: email };
  let wrote = false;
  try {
    wrote = await writeAppConfigIf(BUY_POLICY_KEY, next, email, row.updated_at);
  } catch {
    back(keep, "e=save");
  }
  if (!wrote) back(keep, "e=changed");
  await recordConfigChange({ key: BUY_POLICY_KEY, by: email, screen: "buy-open-to-buy", before: row.value, after: next });
  back(keep, "ok=open-to-buy");
}
