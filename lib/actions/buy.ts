"use server";

import { BUY_POLICY_KEY, BUY_SEND_LIMIT_KEY, PO_DRAFTS_KEY } from "@/lib/constants";
import type { BuyLimits, PoDraftsDoc } from "@/lib/types";
import { redirect } from "next/navigation";
import { isCeoApprover } from "@/lib/powers";
import { person, requireWrite, shopLock } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { readBuyLimits } from "@/lib/live/buy-limits";
import { getBuyRow } from "@/lib/live/planning-buy";
import { addLine, askToSend, closeStale, decideAsk, moveDraft, withdrawAsk } from "@/lib/buy-limit";
import { draftsDoc, moqCheck, orderFor, removeDraftLine, splitSizes, type Result, type Who } from "@/lib/buy-order";

// The Buy tab's writes: add a category to a supplier's PO draft, take it out, move a draft along, and set the
// open-to-buy. Planning writes drafts; Ata sets the ceiling and decides what does not fit in it (lib/buy-limit.ts). Nothing here writes to GTech: a draft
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

type Saved = Result & { asked?: boolean };
type Change = (doc: PoDraftsDoc, who: Who, limits: BuyLimits) => Saved;

/** Makes one change to the orders. Gives back what was saved, or the error code; nothing is saved then. */
async function changeDrafts(email: string, change: Change): Promise<Saved> {
  if (shopLock(email)) return { ok: false, error: "who" };
  try {
    // the orders first, then the limits: a ceiling Ata just set counts for the orders it is checked against
    const row = await readAppConfigRow<PoDraftsDoc>(PO_DRAFTS_KEY);
    const limits = await readBuyLimits();
    const at = stamp();
    const result = change(draftsDoc(row?.value), { by: email, byName: person(email)?.name || email, at }, limits);
    if (!result.ok) return result;
    // The write carries the version that was read. Two people saving at once cannot overwrite each other, nor both slip
    // under the ceiling: the second one is told to try again, and is then checked against the first one's order.
    const wrote = await writeAppConfigIf<PoDraftsDoc>(PO_DRAFTS_KEY, closeStale(result.doc, at), email, row?.updated_at ?? null);
    return wrote ? result : { ok: false, error: "changed" };
  } catch (e) {
    console.warn("[buy] orders not saved:", e instanceof Error ? e.message : "unknown error");
    return { ok: false, error: "save" };
  }
}

async function saveDrafts(formData: FormData, done: (id: string, asked?: boolean) => string, change: Change): Promise<never> {
  const email = await requireWrite("planning");
  const result = await changeDrafts(email, change);
  back(keepOf(formData), result.ok ? done(result.id, result.asked) : `e=${encodeURIComponent(result.error)}`);
}

const clamp = (value: FormDataEntryValue | null, min: number, max: number): number | null => {
  const n = Number(String(value ?? "").trim());
  return String(value ?? "").trim() !== "" && Number.isFinite(n) && n >= min && n <= max ? n : null;
};

export async function addBuyLine(formData: FormData) {
  await requireWrite("planning");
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
  await saveDrafts(formData, (_id, asked) => (asked ? "ok=asked" : `ok=${encodeURIComponent(supplier.split(" (")[0])}`), (doc, who, limits) =>
    addLine(doc, { supplier, cat: row.category, pcs, sizes: splitSizes(row.curve, Number.isFinite(pcs) ? Math.max(0, pcs) : 0), cost_each: row.costEach, moq_note: moqNote, need, lead, cover, note: String(formData.get("note") ?? "") }, String(formData.get("reason") ?? ""), who, limits),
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
  await saveDrafts(formData, () => `ok=${encodeURIComponent(`${id} ${status}`)}`, (doc, who, limits) => moveDraft(doc, id, status, who, limits));
}

/** Asks Ata to let an order be sent, with the reason. */
export async function askSendBuy(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  await saveDrafts(formData, () => "ok=asked", (doc, who, limits) => askToSend(doc, id, String(formData.get("reason") ?? ""), who, limits));
}

/** The person who asked Ata takes the request back. */
export async function withdrawBuyAsk(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  await saveDrafts(formData, () => "ok=withdrawn", (doc, who) => withdrawAsk(doc, id, who));
}

/** Ata's decision, made on the CEO page. Guarded as planning, because the planning orders are what it changes. */
export async function decideBuyAsk(formData: FormData) {
  const email = await requireWrite("planning");
  if (!isCeoApprover(email)) back("view=buy", "e=ata");
  const f = (name: string) => String(formData.get(name) ?? "");
  const result = await changeDrafts(email, (doc, who) => decideAsk(doc, f("id"), f("decision"), f("note"), f("seen"), who));
  redirect(`/ceo?buy=${result.ok ? f("decision") : encodeURIComponent(result.error)}#buying`);
}

/** The amount above which an order needs Ata before it is sent. Blank clears it. Ata only: nobody else is ever shown it. */
export async function setSendLimit(formData: FormData) {
  const email = await requireWrite("planning");
  const keep = keepOf(formData);
  if (shopLock(email) || !isCeoApprover(email)) back(keep, "e=policy");
  const text = String(formData.get("amount") ?? "").replace(/[,\s]/g, "");
  if (text && !/^\d{1,12}$/.test(text)) back(keep, "e=amount");
  const next = { amount: text ? Number(text) : null };
  let flag = "ok=send-limit";
  try {
    const row = await readAppConfigRow<{ amount: number | null }>(BUY_SEND_LIMIT_KEY);
    if (await writeAppConfigIf(BUY_SEND_LIMIT_KEY, next, email, row?.updated_at ?? null)) await recordConfigChange({ key: BUY_SEND_LIMIT_KEY, by: email, screen: "buy-send-limit", before: row?.value ?? null, after: next });
    else flag = "e=changed";
  } catch {
    flag = "e=save";
  }
  back(keep, flag);
}

/** The month's open-to-buy ceiling, at cost. Blank clears it. Ata only. */
export async function setOpenToBuy(formData: FormData) {
  const email = await requireWrite("planning");
  const keep = keepOf(formData);
  if (shopLock(email) || !isCeoApprover(email)) back(keep, "e=policy");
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
