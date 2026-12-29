import { createHash } from "node:crypto";
import { BANNED_TEXT, DRAFTS_TAKEN_NOTE, HTML_ESCAPE, MENDEEZ_BRAND_GUARDRAILS, NO_OPTION, PRODUCT_APPROVAL_SETUP_NOTE, PRODUCT_RULES, PRODUCT_UPLOADER_MAX_ROWS, PRODUCT_UPLOADER_SIZE_ORDER, PUBLISH_TAKEN_NOTE, SHOPIFY_SETUP_NOTE, SHOPIFY_STUCK_MS, SUPABASE_PAGE, TEMPLATE_COLUMNS } from "@/lib/constants";
import type { AiCheck, AiRaw, Batch, BatchRow, DraftInput, DraftView, ImageMedia, LookupVariant, ProductPick, ProductRow, ProductUploaderSizeRow, ShopifyKind, StoreMeta, UploadProduct } from "@/lib/types";
import { DbError, dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { shopifyGraph } from "@/lib/api/shopify";
import { invalidatePrefix } from "@/lib/services/cache";
import { askClaudeJson } from "@/lib/live/claude-check";
import { readAppConfig } from "@/lib/live/app-config";
import { UPLOAD_LESSONS_KEY, lessonsDoc, lessonsForChecker } from "@/lib/upload-lessons";
import { UPLOAD_REJECTIONS_KEY, rejectionOf, rejectionsDoc } from "@/lib/upload-rejections";
import { getStockLookup } from "@/lib/live/stock-lookup-feed";
import { canPublish, centralUnitsByBarcode } from "@/lib/live/shopify-publish";
import { checkWebPhoto } from "@/lib/edit-page";
import { holdsPower, samePerson } from "@/lib/powers";
import { allChecked } from "@/lib/uploader-access";
import { changeDraftPhotos, createDraft, listChanges, publishProduct, uploadPhoto } from "@/lib/live/shopify-write";

// Product uploader: check (fixed rules + Shopify clashes + the AI checker, which runs on Gemini), create DRAFTS, change their
// photos, send them to the product approver (Sufyan), who puts them on the website.
// Nothing is written to Shopify by checkSheet. createDrafts writes DRAFT products only (after a confirm tick).
// publishBatch makes a draft ACTIVE and puts it on the Online Store: only products the approver ticked, unchanged since they
// looked, with a picture, central stock in GTech and alt text. Every write goes through lib/live/shopify-write.ts, which checks the person and keeps the log.

const pkt = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
const clean = (v: unknown, max = 300) => String(v == null ? "" : v).trim().slice(0, max);
const errText = (e: unknown) => clean(e instanceof Error ? e.message : e, 300);

// ---- CSV ----------------------------------------------------------------------------------------------------------------------
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

// ---- stock (live GTech feed, quantities only) ----------------------------------------------------------------------------------
async function stockMap() {
  const feed = await getStockLookup();
  return { at: feed.refreshed_at || null, map: new Map<string, LookupVariant>(feed.variants.map((v) => [v.key.toUpperCase(), v])) };
}
const sizeRank = (z: string) => {
  const i = PRODUCT_UPLOADER_SIZE_ORDER.indexOf(z.toUpperCase());
  return i >= 0 ? i : /^\d+$/.test(z) ? 100 + Number(z) : 500;
};

async function storeMeta(): Promise<StoreMeta> {
  const types = new Set<string>();
  const tags = new Set<string>();
  const t = await shopifyGraph<{ shop: { productTypes: { nodes: string[] } } }>("{shop{productTypes(first:250){nodes}}}").catch(() => null);
  for (const x of t?.shop.productTypes.nodes || []) if (x) types.add(x);
  const g = await shopifyGraph<{ shop: { productTags: { nodes: string[] } } }>("{shop{productTags(first:250){nodes}}}").catch(() => null);
  for (const x of g?.shop.productTags.nodes || []) tags.add(String(x).toLowerCase());
  // the tags on the newest products too (shop.productTags cannot page)
  const r = await shopifyGraph<{ products: { nodes: { tags: string[] }[] } }>("query{products(first:250,sortKey:CREATED_AT,reverse:true){nodes{tags}}}").catch(() => null);
  for (const n of r?.products.nodes || []) for (const x of n.tags || []) tags.add(x.toLowerCase());
  return { types, tags, charts: await sizeCharts().catch(() => null) };
}

/** The size chart each product type uses most, from the newest 1,000 products (the old uploader's rule). */
async function sizeCharts(): Promise<Map<string, string>> {
  type Page = { products: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: { productType: string; sizeChart: { value: string } | null }[] } };
  const used = new Map<string, Map<string, number>>();
  let after: string | null = null;
  for (let page = 0; page < 4; page++) {
    const d: Page = await shopifyGraph<Page>('query($a:String){products(first:250,after:$a,sortKey:CREATED_AT,reverse:true){pageInfo{hasNextPage endCursor} nodes{productType sizeChart:metafield(namespace:"custom",key:"size_chart"){value}}}}', { a: after });
    for (const n of d.products.nodes) {
      if (!n.productType || !n.sizeChart?.value) continue;
      const of = used.get(n.productType) ?? new Map<string, number>();
      used.set(n.productType, of.set(n.sizeChart.value, (of.get(n.sizeChart.value) ?? 0) + 1));
    }
    if (!d.products.pageInfo.hasNextPage) break;
    after = d.products.pageInfo.endCursor;
  }
  return new Map([...used].map(([type, of]) => [type, [...of].sort((a, b) => b[1] - a[1])[0][0]]));
}

