import { CATALOG_STALE_NOTE, TTL } from "@/lib/constants";
import type { BarcodeOwner, CatalogCheck, ImageMedia, ProductByHandle } from "@/lib/types";
import { barcodeClashes } from "@/lib/ecom-desk-rules";
import { shopifyGraph } from "@/lib/api/shopify";
import { cached, invalidate } from "@/lib/services/cache";
import { centralUnitsByBarcode, fillMissingAlt, logPublish, onlineStorePublicationId, setActiveAndPublishOnline } from "@/lib/live/shopify-publish";

// Catalog sorter: publish an ACTIVE product that is on Shopify but not on the Online Store yet.
// The triage file is a snapshot, so every check is repeated live right before a publish.

// The page view. Cached for a few minutes; publishCatalogProduct never reads this and re-checks live.
export async function checkCatalogProduct(handle: string): Promise<CatalogCheck> {
  const h = String(handle || "").trim().slice(0, 200);
  return cached(`catalog:check:${h}`, TTL.stock, () => checkCatalogProductLive(h));
}

// Every Shopify variant that carries one of these barcodes (any product, any status), asked 25 barcodes at a time.
async function barcodeOwners(barcodes: string[]): Promise<BarcodeOwner[]> {
  const unique = [...new Set(barcodes)].filter((b) => /^[A-Za-z0-9._-]+$/.test(b));
  const out: BarcodeOwner[] = [];
  for (let i = 0; i < unique.length; i += 25) {
    const q = unique.slice(i, i + 25).map((b) => `barcode:${b}`).join(" OR ");
    const d = await shopifyGraph<{ productVariants: { nodes: { barcode: string | null; product: { id: string; title: string; status: string } }[] } }>(
      "query($q:String!){productVariants(first:250,query:$q){nodes{barcode product{id title status}}}}",
      { q },
    );
    for (const v of d.productVariants.nodes) if (v.barcode) out.push({ barcode: v.barcode, productId: v.product.id, title: v.product.title, status: v.product.status });
  }
  return out;
}

async function checkCatalogProductLive(handle: string): Promise<CatalogCheck> {
  const h = String(handle || "").trim().slice(0, 200);
  const pid = await onlineStorePublicationId();
  const d = await shopifyGraph<ProductByHandle>(
    "query($h:String!,$pid:ID!){productByHandle(handle:$h){id title status productType updatedAt media(first:20){nodes{id alt mediaContentType}} variants(first:100){nodes{barcode}} publishedOnPublication(publicationId:$pid)}}",
    { h, pid },
  );
  const pr = d.productByHandle;
  if (!pr) {
    return { handle: h, id: null, title: h, product_type: "", status: "not found", images: 0, alt_missing: 0, central_units: 0, published_online: false, updated_at: "", blockers: ["No product with this handle in Shopify"], notes: [], can_publish: false, plan: { set_active: false, publish_online: false, alt_text: null, pictures_to_label: 0 } };
  }
  const images = pr.media.nodes.filter((m) => m.mediaContentType === "IMAGE");
  const barcodes = pr.variants.nodes.map((v) => v.barcode || "").filter(Boolean);
  const central = await centralUnitsByBarcode(barcodes);
  const units = barcodes.reduce((a, b) => a + (central.get(b) || 0), 0);
  const blockers: string[] = [];
  const notes: string[] = [];
  if (pr.status !== "ACTIVE") blockers.push(`The product is ${pr.status}, not ACTIVE in Shopify`);
  if (pr.publishedOnPublication) blockers.push("Already published on the Online Store");
  if (!images.length) blockers.push("No picture yet: add it in Shopify first");
  if (units < 1) blockers.push("No central stock in GTech for this product");
  blockers.push(...barcodeClashes(pr.id, barcodes, await barcodeOwners(barcodes)));
  const noBarcode = pr.variants.nodes.length - barcodes.length;
  if (noBarcode) notes.push(`${noBarcode} size(s) have no barcode in Shopify, so their stock cannot be checked`);
  const altMissing = images.filter((m) => !m.alt).length;
  if (altMissing) notes.push(`${altMissing} picture(s) have no alt text; it is filled in when you publish`);
  const plan = {
    set_active: pr.status !== "ACTIVE",
    publish_online: !pr.publishedOnPublication,
    alt_text: altMissing ? `${pr.title}-MENDEEZ-${pr.productType}` : null,
    pictures_to_label: altMissing,
  };
  return {
    handle: h,
    id: pr.id,
    title: pr.title,
    product_type: pr.productType,
    status: pr.status,
    images: images.length,
    alt_missing: altMissing,
    central_units: units,
    published_online: pr.publishedOnPublication,
    updated_at: pr.updatedAt,
    blockers,
    notes,
    can_publish: blockers.length === 0,
    plan,
  };
}

// Re-checks live, fills alt text, then publishes to the Online Store. Ata only (the action checks that).
// `seen` is the product's last-change time the page showed. If Shopify has a newer one, the person confirmed a
// preview that is no longer true, so nothing is written and the page is refreshed.
export async function publishCatalogProduct(handle: string, by: string, seen: string): Promise<{ title: string }> {
  const h = String(handle || "").trim().slice(0, 200);
  const c = await checkCatalogProductLive(h);
  if (!c.id || !c.can_publish) {
    invalidate(`catalog:check:${h}`);
    throw new Error(c.blockers.join("; ") || "This product cannot be published");
  }
  if (!seen || seen !== c.updated_at) {
    invalidate(`catalog:check:${h}`);
    throw new Error(CATALOG_STALE_NOTE);
  }
  const d = await shopifyGraph<{ product: { media: { nodes: ImageMedia[] } } | null }>(
    "query($id:ID!){product(id:$id){media(first:20){nodes{id alt mediaContentType}}}}",
    { id: c.id },
  );
  const images = (d.product?.media.nodes || []).filter((m) => m.mediaContentType === "IMAGE");
  const alt = await fillMissingAlt(images, c.title, c.product_type);
  if (!alt.ok) throw new Error(alt.error);
  await setActiveAndPublishOnline(c.id, false);
  await logPublish({ kind: "catalog_publish", handle: c.handle, product: c.id, title: c.title, by, central_units: c.central_units });
  return { title: c.title };
}
