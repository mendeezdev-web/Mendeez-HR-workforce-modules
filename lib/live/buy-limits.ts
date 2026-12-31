// Reads the buying limits and the orders that wait for Ata. Always read now, never cached, and a failed read throws: a
// limit that could not be read must not look like "no limit".
//
// Ata's private amount (BUY_SEND_LIMIT_KEY) is read here and in setSendLimit only. getBuyDesk gives it to Ata alone; everybody
// else gets the list of orders that need Ata, without the reason. Server-only.
import { BUY_POLICY_KEY, BUY_SEND_LIMIT_KEY, PO_DRAFTS_KEY } from "@/lib/constants";
import type { BuyAsk, BuyAskEffect, BuyDesk, BuyLimits, PoDraftsDoc } from "@/lib/types";
import { asksOf, askEffect, ceilingFor, needsAta, waitingAsks } from "@/lib/buy-limit";
import { draftsDoc } from "@/lib/buy-order";
import { readAppConfigRow } from "@/lib/live/app-config";
import { isCeoApprover } from "@/lib/powers";
import { pktToday } from "@/lib/services/dates";

type Policy = { open_to_buy_pkr?: number | null; open_to_buy_month?: string | null };

const readDrafts = async () => draftsDoc((await readAppConfigRow<PoDraftsDoc>(PO_DRAFTS_KEY))?.value);

async function readAll(): Promise<BuyLimits & { policy: Policy | null; month: string }> {
  const [policy, own] = await Promise.all([readAppConfigRow<Policy>(BUY_POLICY_KEY), readAppConfigRow<{ amount?: unknown }>(BUY_SEND_LIMIT_KEY)]);
  const amount = own?.value?.amount ?? null;
  if (amount !== null && (typeof amount !== "number" || !Number.isFinite(amount))) throw new Error("buy_send_limit is not a number");
  const month = pktToday().slice(0, 7);
  return { policy: policy?.value ?? null, month, ceiling: ceilingFor(policy?.value, month), sendLimit: amount };
}

/** For the check inside a save. Throws when a limit cannot be read, so nothing is saved then. */
export async function readBuyLimits(): Promise<BuyLimits> {
  const { ceiling, sendLimit } = await readAll();
  return { ceiling, sendLimit };
}

/** The orders part of the Buy tab, as this person may see it. Throws when it cannot be read. */
export async function getBuyDesk(email: string): Promise<BuyDesk> {
  const [doc, { ceiling, sendLimit, policy, month }] = await Promise.all([readDrafts(), readAll()]);
  return {
    drafts: doc.drafts,
    asks: asksOf(doc),
    ceiling,
    month,
    earlier: ceiling == null && policy?.open_to_buy_pkr != null ? { month: String(policy.open_to_buy_month || "an earlier month"), amount: Number(policy.open_to_buy_pkr) } : null,
    needsAta: doc.drafts.filter((d) => d.status === "draft" && needsAta(doc, d, { ceiling, sendLimit })).map((d) => d.id),
    ...(isCeoApprover(email) ? { sendLimit } : {}),
  };
}

/** What waits for Ata, oldest first, with what each would do. Throws when it cannot be read. */
export async function buyAsksForAta(): Promise<{ ceiling: number | null; list: { ask: BuyAsk; effect: BuyAskEffect | null }[] }> {
  const [doc, { ceiling }] = await Promise.all([readDrafts(), readAll()]);
  return { ceiling, list: waitingAsks(doc).map((ask) => ({ ask, effect: askEffect(doc, ask) })) };
}