const isOneSize = (sizes: string[]) => sizes.length === 1 && NO_OPTION.test(sizes[0]);

// ---- one row -> one product, with the fixed rules --------------------------------------------------------------------------------
export function buildProduct(row: Record<string, string>, meta: StoreMeta, stock: Awaited<ReturnType<typeof stockMap>>, batchTitles: Set<string>): UploadProduct {
  const r = Object.fromEntries(TEMPLATE_COLUMNS.map((k) => [k, clean(row[k], k === "description" ? 2000 : 200)])) as Record<(typeof TEMPLATE_COLUMNS)[number], string>;
  const factory = /^(y|yes|true|1|fa)$/i.test(r.factory_stock);
  const title = [r.design_name, r.product].filter(Boolean).join(" ") + (r.colour ? " - " + r.colour : "") + (factory ? " - FA" : "");
  const price = Number(r.price.replace(/[^0-9.]/g, ""));
  const cmp = r.compare_at_price ? Number(r.compare_at_price.replace(/[^0-9.]/g, "")) : null;
  const tags = r.tags.split(/[,;|]/).map((t) => t.trim()).filter(Boolean);
  const v = stock.map.get((r.design_code + "|" + r.colour).toUpperCase());
  const sizes = v ? Object.entries(v.sizes || {}).sort((a, b) => sizeRank(a[0]) - sizeRank(b[0])) : [];
  const onHand = v ? Object.values(v.loc || {}).reduce((a, l) => a + (l.q || 0), 0) : 0;
  const block: string[] = [];
  const approve: string[] = [];
  const warn: string[] = [];

  if (!r.design_code) block.push("Design code missing");
  if (!r.colour) block.push("Colour missing");
  if (!r.design_name || !r.product) block.push("Design name and product are both needed for the title");
  if (!v) block.push(`GTech has no stock of ${r.design_code || "?"} in ${r.colour || "?"} (check the design code and colour spelling as GTech has it)`);
  if (v && !sizes.length) block.push("GTech lists no sizes or barcodes for it");
  for (const [, bc] of sizes) if (!/^\d{7}$/.test(String(bc))) block.push(`Barcode ${bc} is not a 7-digit GTech barcode`);
  if (!(price > 0)) block.push("Price missing");
  else if (!Number.isInteger(price) || price % 100 !== 90) block.push("Price must be whole rupees ending in 90 (e.g. 1490)");
  if (cmp != null && !Number.isInteger(cmp)) block.push('The "was" price must be whole rupees');
  if (cmp != null && !(cmp > price)) block.push('The "was" price must be above the price');
  if (BANNED_TEXT.test(title) || BANNED_TEXT.test(r.description)) block.push('No "% off", "sale", "discount" or urgency words in the title or description (flat prices only)');
  if (tags.some((t) => /%|\boff\b/i.test(t))) block.push('No "% off" tags');
  if (tags.some((t) => /^b1g1$/i.test(t))) block.push('Buy 1 Get 1 is over: remove the "b1g1" tag');
  if (tags.some((t) => /^b2g1$/i.test(t)) && cmp != null) block.push('"b2g1" does nothing on a product with a "was" price: remove one of them');
  if (tags.some((t) => /sale$/i.test(t)) && cmp == null) block.push('A "... Sale" tag needs a "was" price');
  if (tags.some((t) => /^factory outlet$/i.test(t)) && tags.some((t) => /^new/i.test(t))) block.push('"factory outlet" products are never New In: remove the "new" tag');
  if (batchTitles.has(title.toLowerCase())) block.push("The same title twice in this sheet");
  batchTitles.add(title.toLowerCase());

  if (!r.product_type) block.push("Product type missing");
  else if (!meta.types.has(r.product_type)) {
    const near = [...meta.types].find((t) => t.toLowerCase() === r.product_type.toLowerCase());
    if (near) block.push(`Product type must be spelled "${near}" exactly`);
    else approve.push(`New product type "${r.product_type}" (never used before)`);
  }
  const newTags = tags.filter((t) => !meta.tags.has(t.toLowerCase()));
  if (newTags.length) approve.push("Tags never used before: " + newTags.join(", "));
  if (!r.fabric) warn.push("No fabric");
  if (v && onHand < 1) block.push("No stock on hand in GTech");
  const oneSize = isOneSize(sizes.map(([z]) => z));
  const chart = oneSize ? "" : meta.charts?.get(r.product_type) || "";
  if (sizes.length && !oneSize && r.product_type && !chart) block.push(`No size chart is known for "${r.product_type}": none of the newest products of this type has one. Put the size chart on one ${r.product_type} product in Shopify, then check the sheet again`);

  return {
    key: (r.design_code + "|" + r.colour).toUpperCase(),
    design: r.design_code,
    colour: r.colour,
    title,
    product_type: r.product_type,
    price,
    compare_at: cmp,
    tags,
    fabric: r.fabric,
    factory,
    description_in: r.description,
    sizes: sizes.map(([z, bc]) => ({ size: z, barcode: String(bc) })),
    on_hand: onHand,
    gtech_name: v ? String(v.nm || "") : "",
    size_chart: chart,
    rules: { block, approve, warn },
    status: block.length ? "blocked" : "ready",
  };
}

