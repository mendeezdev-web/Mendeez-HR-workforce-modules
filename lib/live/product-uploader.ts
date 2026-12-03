import { DbError, dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { shopifyGraph } from "@/lib/api/shopify";
import { invalidatePrefix } from "@/lib/services/cache";
import { askClaudeJson, MENDEEZ_BRAND_GUARDRAILS } from "@/lib/live/claude-check";
import { getStockLookup, type LookupVariant } from "@/lib/live/stock-lookup-feed";
import { centralUnitsByBarcode, fillMissingAlt, logPublish, setActiveAndPublishOnline, uErr, type ImageMedia } from "@/lib/live/shopify-publish";

// Product uploader: check (fixed rules + Shopify clashes + Claude checker), create DRAFTS, and Ata-only publish.
// Nothing is written to Shopify by checkSheet. createDrafts writes DRAFT products only (after a confirm tick).
// publishBatch (Ata only) makes a draft ACTIVE and puts it on the Online Store, only when it has a picture,
// central stock in GTech, and alt text.

export const TEMPLATE_COLUMNS = ["design_code", "colour", "design_name", "product", "product_type", "price", "compare_at_price", "fabric", "factory_stock", "tags", "description"] as const;
export const TEMPLATE_EXAMPLE = ["UW-0001-037", "Navy", "Jacquard Classic", "Boxer Trunks", "Trunks", "1490", "", "Jersey", "no", "underwear, trunks, boxer", ""];

const MAX_ROWS = 40;
const PAGE = 1000;
const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "XXXL", "4XL"];
const NO_OPTION = /^(free|free ?size|one ?size|os|std|standard|-|)$/i;
const BANNED_TEXT = /%\s*off|\boff\b\s*\d+%|\bdiscount|last chance|hurry|limited time|only \d+ left|countdown|\bsale\b/i;
const HTML_ESCAPE: Record<string, string> = { "<": "&lt;", ">": "&gt;", "&": "&amp;" };

export type Rules = { block: string[]; approve: string[]; warn: string[] };
export type ProductStatus = "ready" | "blocked" | "draft" | "live" | "failed";
export type AiCheck = { verdict: "pass" | "fix" | "block" | "unavailable"; reasons: string[]; fix: string; description: string; seo_description: string };
export type UploadProduct = {
  key: string;
  design: string;
  colour: string;
  title: string;
  product_type: string;
  price: number;
  compare_at: number | null;
  tags: string[];
  fabric: string;
  factory: boolean;
  description_in: string;
  sizes: { size: string; barcode: string }[];
  on_hand: number;
  gtech_name: string;
  rules: Rules;
  ai?: AiCheck | null;
  status: ProductStatus;
  shopify_id?: string;
  handle?: string;
  note?: string;
  live_at?: string;
  error?: string;
};
export type Batch = {
  id: number;
  label: string;
  by: string;
  at: string;
  status: "checked" | "drafts" | "live";
  stock_at: string | null;
  products: UploadProduct[];
  drafted_at?: string;
  drafted_by?: string;
  approval?: { by: string; at: string };
};
// Table rows (supabase/migrations/0002_group_c.sql): app_upload_batches, app_upload_products, app_upload_product_sizes.
type BatchRow = {
  id: number;
  label: string;
  by: string;
  at: string;
  status: Batch["status"];
  stock_at: string | null;
  drafted_at: string | null;
  drafted_by: string | null;
  approval_by: string | null;
  approval_at: string | null;
};
type ProductRow = {
  id: number;
  batch_id: number;
  position: number;
  key: string;
  design: string;
  colour: string;
  title: string;
  product_type: string;
  price: number | null;
  compare_at: number | null;
  tags: string[];
  fabric: string;
  factory: boolean;
  description_in: string;
  on_hand: number;
  gtech_name: string;
  rule_block: string[];
  rule_approve: string[];
  rule_warn: string[];
  ai_verdict: AiCheck["verdict"] | null;
  ai_reasons: string[] | null;
  ai_fix: string | null;
  ai_description: string | null;
  ai_seo_description: string | null;
  status: ProductStatus;
  shopify_id: string | null;
  handle: string | null;
  note: string | null;
  live_at: string | null;
  error: string | null;
};
type SizeRow = { product_id: number; position: number; size: string; barcode: string };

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
  const i = SIZE_ORDER.indexOf(z.toUpperCase());
  return i >= 0 ? i : /^\d+$/.test(z) ? 100 + Number(z) : 500;
};

