import { createHash } from "node:crypto";
import { CATEGORY_ORDER_BY, EDIT_PAGE_HANDLE, SHOPIFY_CHANGES_TABLE, SHOPIFY_FILE_WAITS_MS, SHOPIFY_JOB_WAITS_MS, SHOPIFY_KINDS, SHOPIFY_MOVES, SHOPIFY_ORDER_WRITE, SHOPIFY_READ_BACK_WAITS_MS, SHOPIFY_SETUP_NOTE, SHOPIFY_STUCK_MS, TTL_S_1_MIN } from "@/lib/constants";
import type { DraftInput, ShopifyChange, ShopifyChangeLine, ShopifyKind, ShopifyResult, ShopifySnap } from "@/lib/types";
import { canOpen, person } from "@/lib/access";
import { allChecked, canUseUploader } from "@/lib/uploader-access";
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { shopifyGraph, shopifySend } from "@/lib/api/shopify";
import { type LookPhoto, pageHash, photosOnPage, restHash, swapLookPhotos } from "@/lib/edit-page";
import { cached, invalidatePrefix } from "@/lib/services/cache";
import { userMessage } from "@/lib/services/errors";
import { holdsPower, isCeoApprover } from "@/lib/powers";
import { isReadOnlyRole } from "@/lib/session";
import { movesTo } from "@/lib/website";

// THE ONE PLACE THAT CHANGES SHOPIFY. No other file may send a mutation (lib/shopify-write-guard.test.ts).
// Every change goes the same way:
//   1 the person's role is checked, and the app's own Shopify permissions
//   2 a "planned" row is written to app_shopify_changes. Its key stops the same change running twice, and while it is
//     planned nobody else can change the same product. No row, no write.
//   3 the product is read, and kept in the row: that is what an undo goes back to
//   4 the change is written
//   5 the product is read again. What Shopify shows then decides if it worked, not what the write answered.
//   6 the row gets the result: done, or failed with what is live
// An undo is a change like any other, and it is refused when somebody has changed the product since.

type Want = Record<string, unknown>;
type Spec = {
  kind: ShopifyKind;
  key: string;
  target: string;
  title: string;
  batch?: number | null;
  undoOf?: number;
  plan: Record<string, unknown>;
  read: (target: string) => Promise<ShopifySnap>;
  /** Looks at the product as it is now. Returns what it must look like afterwards, or why it may not be changed. */
  want: (before: ShopifySnap) => Want | { refuse: string };
  /** Sends the change. Calls `made` as soon as Shopify gives a new id, so a later failure can still be read back. */
  write: (before: ShopifySnap, want: Want, made: (id: string) => void) => Promise<void>;
};

// ---- who, and with which permissions --------------------------------------------------------------------------------------

/** Who may make each change. The pages hide the buttons with the same rule; this is the check that counts. */
export function mayWriteShopify(email: string, kind: ShopifyKind): boolean {
  if (isReadOnlyRole(email)) return false;
  if (kind === "publish") return holdsPower(email, "product_approver") && canOpen(email, "ecom-ops");
  // the daily job, which runs only while Ata's switch is on; and Ata, who may put a category back
  if (kind === "category_order") return email === CATEGORY_ORDER_BY || isCeoApprover(email);
  if (kind === "page_photos") return canOpen(email, "creative");
  if (kind === "photo_upload") return canOpen(email, "creative") || canUseUploader(email);
  return canUseUploader(email);
}
/** Who may put a change back. Ata may take any product off the website again, although Ata approves none. */
export const mayUndoShopify = (email: string, kind: ShopifyKind) => mayWriteShopify(email, kind) || (kind === "publish" && isCeoApprover(email));

/** The permissions of the app's Shopify key. Kept for a minute only, so a permission given or taken shows at once. */
async function grantedScopes(): Promise<string[]> {
  return cached("shopify:scopes", TTL_S_1_MIN, async () => {
    const d = await shopifyGraph<{ currentAppInstallation: { accessScopes: { handle: string }[] } }>("{currentAppInstallation{accessScopes{handle}}}");
    return d.currentAppInstallation.accessScopes.map((s) => s.handle);
  });
}

/** Why the app's Shopify key may not be used for this change, or "" when it may. */
export function scopeProblem(granted: string[], kind: ShopifyKind): string {
  const orders = granted.filter((s) => SHOPIFY_ORDER_WRITE.test(s));
  if (orders.length) return `Nothing was written: the Shopify key of this app can change orders (${orders.join(", ")}). These pages must not have that. Take it off the key in Shopify, or give this app its own key.`;
  const missing = SHOPIFY_KINDS[kind].scopes.filter((any) => !any.some((s) => granted.includes(s))).map((any) => any[0]);
  return missing.length ? `Nothing was written: the Shopify key of this app is missing the permission ${missing.join(" and ")}. Ata adds it in Shopify admin.` : "";
}

// ---- comparing what was wanted with what is live --------------------------------------------------------------------------