// Titles and barcodes already in Shopify (a repeated title makes a "-1" URL; a repeated barcode makes two listings of one item)
export async function shopifyClashes(p: UploadProduct): Promise<string[]> {
  const out: string[] = [];
  const t = await shopifyGraph<{ products: { nodes: { title: string }[] } }>("query($q:String){products(first:50,query:$q){nodes{title status}}}", { q: 'title:"' + p.title.replace(/"/g, "") + '"' });
  if ((t.products.nodes || []).some((n) => n.title.toLowerCase() === p.title.toLowerCase())) out.push("A product with this exact title already exists in Shopify");
  if (p.sizes.length) {
    const b = await shopifyGraph<{ productVariants: { nodes: { barcode: string | null; product: { title: string } }[] } }>(
      "query($q:String){productVariants(first:20,query:$q){nodes{barcode product{title}}}}",
      { q: p.sizes.map((x) => "barcode:" + x.barcode).join(" OR ") },
    );
    const hit = (b.productVariants.nodes || []).filter((n) => p.sizes.some((x) => x.barcode === n.barcode));
    if (hit.length) out.push(`Barcode already on "${hit[0].product.title}"${hit.length > 1 ? ` and ${hit.length - 1} more` : ""}`);
  }
  return out;
}

export async function productChecker(p: UploadProduct, lessons: string[] = []): Promise<AiCheck> {
  const unavailable = (why: string): AiCheck => ({ verdict: "unavailable", reasons: [why], fix: "", description: "", seo_description: "" });
  const r = await askClaudeJson<AiRaw>(
    PRODUCT_RULES + "\n\n" + MENDEEZ_BRAND_GUARDRAILS + (lessons.length ? "\nLESSONS THE TEAM HAS LEARNED (follow them)\n" + lessons.join("\n") : ""),
    "Check this product and write its texts.\n\n" +
      JSON.stringify({ title: p.title, product_type: p.product_type, gtech_name: p.gtech_name, colour: p.colour, fabric: p.fabric, factory_stock_online_only: p.factory, price_pkr: p.price, was_price_pkr: p.compare_at, tags: p.tags, sizes: p.sizes.map((x) => x.size), description_given: p.description_in }, null, 1),
  );
  if (!r.ok) return unavailable("The checker could not answer: " + clean(r.error, 160));
  const v = r.value;
  const verdict = v.verdict === "pass" || v.verdict === "fix" || v.verdict === "block" ? v.verdict : "unavailable";
  const list = Array.isArray(v.reasons) ? v.reasons.map((x) => clean(x, 300)).slice(0, 4) : [];
  return { verdict, reasons: list, fix: clean(v.fix, 300), description: clean(v.description, 600), seo_description: clean(v.seo_description, 160) };
}

async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      await fn(items[k]);
    }
  }));
}

// ---- batch store --------------------------------------------------------------------------------------------------------------------
// Reads every row of a table in pages. PostgREST silently caps one response, so a single read could drop rows.
// Paging advances by the rows actually returned, so a lower server cap cannot skip rows either.
async function selectAll<T>(table: string, query: string, order: string): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const page = await dbSelect<T>(table, `${query}&order=${order}&limit=${SUPABASE_PAGE}&offset=${out.length}`);
    if (!page.length) return out;
    out.push(...page);
  }
}

function toProduct(r: ProductRow, sizes: ProductUploaderSizeRow[]): UploadProduct {
  const p: UploadProduct = {
    key: r.key,
    design: r.design,
    colour: r.colour,
    title: r.title,
    product_type: r.product_type,
    // null only when the sheet price was not a number; such a row is always blocked by the fixed rules
    price: r.price as number,
    compare_at: r.compare_at,
    tags: r.tags,
    fabric: r.fabric,
    factory: r.factory,
    description_in: r.description_in,
    sizes: sizes
      .filter((s) => s.product_id === r.id)
      .sort((a, b) => a.position - b.position)
      .map((s) => ({ size: s.size, barcode: s.barcode })),
    on_hand: Number(r.on_hand),
    gtech_name: r.gtech_name,
    size_chart: r.size_chart || "",
    rules: { block: r.rule_block, approve: r.rule_approve, warn: r.rule_warn },
    ai: r.ai_verdict
      ? { verdict: r.ai_verdict, reasons: r.ai_reasons ?? [], fix: r.ai_fix ?? "", description: r.ai_description ?? "", seo_description: r.ai_seo_description ?? "" }
      : null,
    status: r.status,
  };
  if (r.shopify_id != null) p.shopify_id = r.shopify_id;
  if (r.handle != null) p.handle = r.handle;
  if (r.note != null) p.note = r.note;
  if (r.live_at != null) p.live_at = r.live_at;
  if (r.error != null) p.error = r.error;
  return p;
}

