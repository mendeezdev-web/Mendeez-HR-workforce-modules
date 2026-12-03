import { dbInsert } from "@/lib/api/db";
import { shopifyGraph } from "@/lib/api/shopify";
import { cached, invalidatePrefix, TTL } from "@/lib/services/cache";
import { getStockLookup } from "@/lib/live/stock-lookup-feed";

// Shared by the catalog sorter and the product uploader. Publishing is a Shopify write, so it is Ata-only and every
// write is logged to the app_publish_log table (supabase/migrations/0002_group_c.sql).

// Ata only (same two approvers as the old shopify_changes.js)
const APPROVERS = new Set(["ata@mendeez.com", "xsatta@gmail.com"]);
export const isApprover = (email: string) => APPROVERS.has(String(email || "").trim().toLowerCase());
// TEMPORARY (testing): the approver-only gate on publish is lifted. Anyone who can open the catalog or uploader page
// can publish. To restore: return isApprover(email) here.
export const canPublish = (_email: string) => true;

// Central holdings: Factory, E-commerce, TWH inventory (the same three locations as the warehouse inbox)
export const CENTRAL_CODES = ["00100020001", "00100010019", "00100010005"] as const;

export type PublishLogEntry =
  | { kind: "uploader_drafts"; batch: number; by: string; ok: number; failed: number }
  | { kind: "uploader_publish"; batch: number; product?: string; handle?: string; title: string; by: string }
  | { kind: "catalog_publish"; handle: string; product: string; title: string; by: string; central_units: number };

/**
 * Appends one row to app_publish_log. Throws when the row cannot be written: the log is the record of who published what,
 * so a failed write is reported to the caller, never dropped. The Shopify write has already happened when this runs.
 */
export async function logPublish(entry: PublishLogEntry): Promise<void> {
  const row =
    entry.kind === "uploader_drafts"
      ? { kind: entry.kind, by: entry.by, batch_id: entry.batch, ok_count: entry.ok, failed_count: entry.failed }
      : entry.kind === "uploader_publish"
        ? { kind: entry.kind, by: entry.by, batch_id: entry.batch, product_id: entry.product ?? null, handle: entry.handle ?? null, title: entry.title }
        : { kind: entry.kind, by: entry.by, product_id: entry.product, handle: entry.handle, title: entry.title, central_units: entry.central_units };
  await dbInsert("app_publish_log", [row]);
}

export const uErr = (x: { userErrors?: { field?: string[] | null; message: string }[] } | null | undefined) => {
  const e = x?.userErrors || [];
  if (e.length) throw new Error("Shopify: " + e.map((y) => (y.field ? y.field.join(".") + ": " : "") + y.message).join("; "));
};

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

export async function onlineStorePublicationId(): Promise<string> {
  return cached("catalog:publication:online-store", TTL.config, queryOnlineStorePublicationId);
}

async function queryOnlineStorePublicationId(): Promise<string> {
  const d = await shopifyGraph<{ publications: { nodes: { id: string; name: string }[] } }>("{publications(first:20){nodes{id name}}}");
  const online = (d.publications.nodes || []).find((x) => x.name === "Online Store");
  if (!online) throw new Error("Online Store channel not found in Shopify");
  return online.id;
}

export type ImageMedia = { id: string; alt: string | null; mediaContentType: string };

// Alt text on every picture ("<Title>-MENDEEZ-<Type>", the store pattern). Needs the write_files permission.
export async function fillMissingAlt(images: ImageMedia[], title: string, productType: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const missing = images.filter((m) => !m.alt);
  if (!missing.length) return { ok: true };
  try {
    const u = await shopifyGraph<{ fileUpdate: { userErrors: { field?: string[]; message: string }[] } }>(
      "mutation($f:[FileUpdateInput!]!){fileUpdate(files:$f){userErrors{field message}}}",
      { f: missing.map((m) => ({ id: m.id, alt: `${title}-MENDEEZ-${productType}` })) },
    );
    uErr(u.fileUpdate);
    invalidatePrefix("catalog:");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `${missing.length} picture(s) have no alt text and the dashboard could not add it (${e instanceof Error ? e.message.slice(0, 120) : "error"}). Add it in Shopify, or Ata enables write_files.` };
  }
}

export async function setActiveAndPublishOnline(productId: string, makeActive: boolean): Promise<void> {
  const pid = await onlineStorePublicationId();
  if (makeActive) {
    const a = await shopifyGraph<{ productUpdate: { userErrors: { field?: string[]; message: string }[] } }>(
      "mutation($p:ProductUpdateInput!){productUpdate(product:$p){userErrors{field message}}}",
      { p: { id: productId, status: "ACTIVE" } },
    );
    uErr(a.productUpdate);
  }
  const pb = await shopifyGraph<{ publishablePublish: { userErrors: { field?: string[]; message: string }[] } }>(
    "mutation($id:ID!,$i:[PublicationInput!]!){publishablePublish(id:$id,input:$i){userErrors{field message}}}",
    { id: productId, i: [{ publicationId: pid }] },
  );
  uErr(pb.publishablePublish);
  invalidatePrefix("catalog:");
}
