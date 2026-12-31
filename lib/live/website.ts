import { CATEGORY_ORDER_DAYS, WEBSITE_MENUS, WEBSITE_NEW_DAYS, WEBSITE_PICKS_KEY, WEBSITE_TTL_S } from "@/lib/constants";
import type { SoldOutLinks, SoldOutRow, WebsiteCategory, WebsiteProduct } from "@/lib/types";
import { shopifyGraph, shopifyQl } from "@/lib/api/shopify";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { getCatalogTriage } from "@/lib/live/catalog-triage";
import { recordConfigChange } from "@/lib/live/config-history";
import { isCeoApprover } from "@/lib/powers";
import { cached } from "@/lib/services/cache";
import { collectionOf, learn, productOf, suggestTarget } from "@/lib/website";

// What the Website tab reads. READ ONLY for Shopify: the category order is changed by lib/live/category-order.ts through the
// write engine, and the links for sold-out products are still made by a job on Ata's laptop.

type Page<T> = { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: T[] };

/** Reads every page of one list. Stops with an error at `max` pages, so a cut list is never shown as a whole one. */
export async function all<T>(read: (after: string | null) => Promise<Page<T> | null | undefined>, max = 40): Promise<T[]> {
  const out: T[] = [];
  let after: string | null = null;
  for (let i = 0; i < max; i++) {
    const page: Page<T> | null | undefined = await read(after);
    if (!page) return out;
    out.push(...page.nodes);
    if (!page.pageInfo.hasNextPage) return out;
    after = page.pageInfo.endCursor;
  }
  throw new Error("Shopify holds more rows than this page reads.");
}

const chunks = <T>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

type MenuItem = { type: string; resourceId: string | null; items?: MenuItem[] };
const flat = (items: MenuItem[]): MenuItem[] => items.flatMap((i) => [i, ...flat(i.items ?? [])]);

/** Every category page in the store's menus, in menu order. */
export const menuCategories = () =>
  cached("website:categories", WEBSITE_TTL_S, async (): Promise<WebsiteCategory[]> => {
    const d = await shopifyGraph<{ menus: { nodes: { handle: string; items: MenuItem[] }[] } }>(
      "{menus(first:50){nodes{handle items{type resourceId items{type resourceId items{type resourceId}}}}}}",
    );
    const ids = [...new Set(WEBSITE_MENUS.flatMap((h) => flat(d.menus.nodes.find((m) => m.handle === h)?.items ?? [])).flatMap((i) => (i.type === "COLLECTION" && i.resourceId ? [i.resourceId] : [])))];
    if (!ids.length) throw new Error("No category was found in the store's menus.");
    const [cols, empty] = await Promise.all([
      shopifyGraph<{ nodes: ({ id: string; handle: string; title: string; sortOrder: string; updatedAt: string; productsCount: { count: number } } | null)[] }>(
        "query($i:[ID!]!){nodes(ids:$i){... on Collection{id handle title sortOrder updatedAt productsCount{count}}}}",
        { i: ids },
      ),
      all(async (after) =>
        (await shopifyGraph<{ products: Page<{ collections: { nodes: { handle: string }[] } }> }>(
          'query($a:String){products(first:50,after:$a,query:"status:active published_status:published inventory_total:<1"){pageInfo{hasNextPage endCursor}nodes{collections(first:60){nodes{handle}}}}}',
          { a: after },
        )).products,
      ),
    ]);
    const showing = new Map<string, number>();
    for (const p of empty) for (const c of p.collections.nodes) showing.set(c.handle, (showing.get(c.handle) ?? 0) + 1);
    return cols.nodes.flatMap((c) => (c?.handle ? [{ id: c.id, handle: c.handle, title: c.title, manual: c.sortOrder === "MANUAL", count: c.productsCount.count, updatedAt: c.updatedAt, showing: showing.get(c.handle) ?? 0 }] : []));
  });

/** Units ordered online in the last finished days, by product number. An answer without one sale is not believed. */
export const soldOnline = () =>
  cached("website:sold-online", WEBSITE_TTL_S, async (): Promise<Record<string, number>> => {
    const rows = await shopifyQl(`FROM sales SHOW quantity_ordered GROUP BY product_id SINCE -${CATEGORY_ORDER_DAYS}d UNTIL -1d ORDER BY quantity_ordered DESC LIMIT 1000`);
    if (!rows?.length) throw new Error("Shopify did not say what sold online.");
    return Object.fromEntries(rows.map((r) => [r.product_id, Number(r.quantity_ordered) || 0]));
  });

type ProductNode = { id: string; handle: string; title: string; totalInventory: number | null; status: string; publishedAt: string | null; createdAt: string; tags: string[]; variants: { nodes: { inventoryQuantity: number | null }[] } };