function toBatch(b: BatchRow, products: UploadProduct[]): Batch {
  const out: Batch = { id: b.id, label: b.label, by: b.by, at: b.at, status: b.status, stock_at: b.stock_at, products };
  if (b.drafted_at != null) out.drafted_at = b.drafted_at;
  if (b.drafted_by != null) out.drafted_by = b.drafted_by;
  if (b.prepared_by && b.prepared_at) out.prepared = { by: b.prepared_by, at: new Date(Date.parse(b.prepared_at) + 5 * 3600e3).toISOString().slice(0, 16).replace("T", " ") };
  if (b.sent_back) out.sent_back = b.sent_back;
  if (b.approval_by != null && b.approval_at != null) out.approval = { by: b.approval_by, at: b.approval_at };
  return out;
}

// Batches for a PostgREST filter (e.g. `id=eq.3&limit=1`, or `order=id.desc&limit=10`), with their products and sizes.
// Any failed read throws: a page shows an error instead of an empty list.
async function loadBatches(query: string): Promise<Batch[]> {
  const batches = await dbSelect<BatchRow>("app_upload_batches", `select=*&${query}`);
  if (!batches.length) return [];
  const ids = batches.map((b) => b.id).join(",");
  const products = await selectAll<ProductRow>("app_upload_products", `select=*&batch_id=in.(${ids})`, "id.asc");
  const productIds = products.map((p) => p.id);
  const sizes = productIds.length
    ? await selectAll<ProductUploaderSizeRow>("app_upload_product_sizes", `select=*&product_id=in.(${productIds.join(",")})`, "product_id.asc,position.asc")
    : [];
  return batches.map((b) =>
    toBatch(
      b,
      products
        .filter((p) => p.batch_id === b.id)
        .sort((x, y) => x.position - y.position)
        .map((p) => toProduct(p, sizes)),
    ),
  );
}

export async function listBatches(): Promise<Batch[]> {
  return loadBatches("order=id.desc&limit=10");
}
export async function getBatch(id: number): Promise<Batch | null> {
  const [batch] = await loadBatches(`id=${eq(id)}&limit=1`);
  return batch ?? null;
}

function batchValues(batch: Omit<Batch, "id">) {
  return {
    label: batch.label,
    by: batch.by,
    at: batch.at,
    status: batch.status,
    stock_at: batch.stock_at,
    drafted_at: batch.drafted_at ?? null,
    drafted_by: batch.drafted_by ?? null,
    approval_by: batch.approval?.by ?? null,
    approval_at: batch.approval?.at ?? null,
  };
}

function productValues(p: UploadProduct) {
  return {
    key: p.key,
    design: p.design,
    colour: p.colour,
    title: p.title,
    product_type: p.product_type,
    price: p.price,
    compare_at: p.compare_at,
    tags: p.tags,
    fabric: p.fabric,
    factory: p.factory,
    description_in: p.description_in,
    on_hand: p.on_hand,
    gtech_name: p.gtech_name,
    rule_block: p.rules.block,
    rule_approve: p.rules.approve,
    rule_warn: p.rules.warn,
    ai_verdict: p.ai?.verdict ?? null,
    ai_reasons: p.ai?.reasons ?? null,
    ai_fix: p.ai?.fix ?? null,
    ai_description: p.ai?.description ?? null,
    ai_seo_description: p.ai?.seo_description ?? null,
    status: p.status,
    shopify_id: p.shopify_id ?? null,
    handle: p.handle ?? null,
    note: p.note ?? null,
    live_at: p.live_at ?? null,
    error: p.error ?? null,
  };
}

// Writes a new batch with its products and sizes. Returns the new batch id (identity column).
async function insertBatch(batch: Omit<Batch, "id">): Promise<number> {
  const [row] = await dbInsert<BatchRow>("app_upload_batches", [batchValues(batch)]);
  if (!row) throw new DbError("app_upload_batches insert returned no row");
  const products = batch.products;
  const stored = await dbInsert<ProductRow>(
    "app_upload_products",
    products.map((p, position) => ({ ...productValues(p), size_chart: p.size_chart || "", batch_id: row.id, position })),
  );
  const idByPosition = new Map(stored.map((s) => [s.position, s.id]));
  const sizes: { product_id: number; position: number; size: string; barcode: string }[] = [];
  products.forEach((p, i) => {
    const productId = idByPosition.get(i);
    if (productId == null) throw new DbError("app_upload_products insert returned no row for a product");
    p.sizes.forEach((s, j) => sizes.push({ product_id: productId, position: j, size: s.size, barcode: s.barcode }));
  });
  if (sizes.length) await dbInsert("app_upload_product_sizes", sizes);
  invalidateBatchCaches();
  return row.id;
}

