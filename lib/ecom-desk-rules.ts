// Small rules for the E-com Ops desk, kept free of the database so they can be tested.
import { OUTCOME_HISTORY_KEEP } from "@/lib/constants";
import type { BarcodeOwner, OutcomeLogRow, OutcomeStory } from "@/lib/types";

/**
 * The call history of each order from the log rows (any order): oldest first, the newest OUTCOME_HISTORY_KEEP kept.
 * `tries` counts the calls that did not reach the customer (no answer, call back), as the live desk does.
 */
export function outcomeStories(rows: OutcomeLogRow[]): Record<string, OutcomeStory> {
  const out: Record<string, OutcomeStory> = {};
  for (const r of [...rows].sort((a, b) => a.id - b.id)) {
    const story = (out[r.order_ref] ??= { tries: 0, hist: [] });
    if (r.status === "no_answer" || r.status === "call_back") story.tries++;
    story.hist.push({ s: r.status, at: r.at, by: r.by });
  }
  for (const story of Object.values(out)) story.hist = story.hist.slice(-OUTCOME_HISTORY_KEEP);
  return out;
}

/** History lines for a page, oldest first, without the latest entry (that one is shown as the current result). */
export function earlierOutcomes(story: OutcomeStory | undefined): string[] {
  if (!story || story.hist.length < 2) return [];
  return story.hist.slice(0, -1).map((h) => `${h.at} ${h.s.replace("_", " ")} · ${h.by.split("@")[0]}`);
}

/**
 * Why a product's barcodes stop a publish: a barcode used twice inside the product, or one that another Shopify
 * product also carries (the website would then sell two products against one GTech item). `owners` is every Shopify
 * variant found with one of these barcodes.
 */
export function barcodeClashes(productId: string, barcodes: string[], owners: BarcodeOwner[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const b of barcodes) (seen.has(b) ? twice : seen).add(b);
  for (const b of twice) out.push(`Barcode ${b} is on more than one size of this product`);
  const told = new Set<string>();
  for (const o of owners) {
    if (o.productId === productId || !seen.has(o.barcode)) continue;
    const key = `${o.barcode}|${o.productId}`;
    if (told.has(key)) continue;
    told.add(key);
    out.push(`Barcode ${o.barcode} is also on "${o.title}" (${o.status.toLowerCase()})`);
  }
  return out;
}
