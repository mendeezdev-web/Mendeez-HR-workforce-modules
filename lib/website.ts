// The rules of the Website tab: what a category should look like, and where a sold-out product should send people.
// Pure, no I/O. Nothing here changes the store.
import { CATEGORY_ORDER_LEAVE, CATEGORY_ORDER_MIN } from "@/lib/constants";
import type { WebsiteCategory, WebsiteProduct } from "@/lib/types";

/** Product type -> the category pages its sold-out products already go to, with how many each. */
export type Learned = Map<string, Map<string, number>>;

/** "/collections/mens-pants?sold=x" -> "mens-pants". "" when it is not a category page. */
export const collectionOf = (target: string) => target.match(/^(?:https?:\/\/[^/]+)?\/collections\/([^/?#]+)/)?.[1] ?? "";

/** "/products/x" -> "x", lower case. "" when it is not a product page. */
export function productOf(path: string): string {
  const raw = path.match(/^\/products\/([^/?#]+)\/?$/i)?.[1] ?? "";
  try {
    return decodeURIComponent(raw).toLowerCase();
  } catch {
    return raw.toLowerCase();
  }
}

export function learn(links: { type: string; target: string }[]): Learned {
  const out: Learned = new Map();
  for (const { type, target } of links) {
    if (!type || !target) continue;
    const m = out.get(type) ?? new Map<string, number>();
    m.set(target, (m.get(target) ?? 0) + 1);
    out.set(type, m);
  }
  return out;
}

/**
 * The category page for a sold-out product, taken from the links already made for its product type: the only one of
 * those pages the product is itself in, else the page that at least 4 in 5 of them use. "" = a person has to choose.
 * Tried on the 364 links of 31 December 2026: 293 the same, 4 different, 67 left to choose.
 */
export function suggestTarget(type: string, memberOf: string[], learned: Learned): string {
  const seen = [...(learned.get(type) ?? [])].sort((a, b) => b[1] - a[1]);
  if (!seen.length) return "";
  const own = seen.filter(([h]) => memberOf.includes(h));
  if (own.length === 1) return own[0][0];
  const all = seen.reduce((n, [, c]) => n + c, 0);
  return all >= 3 && seen[0][1] / all >= 0.8 ? seen[0][0] : "";
}

/** Whether the daily job may put this category in order: one that is ordered by hand, and has no order of its own. */
export const isOrdered = (c: Pick<WebsiteCategory, "handle" | "manual">) => c.manual && !CATEGORY_ORDER_LEAVE.includes(c.handle);

/** 0 = enough of it, 1 = few sizes or pieces left, 2 = sold out. */
export function stockGroup(p: Pick<WebsiteProduct, "stock" | "sizes">): 0 | 1 | 2 {
  if (p.stock <= 0) return 2;
  const [inStock, all] = p.sizes;
  return (all > 1 ? inStock < Math.min(CATEGORY_ORDER_MIN.sizes, all) : p.stock < CATEGORY_ORDER_MIN.pieces) ? 1 : 0;
}

/**
 * The part of a category people see, and the order the daily job gives it: enough stock first, then few sizes left, then
 * sold out; in each group what sold most online first, then the newest, and factory outlet pieces last.
 *
 * This is the rule of the job on Ata's laptop, worked out from the store on 31 December 2026: the order of 17 categories
 * and New In followed it for 97% of all pairs of products, and the rest had been sold or restocked since the job ran.
 */
export function orderPlan(products: WebsiteProduct[]) {
  const now = products.filter((p) => p.live);
  const next = [...now].sort((a, b) => stockGroup(a) - stockGroup(b) || Number(a.outlet) - Number(b.outlet) || b.sold - a.sold || b.created.localeCompare(a.created));
  const lastInStock = now.findLastIndex((p) => p.stock > 0);
  const move = now.flatMap((p, i) => (p.stock <= 0 && i < lastInStock ? [{ ...p, place: i + 1 }] : []));
  return { now, next, move, hidden: products.length - now.length, changed: next.filter((p, i) => p !== now[i]).length };
}

/** What people do not see keeps its order, behind what they see. */
export function wantedOrder(products: WebsiteProduct[]): string[] {
  return [...orderPlan(products).next, ...products.filter((p) => !p.live)].map((p) => p.id);
}

/** The moves that turn one order into another, done one after the other. Both lists hold the same products. */
export function movesTo(from: string[], to: string[]): { id: string; newPosition: string }[] {
  const list = [...from];
  const moves: { id: string; newPosition: string }[] = [];
  to.forEach((id, i) => {
    if (list[i] === id) return;
    list.splice(list.indexOf(id, i), 1);
    list.splice(i, 0, id);
    moves.push({ id, newPosition: String(i) });
  });
  return moves;
}