// Saves the batch header and every product row (the product rows are updated in place, by batch and sheet position).
async function saveBatch(batch: Batch): Promise<void> {
  await dbUpdate<BatchRow>("app_upload_batches", `id=${eq(batch.id)}`, batchValues(batch));
  for (let i = 0; i < batch.products.length; i++) await saveProduct(batch.id, i, batch.products[i]);
  invalidateBatchCaches();
}
const saveProduct = (batchId: number, position: number, p: UploadProduct) =>
  dbUpdate<ProductRow>("app_upload_products", `batch_id=${eq(batchId)}&position=${eq(position)}`, productValues(p));

// every batch write here follows Shopify draft or publish writes, so the product state cached by the catalog moves too
function invalidateBatchCaches() {
  invalidatePrefix("production:");
  invalidatePrefix("catalog:");
}

const ready = (p: UploadProduct) => !p.rules.block.length && (!p.ai || p.ai.verdict !== "block");

// ---- CHECK: sheet -> checked batch (no Shopify writes) -----------------------------------------------------------------------
export async function checkSheet(text: string, by: string, label: string): Promise<{ id: number } | { error: string }> {
  const rows = parseCsv(text);
  if (!rows.length) return { error: "No rows. Paste the sheet with its header row (the template columns)." };
  if (rows.length > PRODUCT_UPLOADER_MAX_ROWS) return { error: `Up to ${PRODUCT_UPLOADER_MAX_ROWS} rows at a time. This sheet has ${rows.length}.` };
  // before the checks, which take a while: without this column the batch could not be kept
  try {
    await dbSelect("app_upload_products", "select=size_chart&limit=1");
  } catch {
    return { error: PRODUCT_APPROVAL_SETUP_NOTE };
  }
  const meta = await storeMeta();
  if (!meta.charts) return { error: "The size charts could not be read from Shopify, so the sheet cannot be checked yet. Try again." };
  let stock: Awaited<ReturnType<typeof stockMap>>;
  try {
    stock = await stockMap();
  } catch (e) {
    return { error: "GTech stock could not be read, so the sheet cannot be checked yet: " + errText(e) };
  }
  const titles = new Set<string>();
  const products = rows.map((r) => buildProduct(r, meta, stock, titles));

  // Shopify clashes first (cheap), then the AI checker only for rows that still stand
  const candidates = products.filter((p) => !p.rules.block.length);
  await pool(candidates, 4, async (p) => {
    try {
      p.rules.block.push(...(await shopifyClashes(p)));
    } catch (e) {
      p.rules.warn.push("Could not check Shopify for clashes: " + clean(errText(e), 100));
    }
  });
  // lessons the approver has written are added to the checker's rules; a missing document means none
  let lessons: string[] = [];
  try {
    lessons = lessonsForChecker(lessonsDoc(await readAppConfig(UPLOAD_LESSONS_KEY)));
  } catch {
    lessons = [];
  }
  await pool(products.filter((p) => !p.rules.block.length), 4, async (p) => {
    p.ai = await productChecker(p, lessons);
  });
  for (const p of products) p.status = ready(p) ? "ready" : "blocked";

  const id = await insertBatch({ label: clean(label, 80), by, at: pkt(), status: "checked", stock_at: stock.at, products });
  return { id };
}

/** The rejection of a batch, or null. A batch that is rejected is closed: no drafts, no publishing. */
export async function batchRejection(id: number) {
  return rejectionOf(rejectionsDoc(await readAppConfig(UPLOAD_REJECTIONS_KEY)), id);
}
const REJECTED_NOTE = "This batch was rejected by an approver. Fix the sheet and check it again as a new batch.";

