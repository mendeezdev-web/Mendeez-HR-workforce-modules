import { APPROVERS, CENTRAL_CODES } from "@/lib/constants";
import { getStockLookup } from "@/lib/live/stock-lookup-feed";
import { mayWriteShopify } from "@/lib/live/shopify-write";

// Shared by the catalog sorter and the product uploader: who publishes, and the central stock a product must have first.
// The write itself, and its log, are in lib/live/shopify-write.ts.

export const isApprover = (email: string) => APPROVERS.has(String(email || "").trim().toLowerCase());
// The pages hide the buttons, the actions refuse, and the write engine checks once more.
export const canPublish = (email: string) => mayWriteShopify(email, "publish");

// Central units per barcode, from the live GTech feed. Barcodes not found in the feed map to 0.
export async function centralUnitsByBarcode(barcodes: string[]): Promise<Map<string, number>> {
  const wanted = new Set(barcodes.filter(Boolean));
  const out = new Map<string, number>();
  for (const b of wanted) out.set(b, 0);
  if (!wanted.size) return out;
  const feed = await getStockLookup();
  for (const v of feed.variants) {
    for (const [size, bc] of Object.entries(v.sizes || {})) {
      if (!wanted.has(bc)) continue;
      let units = 0;
      for (const code of CENTRAL_CODES) units += v.loc?.[code]?.sz?.[size] ?? 0;
      out.set(bc, units);
    }
  }
  return out;
}