// ---- what the store already uses ----------------------------------------------------------------------------------------------
type StoreMeta = { types: Set<string>; tags: Set<string> };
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
  return { types, tags };
}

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
    rules: { block, approve, warn },
    status: block.length ? "blocked" : "ready",
  };
}

// Titles and barcodes already in Shopify (a repeated title makes a "-1" URL; a repeated barcode makes two listings of one item)
export async function shopifyClashes(p: UploadProduct): Promise<string[]> {
  const out: string[] = [];
  const t = await shopifyGraph<{ products: { nodes: { title: string }[] } }>("query($q:String){products(first:5,query:$q){nodes{title status}}}", { q: 'title:"' + p.title.replace(/"/g, "") + '"' });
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

// ---- the checker (Claude): verdict + drafted description and SEO description -------------------------------------------------
const PRODUCT_RULES = `You check a NEW product before it is created as a draft on mendeez.com (Pakistani menswear). Fixed rules in code have run.
Judge: does the title read right (format "<Design> <Product> - <Colour>", " - FA" = factory stock sold online only), do the type,
tags, fabric and price fit together, is anything odd (a tag that contradicts the type, a price far from similar products, a
colour that is not a colour). Then WRITE:
- description: 2-4 short sentences of plain text for the product page (80-450 characters): what it is, fabric and fit, how it
  feels and when to wear it. Use only facts given; never invent fabric, fit or features. If a description is given, improve
  it lightly and keep its facts.
- seo_description: one sentence, at most 155 characters, for Google, different from the title, with the product words people
  search for in Pakistan.
Rules: flat prices only, never "% off", "sale", "discount", countdowns, "last chance" or "only X left"; no claims about reviews.
Answer "pass" when it is ready, "fix" with exactly what to change in Sufyan's sheet, or "block" when it should not be listed.
Reply with ONE JSON object and nothing else: {"verdict":"pass|fix|block","reasons":["..."],"fix":"...","description":"...","seo_description":"..."}`;

type AiRaw = Partial<Record<keyof AiCheck, unknown>>;
export async function productChecker(p: UploadProduct): Promise<AiCheck> {
  const unavailable = (why: string): AiCheck => ({ verdict: "unavailable", reasons: [why], fix: "", description: "", seo_description: "" });
  const r = await askClaudeJson<AiRaw>(
    PRODUCT_RULES + "\n\n" + MENDEEZ_BRAND_GUARDRAILS,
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
    const page = await dbSelect<T>(table, `${query}&order=${order}&limit=${PAGE}&offset=${out.length}`);
    if (!page.length) return out;
    out.push(...page);
  }
}

function toProduct(r: ProductRow, sizes: SizeRow[]): UploadProduct {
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
    ? await selectAll<SizeRow>("app_upload_product_sizes", `select=*&product_id=in.(${productIds.join(",")})`, "product_id.asc")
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
    products.map((p, position) => ({ ...productValues(p), batch_id: row.id, position })),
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
  for (let i = 0; i < batch.products.length; i++) {
    await dbUpdate<ProductRow>("app_upload_products", `batch_id=${eq(batch.id)}&position=${eq(i)}`, productValues(batch.products[i]));
  }
  invalidateBatchCaches();
}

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
  if (rows.length > MAX_ROWS) return { error: `Up to ${MAX_ROWS} rows at a time. This sheet has ${rows.length}.` };
  const meta = await storeMeta();
  let stock: Awaited<ReturnType<typeof stockMap>>;
  try {
    stock = await stockMap();
  } catch (e) {
    return { error: "GTech stock could not be read, so the sheet cannot be checked yet: " + errText(e) };
  }
  const titles = new Set<string>();
  const products = rows.map((r) => buildProduct(r, meta, stock, titles));

  // Shopify clashes first (cheap), then the Claude checker only for rows that still stand
  const candidates = products.filter((p) => !p.rules.block.length);
  await pool(candidates, 4, async (p) => {
    try {
      p.rules.block.push(...(await shopifyClashes(p)));
    } catch (e) {
      p.rules.warn.push("Could not check Shopify for clashes: " + clean(errText(e), 100));
    }
  });
  await pool(products.filter((p) => !p.rules.block.length), 4, async (p) => {
    p.ai = await productChecker(p);
  });
  for (const p of products) p.status = ready(p) ? "ready" : "blocked";

  const id = await insertBatch({ label: clean(label, 80), by, at: pkt(), status: "checked", stock_at: stock.at, products });
  return { id };
}

// ---- CREATE DRAFTS: only the ready rows; each is written, then the batch records which went in ------------------------------
export async function createDrafts(batchId: number, by: string): Promise<{ ok: number; failed: number } | { error: string }> {
  const batch = await getBatch(batchId);
  if (!batch) return { error: "Batch not found." };
  if (batch.status !== "checked") return { error: `This batch is already ${batch.status}.` };
  let ok = 0;
  let failed = 0;
  for (const p of batch.products) {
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
    let createdId: string | null = null;
    try {
      const withOption = !(p.sizes.length === 1 && NO_OPTION.test(p.sizes[0].size));
      const metafields: { namespace: string; key: string; type: string; value: string }[] = [{ namespace: "my_fields", key: "design_code", type: "single_line_text_field", value: p.design }];
      if (p.fabric) metafields.push({ namespace: "custom", key: "fabric", type: "single_line_text_field", value: p.fabric });
      const desc = p.ai?.description || p.description_in || "";
      const seoDesc = p.ai?.seo_description || "";
      const c = await shopifyGraph<{ productCreate: { product: { id: string; handle: string; variants: { nodes: { id: string }[] } } | null; userErrors: { field?: string[]; message: string }[] } }>(
        "mutation($p:ProductCreateInput!){productCreate(product:$p){product{id handle variants(first:1){nodes{id}}} userErrors{field message}}}",
        {
          p: {
            title: p.title,
            vendor: "MENDEEZ",
            productType: p.product_type,
            tags: p.tags,
            status: "DRAFT",
            descriptionHtml: desc ? "<p>" + desc.replace(/[<>&]/g, (ch) => HTML_ESCAPE[ch] ?? ch) + "</p>" : "",
            seo: { title: clean("Buy " + p.title + " Online in Pakistan from Mendeez", 255), description: clean(seoDesc, 320) },
            metafields,
            ...(withOption ? { productOptions: [{ name: "Size", values: p.sizes.map((x) => ({ name: x.size })) }] } : {}),
          },
        },
      );
      uErr(c.productCreate);
      const prod = c.productCreate.product;
      if (!prod) throw new Error("Shopify did not return the product");
      createdId = prod.id;
      const vin = (x: { barcode: string }) => ({
        price: String(p.price),
        ...(p.compare_at ? { compareAtPrice: String(p.compare_at) } : {}),
        barcode: x.barcode,
        inventoryPolicy: "DENY",
        inventoryItem: { sku: x.barcode, tracked: true },
      });
      if (withOption) {
        const v = await shopifyGraph<{ productVariantsBulkCreate: { userErrors: { field?: string[]; message: string }[] } }>(
          "mutation($id:ID!,$v:[ProductVariantsBulkInput!]!){productVariantsBulkCreate(productId:$id,variants:$v,strategy:REMOVE_STANDALONE_VARIANT){userErrors{field message}}}",
          { id: prod.id, v: p.sizes.map((x) => ({ ...vin(x), optionValues: [{ optionName: "Size", name: x.size }] })) },
        );
        uErr(v.productVariantsBulkCreate);
      } else {
        const v = await shopifyGraph<{ productVariantsBulkUpdate: { userErrors: { field?: string[]; message: string }[] } }>(
          "mutation($id:ID!,$v:[ProductVariantsBulkInput!]!){productVariantsBulkUpdate(productId:$id,variants:$v){userErrors{field message}}}",
          { id: prod.id, v: [{ id: prod.variants.nodes[0].id, ...vin(p.sizes[0]) }] },
        );
        uErr(v.productVariantsBulkUpdate);
      }
      p.shopify_id = prod.id;
      p.handle = prod.handle;
      p.status = "draft";
      ok++;
    } catch (e) {
      p.status = "failed";
      p.error = errText(e);
      failed++;
      // never leave a half-made draft: remove the draft this run just created
      if (createdId) {
        try {
          const del = await shopifyGraph<{ productDelete: { userErrors: { field?: string[]; message: string }[] } }>(
            "mutation($i:ProductDeleteInput!){productDelete(input:$i,synchronous:true){deletedProductId userErrors{field message}}}",
            { i: { id: createdId } },
          );
          uErr(del.productDelete);
          p.error += " (the half-made draft was removed)";
        } catch {
          p.error += ` (the half-made draft could not be removed: delete "${p.title}" in Shopify)`;
        }
      }
    }
  }
  batch.status = "drafts";
  batch.drafted_at = pkt();
  batch.drafted_by = by;
  await saveBatch(batch);
  await logPublish({ kind: "uploader_drafts", batch: batch.id, by, ok, failed });
  return { ok, failed };
}

// ---- PUBLISH (Ata only, checked by the action): each draft needs a picture, central stock and alt text ----------------------
export async function publishBatch(batchId: number, by: string): Promise<{ published: number; left: number } | { error: string }> {
  const batch = await getBatch(batchId);
  if (!batch) return { error: "Batch not found." };
  if (batch.status !== "drafts") return { error: `This batch is ${batch.status}, not waiting for publishing.` };
  const drafts = batch.products.filter((p) => p.status === "draft" && p.shopify_id);
  if (!drafts.length) return { error: "No drafts are left to publish in this batch." };

  let central: Map<string, number>;
  try {
    central = await centralUnitsByBarcode(drafts.flatMap((p) => p.sizes.map((x) => x.barcode)));
  } catch (e) {
    return { error: "GTech central stock could not be read, so nothing was published: " + errText(e) };
  }

  let live = 0;
  for (const p of drafts) {
    try {
      const d = await shopifyGraph<{ product: { status: string; title: string; productType: string; media: { nodes: ImageMedia[] } } | null }>(
        "query($id:ID!){product(id:$id){status title productType media(first:20){nodes{id alt mediaContentType}}}}",
        { id: p.shopify_id },
      );
      const pr = d.product;
      if (!pr) throw new Error("No longer in Shopify");
      const imgs = pr.media.nodes.filter((m) => m.mediaContentType === "IMAGE");
      if (!imgs.length) { p.note = "No picture yet: add it in Shopify, then publish again"; continue; }
      const units = p.sizes.reduce((a, x) => a + (central.get(x.barcode) || 0), 0);
      if (units < 1) { p.note = "No central stock in GTech for these sizes: publish again when the stock is in"; continue; }
      const alt = await fillMissingAlt(imgs, pr.title, pr.productType);
      if (!alt.ok) { p.note = alt.error; continue; }
      await setActiveAndPublishOnline(p.shopify_id!, true);
      p.status = "live";
      p.live_at = pkt();
      p.note = "";
      live++;
      await logPublish({ kind: "uploader_publish", batch: batch.id, product: p.shopify_id, handle: p.handle, title: pr.title, by });
    } catch (e) {
      p.note = errText(e);
    }
  }
  const left = batch.products.filter((p) => p.status === "draft").length;
  batch.status = left ? "drafts" : "live";
  batch.approval = { by, at: pkt() };
  await saveBatch(batch);
  return { published: live, left };
}