// ---- CREATE DRAFTS: only the ready rows; each is written, then the batch records which went in ------------------------------
export async function createDrafts(batchId: number, by: string): Promise<{ ok: number; failed: number } | { error: string }> {
  const batch = await getBatch(batchId);
  if (!batch) return { error: "Batch not found." };
  if (await batchRejection(batch.id)) return { error: REJECTED_NOTE };
  if (batch.status !== "checked") return { error: `This batch is already ${batch.status}.` };
  if (batch.products.some((p) => p.status === "ready" && !p.size_chart && !isOneSize(p.sizes.map((s) => s.size)))) {
    return { error: "This sheet was checked before size charts were looked at. Check it again as a new batch, then create the drafts." };
  }
  // Without the log no draft can be made, and a batch whose drafts were started cannot be started again: look first.
  if (!(await listChanges({ limit: 1 }))) return { error: SHOPIFY_SETUP_NOTE };
  // Take the batch before writing anything to Shopify: only one request can set drafted_at on a checked batch, so a
  // second press (or a second person) is refused here and cannot create the same drafts again. A run that stops half
  // way keeps the mark on purpose: some drafts may already be in Shopify, so the sheet has to be checked again.
  const stamp = pkt();
  const claimed = await dbUpdate<BatchRow>("app_upload_batches", `id=${eq(batch.id)}&status=eq.checked&drafted_at=is.null`, { drafted_at: stamp, drafted_by: by });
  if (!claimed.length) return { error: DRAFTS_TAKEN_NOTE };
  let ok = 0;
  let failed = 0;
  for (const [i, p] of batch.products.entries()) {
    if (p.status !== "ready" || p.shopify_id) continue;
    try {
      const clash = await shopifyClashes(p);
      if (clash.length) { p.status = "blocked"; p.rules.block.push(...clash); continue; }
    } catch (e) {
      p.status = "failed";
      p.error = "Could not re-check Shopify: " + clean(errText(e), 200);
      failed++;
      continue;
    }
    const oneSize = isOneSize(p.sizes.map((s) => s.size));
    const metafields: DraftInput["metafields"] = [{ namespace: "my_fields", key: "design_code", type: "single_line_text_field", value: p.design }];
    if (p.fabric) metafields.push({ namespace: "custom", key: "fabric", type: "single_line_text_field", value: p.fabric });
    const desc = p.ai?.description || p.description_in || "";
    const made = await createDraft(by, {
      batch: batch.id,
      row: p.key,
      draft: {
        title: p.title,
        productType: p.product_type,
        tags: p.tags,
        descriptionHtml: desc ? "<p>" + desc.replace(/[<>&]/g, (ch) => HTML_ESCAPE[ch] ?? ch) + "</p>" : "",
        seo: { title: clean("Buy " + p.title + " Online in Pakistan from Mendeez", 255), description: clean(p.ai?.seo_description || "", 320) },
        metafields,
        ...(p.size_chart ? { sizeChart: p.size_chart } : {}),
        variants: p.sizes.map((x) => ({ size: oneSize ? "" : x.size, barcode: x.barcode, price: p.price, compareAt: p.compare_at })),
      },
    });
    if (made.ok) {
      p.shopify_id = made.target;
      p.handle = String(made.live?.handle || "") || undefined;
      p.status = "draft";
      p.note = made.note;
      ok++;
    } else {
      p.status = "failed";
      p.error = made.error;
      failed++;
    }
    // saved one by one: a run that stops half way still knows which drafts it made
    await saveProduct(batch.id, i, p);
  }
  batch.status = "drafts";
  batch.drafted_at = stamp;
  batch.drafted_by = by;
  await saveBatch(batch);
  return { ok, failed };
}

// ---- PREPARE: the drafts' photos, and sending the batch to the product approver -------------------------------------------

/** The drafts of a batch as they are in Shopify now, by product id. Null when Shopify did not answer. */
export async function draftViews(batch: Batch): Promise<Map<string, DraftView> | null> {
  const ids = batch.products.flatMap((p) => (p.status === "draft" && p.shopify_id ? [p.shopify_id] : []));
  if (!ids.length) return new Map();
  type Node = { id: string; title: string; productType: string; descriptionHtml: string; updatedAt: string; media: { nodes: { id: string; image?: { url: string } | null }[] }; variants: { nodes: { title: string; price: string; compareAtPrice: string | null }[] } } | null;
  try {
    const d = await shopifyGraph<{ nodes: Node[] }>(
      "query($ids:[ID!]!){nodes(ids:$ids){... on Product{id title productType descriptionHtml updatedAt media(first:20){nodes{id ... on MediaImage{image{url}}}} variants(first:50){nodes{title price compareAtPrice}}}}}",
      { ids },
    );
    const rs = (v: string) => `Rs ${Number(v)}`;
    return new Map(
      d.nodes.flatMap((n) =>
        n
          ? [[n.id, {
              title: n.title,
              type: n.productType,
              description: n.descriptionHtml.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim(),
              updated_at: n.updatedAt,
              photos: n.media.nodes.flatMap((m) => (m.image ? [{ id: m.id, url: m.image.url }] : [])),
              prices: [...new Set(n.variants.nodes.map((v) => (v.compareAtPrice ? `${rs(v.price)}, was ${rs(v.compareAtPrice)}` : rs(v.price))))],
              sizes: n.variants.nodes.map((v) => v.title),
            }] as const]
          : [],
      ),
    );
  } catch {
    return null;
  }
}

async function draftAt(batchId: number, position: number): Promise<{ batch: Batch; draft: UploadProduct & { shopify_id: string } } | { error: string }> {
  const batch = await getBatch(batchId);
  const draft = batch?.products[position];
  if (!batch || !draft) return { error: "That product is not in the batch." };
  if (await batchRejection(batch.id)) return { error: REJECTED_NOTE };
  if (draft.status !== "draft" || !draft.shopify_id) return { error: "Photos are changed on drafts only." };
  return { batch, draft: { ...draft, shopify_id: draft.shopify_id } };
}