/** JSON with sorted keys: the database gives a saved snapshot back with its keys in another order. */
function canonical(value: unknown): string {
  return JSON.stringify(value ?? null, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
}
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const short = (v: unknown) => {
  const text = typeof v === "string" ? v : canonical(v);
  return text.length > 120 ? `${text.slice(0, 120)}...` : text;
};

/** The names of the fields that are not as wanted. */
const differs = (want: Want, live: ShopifySnap) => Object.keys(want).filter((k) => !same(want[k], live[k]));

function liveText(want: Want, live: ShopifySnap | null): string {
  if (!live) return "Shopify could not be read afterwards, so what is live is not known. Look in Shopify before trying again.";
  if (!live.exists) return "It is not in Shopify.";
  return `Live in Shopify now: ${differs(want, live).map((k) => `${k} is ${short(live[k])}, not ${short(want[k])}`).join("; ")}.`;
}

// ---- the log ----------------------------------------------------------------------------------------------------------------

const rows = (query: string) => dbSelect<ShopifyChange>(SHOPIFY_CHANGES_TABLE, query);
const setRow = (id: number, values: Partial<ShopifyChange>) => dbUpdate<ShopifyChange>(SHOPIFY_CHANGES_TABLE, `id=${eq(id)}`, values);

type Claim = { id: number } | { taken: string; repeat?: boolean };

async function claim(email: string, spec: Spec): Promise<Claim> {
  const row = { key: spec.key, kind: spec.kind, target: spec.target, title: spec.title.slice(0, 300), batch_id: spec.batch ?? null, undo_of: spec.undoOf ?? null, plan: spec.plan, by: email, by_role: person(email)?.role || "" };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const [saved] = await dbInsert<ShopifyChange>(SHOPIFY_CHANGES_TABLE, [row]);
      if (!saved) throw new Error("no row came back");
      return { id: saved.id };
    } catch (e) {
      // 409 = one of the two unique indexes; anything else means the log is not there or not answering
      if (!(e instanceof Error) || !/\(409\)/.test(e.message)) throw e;
    }
    const [busy] = await rows(`select=*&target=${eq(spec.target)}&status=eq.planned&limit=1`);
    if (busy) {
      if (Date.now() - Date.parse(busy.created_at) < SHOPIFY_STUCK_MS) return { taken: "This is being changed right now, by this press or another one. Nothing was started twice. Look again in a minute." };
      await dbUpdate(SHOPIFY_CHANGES_TABLE, `id=${eq(busy.id)}&status=eq.planned`, { status: "failed", error: "The run stopped half way, so its result is not known. A later change took over from it.", finished_at: new Date().toISOString() });
      continue;
    }
    const [done] = await rows(`select=*&key=${eq(spec.key)}&status=eq.done&limit=1`);
    if (!done) continue;
    // the same change was done before. If it is still so in Shopify, this is a second press.
    const live = await spec.read(done.target);
    if (!done.live || !differs(done.live, live).length) return { taken: `This was already done (change ${done.id}). Nothing was written again.`, repeat: true };
    // somebody undid it in Shopify since, so asking again is a new change: the old row lets go of the key
    await setRow(done.id, { key: `${done.key}#${done.id}` });
  }
  return { taken: "Somebody else is changing this at the same moment. Look again in a minute." };
}

