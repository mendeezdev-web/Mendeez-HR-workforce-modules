import { PRODUCT_LIST_SHOWN, SHOPIFY_CHANGES_TABLE } from "@/lib/constants";
import type { Batch, ShopifyChange } from "@/lib/types";
import { dbSelect } from "@/lib/api/db";
import { notify } from "@/lib/cron/notify";
import { waitingBatches } from "@/lib/live/product-uploader";

type Published = Pick<ShopifyChange, "id" | "title" | "by" | "undo_of" | "status">;

/** The text of the push, or null when there is nothing to tell. */
export function productListText(changes: Published[], waiting: Pick<Batch, "id" | "label" | "products" | "prepared">[]): { title: string; body: string } | null {
  const live = changes.filter((c) => c.undo_of == null && c.status === "done");
  const off = changes.filter((c) => c.undo_of != null && c.status === "done");
  const drafts = waiting.reduce((a, b) => a + b.products.filter((p) => p.status === "draft").length, 0);
  if (!live.length && !off.length && !drafts) return null;
  // a push has little room, so a long day is cut and says so
  const list = (rows: Published[]) => [...rows.slice(0, PRODUCT_LIST_SHOWN).map((c) => `- ${c.title}`), ...(rows.length > PRODUCT_LIST_SHOWN ? [`- and ${rows.length - PRODUCT_LIST_SHOWN} more`] : [])];
  const body = [
    live.length ? `On the website since yesterday, approved by ${[...new Set(live.map((c) => c.by))].join(", ")}:` : "Nothing new on the website since yesterday.",
    ...list(live),
    ...(off.length ? ["Taken off the website again:", ...list(off)] : []),
    ...(drafts ? [`Waiting for Sufyan: ${drafts} product${drafts === 1 ? "" : "s"}, the oldest sent ${waiting[0]?.prepared?.at ?? "earlier"}.`] : []),
    "For your information. You do not need to approve anything.",
  ].join("\n");
  return { title: `Products: ${live.length} new on the website`, body };
}

export async function runProductList({ dryRun = false, now = new Date() }: { dryRun?: boolean; now?: Date } = {}): Promise<{ text: string; pushed: boolean }> {
  const since = new Date(now.getTime() - 864e5).toISOString();
  const [changes, waiting] = await Promise.all([
    dbSelect<Published>(SHOPIFY_CHANGES_TABLE, `select=id,title,by,undo_of,status&kind=eq.publish&finished_at=gte.${encodeURIComponent(since)}&order=id.asc&limit=1000`),
    waitingBatches(),
  ]);
  if (!waiting) throw new Error("The waiting batches could not be read (migration 0026)");
  const text = productListText(changes, waiting);
  if (!text) return { text: "", pushed: false };
  return { text: `${text.title}\n${text.body}`, pushed: dryRun ? false : await notify(text.title, text.body, { tags: "shirt", url: "/ecom-ops" }) };
}