/** Checks one photo, stores it and puts it on the draft. A failure leaves the draft's photos as they were. */
export async function addDraftPhoto(email: string, input: { batch: number; position: number; contentType: string; bytes: Buffer }): Promise<{ message: string } | { error: string }> {
  const size = checkWebPhoto(input.contentType, input.bytes);
  if ("error" in size) return size;
  const at = await draftAt(input.batch, input.position);
  if ("error" in at) return at;
  const { draft } = at;
  const alt = `${draft.title}-MENDEEZ-${draft.product_type}`;
  const slug = draft.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const file = await uploadPhoto(email, {
    slot: `photo:${draft.shopify_id}`,
    title: draft.title,
    sha: createHash("sha256").update(input.bytes).digest("hex"),
    fileName: `mendeez-${slug}-${pkt().replace(/\D/g, "")}.jpg`,
    alt,
    bytes: input.bytes,
    ...size,
  });
  if (!file.ok) return { error: file.error };
  const put = await changeDraftPhotos(email, { id: draft.shopify_id, title: draft.title, batch: input.batch, add: { file: file.target, alt } });
  return put.ok || put.repeat ? { message: "The photo is on the draft." } : { error: put.error };
}

export async function removeDraftPhoto(email: string, input: { batch: number; position: number; photo: string }): Promise<{ error: string } | null> {
  const at = await draftAt(input.batch, input.position);
  if ("error" in at) return at;
  const done = await changeDraftPhotos(email, { id: at.draft.shopify_id, title: at.draft.title, batch: input.batch, remove: input.photo });
  return done.ok ? null : { error: done.error };
}

/** Sends the drafts of a batch to the product approver. Nothing changes in Shopify. */
export async function sendForApproval(batchId: number, by: string): Promise<{ error: string } | null> {
  const batch = await getBatch(batchId);
  if (!batch) return { error: "Batch not found." };
  if (await batchRejection(batch.id)) return { error: REJECTED_NOTE };
  if (holdsPower(by, "product_approver")) return { error: "The person who approves the products cannot send them too. Somebody else prepares and sends them." };
  const views = await draftViews(batch);
  if (!views) return { error: "The drafts could not be read from Shopify, so nothing was sent. Try again." };
  const bare = batch.products.filter((p) => p.status === "draft" && p.shopify_id && !views.get(p.shopify_id)?.photos.length);
  if (bare.length) return { error: `Add a photo first: ${bare.map((p) => p.title).join(", ")}.` };
  try {
    const sent = await dbUpdate<BatchRow>("app_upload_batches", `id=${eq(batchId)}&status=eq.drafts&prepared_at=is.null`, { prepared_by: by, prepared_at: new Date().toISOString(), sent_back: "" });
    return sent.length ? null : { error: "This batch is already sent, or it has no drafts." };
  } catch {
    return { error: PRODUCT_APPROVAL_SETUP_NOTE };
  }
}

/** The approver gives a batch back with what is wrong. The drafts stay; it can be put right and sent again. */
export async function sendBack(batchId: number, reason: string): Promise<{ error: string } | null> {
  const text = clean(reason.replace(/\s+/g, " "), 400);
  if (text.length < 8) return { error: "Say what is wrong in a full sentence." };
  try {
    const back = await dbUpdate<BatchRow>("app_upload_batches", `id=${eq(batchId)}&status=eq.drafts&prepared_at=not.is.null`, { prepared_by: null, prepared_at: null, sent_back: text });
    return back.length ? null : { error: "This batch is not waiting for approval." };
  } catch {
    return { error: PRODUCT_APPROVAL_SETUP_NOTE };
  }
}

/** Batches the product approver still has to look at, oldest first. Null when they cannot be read (before migration 0026). */
export async function waitingBatches(): Promise<Batch[] | null> {
  try {
    const rejected = rejectionsDoc(await readAppConfig(UPLOAD_REJECTIONS_KEY));
    return (await loadBatches("status=eq.drafts&prepared_at=not.is.null&order=prepared_at.asc&limit=50")).filter((b) => !rejectionOf(rejected, b.id));
  } catch {
    return null;
  }
}

// ---- PUBLISH: the product approver's yes. Each picked draft needs a picture, central stock and alt text ------------------
/**
 * `picks` are the products the approver ticked, each with the last-change time the page showed: a product somebody changed
 * after that is not published. `checks` is what was approved (PRODUCT_CHECKS). What was not ticked stays a draft.
 */