const wait = (ms: number) => (ms ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/** Runs one change through the six steps. Never throws: the answer says what happened, in words for the screen. */
async function run(email: string, spec: Spec): Promise<ShopifyResult> {
  const no = (error: string, id: number | null = null): ShopifyResult => ({ ok: false, id, error });
  if (!(spec.undoOf ? mayUndoShopify : mayWriteShopify)(email, spec.kind)) return no("Your login may not make this change in Shopify.");
  try {
    const problem = scopeProblem(await grantedScopes(), spec.kind);
    if (problem) return no(problem);
  } catch {
    return no("Nothing was written: the permissions of the Shopify key could not be checked. Try again.");
  }

  let id: number;
  try {
    const got = await claim(email, spec);
    if ("taken" in got) return { ok: false, id: null, error: got.taken, repeat: got.repeat };
    id = got.id;
  } catch (e) {
    console.error("[shopify-write] not logged, so not written:", e instanceof Error ? e.message : e);
    return no(SHOPIFY_SETUP_NOTE);
  }

  /** Writes the result. The change itself is already decided, so a failure here is told and never hides it. */
  const finish = async (values: Partial<ShopifyChange>): Promise<string> => {
    try {
      await setRow(id, { ...values, finished_at: new Date().toISOString() });
      return "";
    } catch (e) {
      console.error(`[shopify-write] result of change ${id} not logged:`, e instanceof Error ? e.message : e);
      return `The result could not be written to the log: change ${id} still says "planned".`;
    }
  };

  let before: ShopifySnap;
  let want: Want;
  try {
    before = await spec.read(spec.target);
    const answer = spec.want(before);
    if ("refuse" in answer) {
      await finish({ status: "failed", before, error: `Nothing was written. ${answer.refuse}` });
      return no(String(answer.refuse), id);
    }
    want = answer;
    if (!differs(want, before).length) {
      const note = await finish({ status: "skipped", before, live: before, error: "It was already so in Shopify. Nothing was written." });
      return { ok: true, id, target: spec.target, changed: false, live: before, note };
    }
    // no snapshot in the log, no write: without it there is nothing to go back to
    const kept = await setRow(id, { before });
    if (!kept.length) throw new Error("the snapshot was not kept");
  } catch (e) {
    const error = `Nothing was written to Shopify. ${userMessage(e, "The product could not be read, or the log could not keep a copy of it.")}`;
    await finish({ status: "failed", error });
    return no(error, id);
  }

  let target = spec.target;
  let problem = "";
  try {
    await spec.write(before, want, (made) => (target = made));
  } catch (e) {
    problem = userMessage(e, "Shopify did not confirm the change.");
  }
  invalidatePrefix("catalog:");

  let live: ShopifySnap | null = null;
  for (const ms of SHOPIFY_READ_BACK_WAITS_MS) {
    await wait(ms);
    try {
      live = await spec.read(target);
      if (!differs(want, live).length) break;
    } catch {
      live = null;
    }
  }
  if (live && !differs(want, live).length) {
    const note = await finish({ status: "done", target, live, error: problem });
    return { ok: true, id, target, changed: true, live, note };
  }
  const error = `${problem || "Shopify accepted the change but does not show it."} ${liveText(want, live)}`;
  const note = await finish({ status: "failed", target, live, error });
  return { ok: false, id, error: note ? `${error} ${note}` : error };
}

// ---- reading a product -----------------------------------------------------------------------------------------------------

const isGid = (target: string) => target.startsWith("gid://shopify/");
const NOT_THERE: ShopifySnap = { exists: false };

export async function onlineStorePublicationId(): Promise<string> {
  return cached("catalog:publication:online-store", 3_600, async () => {
    const d = await shopifyGraph<{ publications: { nodes: { id: string; name: string }[] } }>("{publications(first:20){nodes{id name}}}");
    const online = (d.publications.nodes || []).find((x) => x.name === "Online Store");
    if (!online) throw new Error("Online Store channel not found in Shopify");
    return online.id;
  });
}

type ProductRead = {
  product: {
    title: string;
    handle: string;
    status: string;
    productType: string;
    descriptionHtml: string;
    tags: string[];
    updatedAt: string;
    media: { nodes: { id: string; alt: string | null; mediaContentType: string }[] };
    variants: { nodes: { title: string; barcode: string | null; price: string; compareAtPrice: string | null }[] };
    sizeChart?: { value: string } | null;
    publishedOnPublication?: boolean;
  } | null;
};
const PRODUCT_FIELDS = "title handle status productType descriptionHtml tags updatedAt media(first:50){nodes{id alt mediaContentType}} variants(first:100){nodes{title barcode price compareAtPrice}} sizeChart:metafield(namespace:\"custom\",key:\"size_chart\"){value}";

/** `online` also asks whether it is on the website, which needs the publications permission: a draft does not ask. */
async function readProduct(target: string, online: boolean): Promise<ShopifySnap> {
  if (!isGid(target)) return NOT_THERE;
  const d = online
    ? await shopifyGraph<ProductRead>(`query($id:ID!,$pid:ID!){product(id:$id){${PRODUCT_FIELDS} publishedOnPublication(publicationId:$pid)}}`, { id: target, pid: await onlineStorePublicationId() })
    : await shopifyGraph<ProductRead>(`query($id:ID!){product(id:$id){${PRODUCT_FIELDS}}}`, { id: target });
  const p = d.product;
  if (!p) return NOT_THERE;
  return {
    exists: true,
    title: p.title,
    handle: p.handle,
    status: p.status,
    product_type: p.productType,
    description: p.descriptionHtml,
    tags: p.tags,
    updated_at: p.updatedAt,
    size_chart: p.sizeChart?.value || "",
    alt_texts: Object.fromEntries(p.media.nodes.filter((m) => m.mediaContentType === "IMAGE").map((m) => [m.id, m.alt || ""])),
    sizes: p.variants.nodes.map((v) => ({ barcode: v.barcode || "", price: Number(v.price), was: v.compareAtPrice == null ? null : Number(v.compareAtPrice) })).sort((a, b) => (a.barcode < b.barcode ? -1 : 1)),
    ...(online ? { on_website: p.publishedOnPublication === true } : {}),
  };
}

// ---- sending a change ------------------------------------------------------------------------------------------------------

type Answer = { userErrors?: { field?: string[] | null; message: string }[] };

/** Sends one mutation. Shopify answers 200 for a refusal too and puts the reason in userErrors: that is an error here. */
async function send<T extends Answer>(name: string, mutation: string, variables: Record<string, unknown>): Promise<T> {
  const d = await shopifySend<Record<string, T>>(mutation, variables);
  const e = d[name]?.userErrors || [];
  if (e.length) throw new Error(`Shopify: ${e.map((y) => (y.field ? `${y.field.join(".")}: ` : "") + y.message).join("; ")}`);
  return d[name];
}

const sendAltTexts = (alts: Record<string, string>) =>
  send("fileUpdate", "mutation($f:[FileUpdateInput!]!){fileUpdate(files:$f){userErrors{field message}}}", { f: Object.entries(alts).map(([id, alt]) => ({ id, alt })) });
const sendStatus = (id: string, status: string) =>
  send("productUpdate", "mutation($p:ProductUpdateInput!){productUpdate(product:$p){userErrors{field message}}}", { p: { id, status } });
const sendOnWebsite = async (id: string, on: boolean) => {
  const input = [{ publicationId: await onlineStorePublicationId() }];
  return on
    ? send("publishablePublish", "mutation($id:ID!,$i:[PublicationInput!]!){publishablePublish(id:$id,input:$i){userErrors{field message}}}", { id, i: input })
    : send("publishableUnpublish", "mutation($id:ID!,$i:[PublicationInput!]!){publishableUnpublish(id:$id,input:$i){userErrors{field message}}}", { id, i: input });
};
const sendDelete = (id: string) =>
  send("productDelete", "mutation($i:ProductDeleteInput!){productDelete(input:$i,synchronous:true){deletedProductId userErrors{field message}}}", { i: { id } });

const changedAlts = (from: ShopifySnap, to: Want) =>
  Object.fromEntries(Object.entries((to.alt_texts || {}) as Record<string, string>).filter(([id, alt]) => ((from.alt_texts || {}) as Record<string, string>)[id] !== alt));

/** Alt text, status and website in one change: what "put on the website" writes, and what its undo writes back. */
async function writeProductState(id: string, from: ShopifySnap, to: Want) {
  const alts = changedAlts(from, to);
  if (Object.keys(alts).length) await sendAltTexts(alts);
  if (to.on_website === false && from.on_website) await sendOnWebsite(id, false);
  if (to.status !== from.status) await sendStatus(id, String(to.status));
  if (to.on_website === true && !from.on_website) await sendOnWebsite(id, true);
}

// ---- the changes ----------------------------------------------------------------------------------------------------------

/**
 * Puts a product on the website: alt text on every picture that has none ("<Title>-MENDEEZ-<Type>", the store's pattern),
 * then ACTIVE, then the Online Store. `seen` is the product's last-change time the person looked at: when Shopify has a
 * newer one nothing is written, because they said yes to something that is no longer there. `checks` is what they approved
 * (PRODUCT_CHECKS): it goes in the log, and without all of it nothing is written.
 */
export async function publishProduct(email: string, input: { id: string; title: string; seen: string; checks: string[]; batch?: number }): Promise<ShopifyResult> {
  if (!allChecked(input.checks)) return { ok: false, id: null, error: "Nothing was written: the pictures, the details and the price must all be approved first." };
  return run(email, {
    kind: "publish",
    key: `publish:${input.id}:${input.seen}`,
    target: input.id,
    title: input.title,
    batch: input.batch,
    plan: { alt_text: "where missing", status: "ACTIVE", on_website: true, seen: input.seen, approved: input.checks },
    read: (t) => readProduct(t, true),
    want: (b) => {
      if (!b.exists) return { refuse: "The product is no longer in Shopify." };
      if (b.updated_at !== input.seen) return { refuse: "The product was changed in Shopify after it was checked. Look at it again." };
      const alts = b.alt_texts as Record<string, string>;
      if (!Object.keys(alts).length) return { refuse: "It has no picture." };
      return { exists: true, status: "ACTIVE", on_website: true, alt_texts: Object.fromEntries(Object.entries(alts).map(([m, alt]) => [m, alt || `${b.title}-MENDEEZ-${b.product_type}`])) };
    },
    write: (b, want) => writeProductState(input.id, b, want),
  });
}

/** Creates one DRAFT product with its sizes. When the sizes fail, the half-made draft is deleted again, as its own change. */
export async function createDraft(email: string, input: { batch: number; row: string; draft: DraftInput }): Promise<ShopifyResult> {
  const { draft } = input;
  const withSizes = draft.variants.some((v) => v.size);
  let made = "";
  const result = await run(email, {
    kind: "draft_create",
    key: `draft_create:${input.batch}:${input.row}`,
    target: `draft:${input.batch}:${input.row}`,
    title: draft.title,
    batch: input.batch,
    plan: draft,
    read: (t) => readProduct(t, false),
    want: () => ({
      exists: true,
      title: draft.title,
      status: "DRAFT",
      product_type: draft.productType,
      size_chart: draft.sizeChart || "",
      sizes: draft.variants.map((v) => ({ barcode: v.barcode, price: v.price, was: v.compareAt })).sort((a, b) => (a.barcode < b.barcode ? -1 : 1)),
    }),
    write: async (_b, _w, tell) => {
      const c = await send<Answer & { product: { id: string; variants: { nodes: { id: string }[] } } | null }>(
        "productCreate",
        "mutation($p:ProductCreateInput!){productCreate(product:$p){product{id handle variants(first:1){nodes{id}}} userErrors{field message}}}",
        {
          p: {
            title: draft.title,
            vendor: "MENDEEZ",
            productType: draft.productType,
            tags: draft.tags,
            status: "DRAFT",
            descriptionHtml: draft.descriptionHtml,
            seo: draft.seo,
            metafields: [...draft.metafields, ...(draft.sizeChart ? [{ namespace: "custom", key: "size_chart", type: "page_reference", value: draft.sizeChart }] : [])],
            ...(withSizes ? { productOptions: [{ name: "Size", values: draft.variants.map((v) => ({ name: v.size })) }] } : {}),
          },
        },
      );
      if (!c.product) throw new Error("Shopify did not return the product");
      made = c.product.id;
      tell(made);
      const variant = (v: DraftInput["variants"][number]) => ({
        price: String(v.price),
        ...(v.compareAt ? { compareAtPrice: String(v.compareAt) } : {}),
        barcode: v.barcode,
        inventoryPolicy: "DENY",
        inventoryItem: { sku: v.barcode, tracked: true },
      });
      if (withSizes) {
        await send(
          "productVariantsBulkCreate",
          "mutation($id:ID!,$v:[ProductVariantsBulkInput!]!){productVariantsBulkCreate(productId:$id,variants:$v,strategy:REMOVE_STANDALONE_VARIANT){userErrors{field message}}}",
          { id: made, v: draft.variants.map((v) => ({ ...variant(v), optionValues: [{ optionName: "Size", name: v.size }] })) },
        );
      } else {
        await send(
          "productVariantsBulkUpdate",
          "mutation($id:ID!,$v:[ProductVariantsBulkInput!]!){productVariantsBulkUpdate(productId:$id,variants:$v){userErrors{field message}}}",
          { id: made, v: [{ id: c.product.variants.nodes[0].id, ...variant(draft.variants[0]) }] },
        );
      }
    },
  });
  if (result.ok || !made) return result;
  const gone = await deleteDraft(email, { id: made, title: draft.title, batch: input.batch });
  return { ...result, error: `${result.error} ${gone.ok ? "The half-made draft was removed." : `The half-made draft could not be removed: delete "${draft.title}" in Shopify.`}` };
}

/** Deletes a product that is still a DRAFT. Anything else is refused. The log keeps what it held; it cannot be undone. */
export function deleteDraft(email: string, input: { id: string; title: string; batch?: number | null; undoOf?: number; same?: ShopifySnap | null }): Promise<ShopifyResult> {
  return run(email, {
    kind: "draft_delete",
    key: `draft_delete:${input.id}`,
    target: input.id,
    title: input.title,
    batch: input.batch,
    undoOf: input.undoOf,
    plan: { exists: false },
    read: (t) => readProduct(t, false),
    want: (b) => (b.exists && b.status !== "DRAFT" ? { refuse: `It is ${b.status} in Shopify, not a draft, so it is not deleted from here.` } : b.exists && input.same && DRAFT_WORK.some((k) => !same(b[k], input.same![k])) ? { refuse: CHANGED_SINCE } : { exists: false }),
    write: async () => void (await sendDelete(input.id)),
  });
}

/** One picture in the store's files. */
async function readFile(target: string): Promise<ShopifySnap> {
  if (!isGid(target)) return NOT_THERE;
  const d = await shopifyGraph<{ node: { fileStatus?: string; image?: { url: string; width: number; height: number } | null } | null }>("query($id:ID!){node(id:$id){... on MediaImage{fileStatus image{url width height}}}}", { id: target });
  if (!d.node?.fileStatus) return NOT_THERE;
  return { exists: true, file: d.node.fileStatus, url: d.node.image?.url || "", width: d.node.image?.width ?? null, height: d.node.image?.height ?? null };
}

export type PhotoFile = { slot: string; title: string; sha: string; fileName: string; alt: string; bytes: Buffer; width: number; height: number };

/**
 * Puts one JPEG in the store's files and waits until Shopify has prepared it. It changes nothing that shows anywhere, so
 * there is no undo. The same picture for the same place again gives back the file that is already there.
 */
export async function uploadPhoto(email: string, input: PhotoFile): Promise<ShopifyResult> {
  const key = `photo:${input.slot}:${input.sha}`;
  const result = await run(email, {
    kind: "photo_upload",
    key,
    target: input.slot,
    title: input.title,
    plan: { file: input.fileName, bytes: input.bytes.length, width: input.width, height: input.height },
    read: readFile,
    want: () => ({ exists: true, file: "READY", width: input.width, height: input.height }),
    write: async (_b, _w, tell) => {
      type Staged = { url: string; resourceUrl: string; parameters: { name: string; value: string }[] };
      const s = await send<Answer & { stagedTargets: Staged[] }>("stagedUploadsCreate", "mutation($i:[StagedUploadInput!]!){stagedUploadsCreate(input:$i){stagedTargets{url resourceUrl parameters{name value}} userErrors{field message}}}", {
        i: [{ filename: input.fileName, mimeType: "image/jpeg", resource: "IMAGE", httpMethod: "POST", fileSize: String(input.bytes.length) }],
      });
      const to = s.stagedTargets?.[0];
      if (!to) throw new Error("Shopify gave no place to send the photo to");
      const form = new FormData();
      for (const p of to.parameters) form.append(p.name, p.value);
      form.append("file", new Blob([new Uint8Array(input.bytes)], { type: "image/jpeg" }), input.fileName);
      const res = await fetch(to.url, { method: "POST", body: form, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`The photo did not arrive at Shopify (${res.status})`);
      const c = await send<Answer & { files: { id: string }[] }>("fileCreate", "mutation($f:[FileCreateInput!]!){fileCreate(files:$f){files{id} userErrors{field message}}}", { f: [{ alt: input.alt, contentType: "IMAGE", originalSource: to.resourceUrl }] });
      const id = c.files?.[0]?.id;
      if (!id) throw new Error("Shopify did not keep the photo");
      tell(id);
      for (const ms of SHOPIFY_FILE_WAITS_MS) {
        const now = await readFile(id);
        if (now.file === "READY" && now.url) return;
        if (now.file === "FAILED") throw new Error("Shopify could not read the photo");
        await wait(ms);
      }
    },
  });
  if (result.ok || !result.repeat) return result;
  try {
    const [had] = await rows(`select=*&key=${eq(key)}&status=eq.done&limit=1`);
    if (had?.live) return { ok: true, id: had.id, target: had.target, changed: false, live: had.live, note: "" };
  } catch {
    // the answer below stands
  }
  return result;
}

/** The page /pages/the-edit as it is now, with its whole HTML. */
export async function readEditPage(): Promise<ShopifySnap> {
  const d = await shopifyGraph<{ pages: { nodes: { id: string; title: string; handle: string; isPublished: boolean; body: string }[] } }>("query($q:String!){pages(first:5,query:$q){nodes{id title handle isPublished body}}}", { q: `handle:${EDIT_PAGE_HANDLE}` });
  const p = d.pages.nodes.find((x) => x.handle === EDIT_PAGE_HANDLE);
  if (!p) return NOT_THERE;
  return { exists: true, id: p.id, title: p.title, handle: p.handle, published: p.isPublished, body: p.body, photos: photosOnPage(p.body), rest: restHash(p.body) };
}
const EDIT_TARGET = `page:${EDIT_PAGE_HANDLE}`;
/** What must be right on the page after a change. The body itself is not in it: an SEO app rewrites its own part of it. */
const pageWant = (page: ShopifySnap, body: string): Want => ({ exists: true, id: page.id, title: page.title, handle: page.handle, published: page.published, photos: photosOnPage(body), rest: restHash(body) });
const sendPageBody = (id: unknown, body: string) => send("pageUpdate", "mutation($id:ID!,$p:PageUpdateInput!){pageUpdate(id:$id,page:$p){page{id} userErrors{field message}}}", { id, p: { body } });

/**
 * Swaps the photos of the looks on The Edit page and leaves the rest of the page as it is. `known` is the page as this app
 * last saw it (pageHash): when it is anything else, somebody or some other job is changing the page too, and nothing is written.
 */
export async function putPhotosOnEditPage(email: string, input: { photos: LookPhoto[]; must?: number; known: string }): Promise<{ ok: true; id: number | null; changed: boolean; looks: number[]; note: string } | { ok: false; error: string }> {
  let looks: number[] = [];
  let body = "";
  const list = [...input.photos].sort((a, b) => a.look - b.look);
  const result = await run(email, {
    kind: "page_photos",
    key: `${EDIT_TARGET}:${createHash("sha256").update(JSON.stringify(list)).digest("hex").slice(0, 24)}`,
    target: EDIT_TARGET,
    title: "The Edit page",
    plan: { photos: list },
    read: () => readEditPage(),
    want: (b) => {
      if (!b.exists) return { refuse: "The page /pages/the-edit was not found in Shopify." };
      if (pageHash(String(b.body)) !== input.known) return { refuse: "The page was changed outside this app, so it was left alone. Check that the hourly job on the old laptop is off. Then Ata opens The Edit photos and takes the page as it is now." };
      const next = swapLookPhotos(String(b.body), input.photos, input.must);
      if ("error" in next) return { refuse: next.error };
      if (restHash(next.body) !== b.rest) return { refuse: "The new page would differ in more than its photos, so it was not written." };
      looks = next.changed;
      body = next.body;
      return pageWant(b, body);
    },
    write: async (b) => void (await sendPageBody(b.id, body)),
  });
  if (result.ok) return { ok: true, id: result.id, changed: result.changed, looks, note: result.note };
  return result.repeat ? { ok: true, id: null, changed: false, looks: [], note: "" } : { ok: false, error: result.error };
}

type Alts = Record<string, string>;
/** Puts pictures from the store's files on a product, and takes others off it. They stay in the store's files. */
async function writeDraftPhotos(product: string, from: Alts, to: Alts) {
  const f = [
    ...Object.keys(to).filter((id) => !(id in from)).map((id) => ({ id, referencesToAdd: [product] })),
    ...Object.keys(from).filter((id) => !(id in to)).map((id) => ({ id, referencesToRemove: [product] })),
  ];
  await send("fileUpdate", "mutation($f:[FileUpdateInput!]!){fileUpdate(files:$f){userErrors{field message}}}", { f });
}

/** Adds one stored picture to a DRAFT, or takes one off it. A product on the website is never changed from here. */
export function changeDraftPhotos(email: string, input: { id: string; title: string; batch: number; add?: { file: string; alt: string }; remove?: string }): Promise<ShopifyResult> {
  return run(email, {
    kind: "draft_photos",
    key: `draft_photos:${input.id}:${input.add ? `+${input.add.file}` : `-${input.remove}`}`,
    target: input.id,
    title: input.title,
    batch: input.batch,
    plan: { add: input.add?.file ?? null, remove: input.remove ?? null },
    read: (t) => readProduct(t, false),
    want: (b) => {
      if (!b.exists) return { refuse: "The product is no longer in Shopify." };
      if (b.status !== "DRAFT") return { refuse: `It is ${b.status} in Shopify, not a draft, so its photos are not changed from here.` };
      const alts = { ...(b.alt_texts as Alts) };
      if (input.add) alts[input.add.file] ??= input.add.alt;
      if (input.remove) delete alts[input.remove];
      return { exists: true, status: "DRAFT", alt_texts: alts };
    },
    write: (b, want) => writeDraftPhotos(input.id, b.alt_texts as Alts, want.alt_texts as Alts),
  });
}

/** A category and the numbers of its products, in the order the store keeps them. */
async function readCategoryOrder(target: string): Promise<ShopifySnap> {
  type Read = { collection: { title: string; sortOrder: string; products: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: { id: string }[] } } | null };
  const order: string[] = [];
  let after: string | null = null;
  for (;;) {
    const c: Read["collection"] = (await shopifyGraph<Read>("query($id:ID!,$a:String){collection(id:$id){title sortOrder products(first:250,after:$a){pageInfo{hasNextPage endCursor}nodes{id}}}}", { id: target, a: after })).collection;
    if (!c) return NOT_THERE;
    order.push(...c.products.nodes.map((p) => p.id.split("/").pop()!));
    if (!c.products.pageInfo.hasNextPage) return { exists: true, title: c.title, sort_order: c.sortOrder, order };
    after = c.products.pageInfo.endCursor;
  }
}

async function sendCategoryOrder(id: string, from: string[], to: string[]) {
  const moves = movesTo(from, to).map((m) => ({ ...m, id: `gid://shopify/Product/${m.id}` }));
  for (let i = 0; i < moves.length; i += SHOPIFY_MOVES) {
    const d = await send<Answer & { job: { id: string; done: boolean } | null }>("collectionReorderProducts", "mutation($id:ID!,$m:[MoveInput!]!){collectionReorderProducts(id:$id,moves:$m){job{id done} userErrors{field message}}}", { id, m: moves.slice(i, i + SHOPIFY_MOVES) });
    // the next moves count on these being done
    let done = d.job?.done ?? true;
    for (const ms of SHOPIFY_JOB_WAITS_MS) {
      if (done) break;
      await wait(ms);
      done = (await shopifyGraph<{ job: { done: boolean } | null }>("query($id:ID!){job(id:$id){done}}", { id: d.job!.id })).job?.done ?? true;
    }
    if (!done) throw new Error("Shopify is still moving the products");
  }
}

/** Puts the products of one category in `order` (product numbers). The category must hold exactly these products. */
export function reorderCategory(email: string, input: { id: string; title: string; order: string[] }): Promise<ShopifyResult> {
  return run(email, {
    kind: "category_order",
    key: `category_order:${input.id}:${createHash("sha256").update(input.order.join()).digest("hex").slice(0, 24)}`,
    target: input.id,
    title: input.title,
    plan: { products: input.order.length },
    read: readCategoryOrder,
    want: (b) => {
      if (!b.exists) return { refuse: "The category is no longer in Shopify." };
      if (b.sort_order !== "MANUAL") return { refuse: "Shopify orders this category by itself, so it was left alone." };
      if (!same([...(b.order as string[])].sort(), [...input.order].sort())) return { refuse: "Products came into the category or left it while it was read. The next run takes it again." };
      return { exists: true, sort_order: "MANUAL", order: input.order };
    },
    write: (b) => sendCategoryOrder(input.id, b.order as string[], input.order),
  });
}

// ---- undo --------------------------------------------------------------------------------------------------------------------

/** What people work on in a draft. Shopify moves the last-change time by itself too, so that is not looked at. */
const DRAFT_WORK = ["title", "description", "product_type", "tags", "alt_texts", "sizes"];
const CHANGED_SINCE = "It was changed in Shopify after this change, so it is not put back: that would lose the newer work. Change it by hand in Shopify.";

export async function findChange(id: number): Promise<ShopifyChange | null> {
  const [row] = await rows(`select=*&id=${eq(id)}&limit=1`);
  return row ?? null;
}

export const canUndo = (c: Pick<ShopifyChange, "status" | "kind" | "undo_of">) => c.status === "done" && c.undo_of == null && SHOPIFY_KINDS[c.kind]?.undo === true;

/** Puts one finished change back to what Shopify had before it. */
export async function undoChange(email: string, id: number): Promise<ShopifyResult> {
  let row: ShopifyChange | null;
  try {
    row = await findChange(id);
  } catch {
    return { ok: false, id: null, error: "The log could not be read, so nothing was undone." };
  }
  if (!row) return { ok: false, id: null, error: "That change is not in the log." };
  if (!canUndo(row) || !row.before || !row.live) return { ok: false, id: null, error: row.status === "undone" ? "That change is already undone." : "That change cannot be undone from here." };
  const { before, live, target } = row;

  let result: ShopifyResult;
  if (row.kind === "draft_create") result = await deleteDraft(email, { id: target, title: row.title, batch: row.batch_id, undoOf: id, same: live });
  else if (row.kind === "page_photos") {
    const old = String(before.body);
    result = await run(email, {
      kind: "page_photos",
      key: `undo:${id}`,
      target,
      title: row.title,
      undoOf: id,
      plan: { photos: before.photos },
      read: () => readEditPage(),
      want: (now) => (now.exists && [live, before].some((s) => pageHash(String(now.body)) === pageHash(String(s.body))) ? pageWant(now, old) : { refuse: CHANGED_SINCE }),
      write: async (now) => void (await sendPageBody(now.id, old)),
    });
  } else if (row.kind === "category_order") {
    const old = before.order as string[];
    result = await run(email, {
      kind: "category_order",
      key: `undo:${id}`,
      target,
      title: row.title,
      undoOf: id,
      plan: { products: old.length },
      read: readCategoryOrder,
      want: (now) => (now.sort_order === "MANUAL" && [live, before].some((s) => same(now.order, s.order)) ? { exists: true, sort_order: "MANUAL", order: old } : { refuse: CHANGED_SINCE }),
      write: (now) => sendCategoryOrder(target, now.order as string[], old),
    });
  } else if (row.kind === "draft_photos") {
    const back = { exists: true, status: "DRAFT", alt_texts: before.alt_texts };
    result = await run(email, {
      kind: "draft_photos",
      key: `undo:${id}`,
      target,
      title: row.title,
      batch: row.batch_id,
      undoOf: id,
      plan: back,
      read: (t) => readProduct(t, false),
      want: (now) => (now.status !== "DRAFT" || !(same(now.alt_texts, live.alt_texts) || same(now.alt_texts, before.alt_texts)) ? { refuse: CHANGED_SINCE } : back),
      write: (now) => writeDraftPhotos(target, now.alt_texts as Alts, before.alt_texts as Alts),
    });
  } else {
    const fields = ["exists", "status", "on_website", "alt_texts"];
    const back = Object.fromEntries(fields.map((k) => [k, before[k]]));
    result = await run(email, {
      kind: row.kind,
      key: `undo:${id}`,
      target,
      title: row.title,
      batch: row.batch_id,
      undoOf: id,
      plan: back,
      read: (t) => readProduct(t, true),
      // a field already back to what it was is left over from an undo that stopped half way
      want: (now) => (fields.some((k) => !same(now[k], live[k]) && !same(now[k], before[k])) ? { refuse: CHANGED_SINCE } : back),
      write: (now, want) => writeProductState(target, now, want),
    });
  }
  if (!result.ok) return result;
  try {
    await setRow(id, { status: "undone" });
  } catch {
    return { ...result, note: `It was undone in Shopify, but change ${id} still says "done" in the log.` };
  }
  return result;
}

/** The newest changes for the screens, without the copies of what was changed (a page is large). Null when the log cannot be read (for one, before migration 0025). */
export async function listChanges(filter: { batch?: number; kinds?: ShopifyKind[]; without?: ShopifyKind; limit?: number } = {}): Promise<ShopifyChangeLine[] | null> {
  const where = `${filter.batch ? `&batch_id=${eq(filter.batch)}` : ""}${filter.kinds ? `&kind=in.(${filter.kinds.join(",")})` : ""}${filter.without ? `&kind=neq.${filter.without}` : ""}`;
  try {
    return await dbSelect<ShopifyChangeLine>(SHOPIFY_CHANGES_TABLE, `select=id,key,kind,target,title,batch_id,undo_of,status,plan,error,by,by_role,created_at,finished_at${where}&order=id.desc&limit=${filter.limit ?? 20}`);
  } catch {
    return null;
  }
}
