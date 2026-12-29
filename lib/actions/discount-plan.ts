"use server";

import { redirect } from "next/navigation";
import { person, requireWrite, shopLock } from "@/lib/access";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { dropPriceCache, getPriceRows } from "@/lib/live/planning-prices";
import { markApplied, planFromSuggestions, withAtaOffer, type PlanDoc } from "@/lib/discount-plan";
import { isCeoApprover } from "@/lib/powers";

// Saving the rules' suggestions as the Discount Plan, and marking it applied once it has been entered at the till.
// Nothing here touches GTech or the till: the plan is a record, and the price list checks it against the till.

const KEY = "discount_plan";
const stamp = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
const done = (flag: string): never => redirect(`/planning?view=prices&${flag}`);

async function write(change: (doc: PlanDoc | null, email: string) => Promise<{ doc: PlanDoc } | { error: string }>, ok: string) {
  const email = await requireWrite("planning");
  if (shopLock(email)) done("e=who");
  let row: Awaited<ReturnType<typeof readAppConfigRow<PlanDoc>>>;
  try {
    row = await readAppConfigRow<PlanDoc>(KEY);
  } catch {
    return done("e=save");
  }
  const result = await change(row?.value ?? null, email);
  if ("error" in result) return done(`e=${result.error}`);
  let wrote = false;
  try {
    wrote = await writeAppConfigIf<PlanDoc>(KEY, result.doc, email, row?.updated_at ?? null);
  } catch {
    return done("e=save");
  }
  if (!wrote) return done("e=changed");
  await recordConfigChange({ key: KEY, by: email, screen: "planning/prices", before: row?.value ?? null, after: result.doc });
  dropPriceCache();
  return done(`ok=${ok}`);
}

export async function savePricePlan() {
  await write(async (doc, email) => {
    const rows = await getPriceRows();
    if (!rows) return { error: "list" };
    const record = planFromSuggestions(rows.map((r) => ({ design: r.design, reco: r.reco, now: r.now })), person(email)?.name || email, stamp(), doc?.current?.by_ata);
    return { doc: { ...(doc || {}), current: record } };
  }, "saved");
}

export async function markPricePlanApplied() {
  await write(async (doc, email) => {
    const result = markApplied(doc, person(email)?.name || email, stamp());
    return result.ok ? { doc: result.doc } : { error: result.error };
  }, "applied");
}

// Any offer besides full price and Buy 2 Get 1 is decided here, by Ata only, one design at a time.
export async function setAtaOffer(formData: FormData) {
  await write(async (doc, email) => {
    if (!isCeoApprover(email)) return { error: "ata" };
    // the number as the price list has it, so a typing mistake is not saved as a design
    const typed = String(formData.get("design") || "").trim().toUpperCase();
    const rows = await getPriceRows();
    if (!rows) return { error: "list" };
    const design = [...rows.map((r) => r.design), ...Object.keys(doc?.current?.by_ata ?? {})].find((d) => d.toUpperCase() === typed) ?? "";
    const result = withAtaOffer(doc, design, String(formData.get("offer") || ""), person(email)?.name || email, stamp());
    return result.ok ? { doc: result.doc } : { error: result.error };
  }, "offer");
}