export async function publishBatch(batchId: number, by: string, input: { picks: ProductPick[]; checks: string[] }): Promise<{ published: number; left: number } | { error: string }> {
  if (!canPublish(by)) return { error: "Only Sufyan approves products for the website." };
  if (!allChecked(input.checks)) return { error: "Tick all three: pictures, details and price. Nothing was published." };
  if (!input.picks.length) return { error: "Tick the products that may go on the website. Nothing was published." };
  const first = await getBatch(batchId);
  if (!first) return { error: "Batch not found." };
  if (await batchRejection(first.id)) return { error: REJECTED_NOTE };
  if (first.status !== "drafts") return { error: `This batch is ${first.status}, not waiting for publishing.` };
  if (!first.prepared) return { error: "This batch was not sent for approval yet. Nothing was published." };
  if ([first.prepared.by, first.drafted_by].some((who) => samePerson(who, by))) return { error: "You prepared this batch yourself, so somebody else has to approve it." };

  // Take the batch before anything is written: one press holds it until it is finished, so a second press (or a second
  // person) is refused. A run that died lets go after SHOPIFY_STUCK_MS.
  const free = `(publishing_at.is.null,publishing_at.lt."${new Date(Date.now() - SHOPIFY_STUCK_MS).toISOString()}")`;
  let claimed: BatchRow[];
  try {
    claimed = await dbUpdate<BatchRow>("app_upload_batches", `id=${eq(batchId)}&status=eq.drafts&or=${encodeURIComponent(free)}`, { publishing_at: new Date().toISOString(), publishing_by: by });
  } catch (e) {
    console.error("[uploader] batch not claimed:", errText(e));
    return { error: SHOPIFY_SETUP_NOTE };
  }
  if (!claimed.length) return { error: PUBLISH_TAKEN_NOTE };
  try {
    return await publishClaimed(batchId, by, input);
  } finally {
    await dbUpdate("app_upload_batches", `id=${eq(batchId)}`, { publishing_at: null, publishing_by: null }).catch((e) => console.error("[uploader] batch not let go:", errText(e)));
  }
}

async function publishClaimed(batchId: number, by: string, input: { picks: ProductPick[]; checks: string[] }): Promise<{ published: number; left: number } | { error: string }> {
  // read again now that nobody else can publish it: the first read may be from before another press finished
  const batch = await getBatch(batchId);
  const seen = new Map(input.picks.map((p) => [p.position, p.seen]));
  const drafts = [...(batch?.products.entries() ?? [])].filter(([i, p]) => p.status === "draft" && p.shopify_id && seen.has(i));
  if (!batch || !drafts.length) return { error: "None of the ticked products is a draft any more. Nothing was published." };

  let central: Map<string, number>;
  try {
    central = await centralUnitsByBarcode(drafts.flatMap(([, p]) => p.sizes.map((x) => x.barcode)));
  } catch (e) {
    return { error: "GTech central stock could not be read, so nothing was published: " + errText(e) };
  }

  let live = 0;
  for (const [i, p] of drafts) {
    try {
      p.note = await publishRow(batch.id, p, central, by, seen.get(i)!, input.checks);
      if (p.status === "live") live++;
    } catch (e) {
      p.note = errText(e);
    }
    await saveProduct(batch.id, i, p);
  }
  const left = batch.products.filter((p) => p.status === "draft").length;
  batch.status = left ? "drafts" : "live";
  // the stamp says who put something on the website, so a press that published nothing leaves it as it was
  if (live) batch.approval = { by, at: pkt() };
  await saveBatch(batch);
  return { published: live, left };
}

/** Publishes one draft and marks it live. Returns the note to show on its row: why it stayed a draft, or "". */
async function publishRow(batchId: number, p: UploadProduct, central: Map<string, number>, by: string, seen: string, checks: string[]): Promise<string> {
  const d = await shopifyGraph<{ product: { title: string; media: { nodes: ImageMedia[] } } | null }>(
    "query($id:ID!){product(id:$id){title media(first:20){nodes{id alt mediaContentType}}}}",
    { id: p.shopify_id },
  );
  if (!d.product) return "No longer in Shopify";
  if (!d.product.media.nodes.some((m) => m.mediaContentType === "IMAGE")) return "No picture yet: add one, then approve it again";
  if (p.sizes.reduce((a, x) => a + (central.get(x.barcode) || 0), 0) < 1) return "No central stock in GTech for these sizes: approve it again when the stock is in";
  const done = await publishProduct(by, { id: p.shopify_id!, title: d.product.title, seen, checks, batch: batchId });
  if (!done.ok) return done.error;
  p.status = "live";
  p.live_at = pkt();
  return done.note;
}

/** After an undo in Shopify, the row in the batch says so too: a product taken off the website is a draft again. */
export async function markUndone(change: { kind: ShopifyKind; target: string; batch_id: number | null }): Promise<void> {
  if (!change.batch_id || (change.kind !== "publish" && change.kind !== "draft_create")) return;
  const back = change.kind === "publish" ? { status: "draft", live_at: null, note: "Taken off the website again (undo)" } : { status: "failed", error: "The draft was deleted again (undo)" };
  await dbUpdate("app_upload_products", `batch_id=${eq(change.batch_id)}&shopify_id=${eq(change.target)}`, back);
  if (change.kind === "publish") await dbUpdate("app_upload_batches", `id=${eq(change.batch_id)}&status=eq.live`, { status: "drafts" });
  invalidateBatchCaches();
}