/** One category's products in the order the store keeps them, read now. Null when there is no such category. */
export async function readCategory(handle: string): Promise<WebsiteProduct[] | null> {
  let found = false;
  const [sold, nodes] = await Promise.all([
    soldOnline(),
    all(async (after) => {
      const d = await shopifyGraph<{ collectionByHandle: { products: Page<ProductNode> } | null }>(
        "query($h:String!,$a:String){collectionByHandle(handle:$h){products(first:100,after:$a){pageInfo{hasNextPage endCursor}nodes{id handle title totalInventory status publishedAt createdAt tags variants(first:50){nodes{inventoryQuantity}}}}}}",
        { h: handle, a: after },
      );
      found ||= d.collectionByHandle !== null;
      return d.collectionByHandle?.products;
    }),
  ]);
  if (!found) return null;
  return nodes.map((p) => ({
    id: p.id,
    handle: p.handle,
    title: p.title,
    stock: p.totalInventory ?? 0,
    live: p.status === "ACTIVE" && p.publishedAt !== null,
    created: p.createdAt,
    sizes: [p.variants.nodes.filter((v) => (v.inventoryQuantity ?? 0) > 0).length, p.variants.nodes.length],
    sold: sold[p.id.split("/").pop()!] ?? 0,
    outlet: p.tags.some((t) => t.toLowerCase() === "factory outlet"),
  }));
}

/** The same for a page, up to 15 minutes old. */
export const categoryProducts = (handle: string) => cached(`website:category:${handle}`, WEBSITE_TTL_S, () => readCategory(handle));

/** The sold-out products without a link, and what the links already in the store say about where each could go. */
const soldOutBase = () =>
  cached("website:sold-out", WEBSITE_TTL_S, async () => {
    const triage = await getCatalogTriage();
    if (!triage) throw new Error("The stock in GTech could not be compared with Shopify.");
    const links = await all(async (after) =>
      (await shopifyGraph<{ urlRedirects: Page<{ path: string; target: string }> }>("query($a:String){urlRedirects(first:250,after:$a){pageInfo{hasNextPage endCursor}nodes{path target}}}", { a: after })).urlRedirects,
    );
    const linked = new Set(links.map((l) => productOf(l.path)).filter(Boolean));
    const made = links.filter((l) => /[?&]sold=/.test(l.target)).map((l) => ({ product: productOf(l.path), target: collectionOf(l.target) })).filter((l) => l.product && l.target);

    // the product type of every product that already has a link, 50 at a time
    const types = new Map<string, string>();
    for (const part of chunks(made, 50)) {
      const d = await shopifyGraph<Record<string, { productType: string } | null>>(`{${part.map((l, i) => `p${i}:productByHandle(handle:${JSON.stringify(l.product)}){productType}`).join(" ")}}`);
      part.forEach((l, i) => types.set(l.product, d[`p${i}`]?.productType ?? ""));
    }
    const learned = learn(made.map((l) => ({ type: types.get(l.product) ?? "", target: l.target })));

    const cutoff = new Date(Date.now() - WEBSITE_NEW_DAYS * 86_400_000).toISOString().slice(0, 10);
    const open = triage.sold_out.filter((p) => !linked.has(p.handle.toLowerCase()));
    const old = open.filter((p) => p.created < cutoff);
    const memberOf = new Map<string, string[]>();
    for (const part of chunks(old, 50)) {
      const d = await shopifyGraph<{ nodes: ({ id: string; collections: { nodes: { handle: string }[] } } | null)[] }>("query($i:[ID!]!){nodes(ids:$i){... on Product{id collections(first:60){nodes{handle}}}}}", { i: part.map((p) => p.id) });
      for (const n of d.nodes) if (n) memberOf.set(n.id, n.collections.nodes.map((c) => c.handle));
    }
    return {
      at: triage.refreshed_at,
      rows: old.map((p) => ({ handle: p.handle, title: p.title, cat: p.cat, created: p.created, target: suggestTarget(p.cat, memberOf.get(p.id) ?? [], learned) })),
      fresh: open.length - old.length,
      linked: triage.sold_out.length - open.length,
      links: made.length,
      targets: [...new Set(made.map((l) => l.target))],
    };
  });

type Picks = Record<string, string>;

export async function soldOutLinks(): Promise<SoldOutLinks> {
  const [base, categories, saved] = await Promise.all([soldOutBase(), menuCategories(), readAppConfigRow<Picks>(WEBSITE_PICKS_KEY)]);
  const picks = saved?.value ?? {};
  const rows = base.rows.map((r): SoldOutRow => (picks[r.handle] ? { ...r, target: picks[r.handle], from: "ata" } : { ...r, from: r.target ? "rule" : "" }));
  // the ones a person has to choose come first
  rows.sort((a, b) => Number(Boolean(a.from)) - Number(Boolean(b.from)) || a.cat.localeCompare(b.cat) || a.title.localeCompare(b.title));
  return { ...base, rows, targets: [...new Set([...base.targets, ...categories.map((c) => c.handle)])].sort() };
}

/** Keeps the category page Ata chose for a sold-out product. Saved in this app only. Returns what went wrong, or "". */
export async function savePick(email: string, product: string, target: string): Promise<string> {
  if (!isCeoApprover(email)) return "Only Ata chooses where a sold-out product goes.";
  const list = await soldOutLinks();
  if (!list.rows.some((r) => r.handle === product)) return "That product is not on the list any more. Nothing was saved.";
  if (!list.targets.includes(target)) return "Choose a category page from the list. Nothing was saved.";
  const row = await readAppConfigRow<Picks>(WEBSITE_PICKS_KEY);
  const before = row?.value ?? {};
  const after = { ...before, [product]: target };
  if (!(await writeAppConfigIf(WEBSITE_PICKS_KEY, after, email, row?.updated_at ?? null))) return "Somebody saved at the same moment. Nothing was saved, try again.";
  await recordConfigChange({ key: WEBSITE_PICKS_KEY, by: email, screen: "Website, sold-out links", before, after });
  return "";
}
