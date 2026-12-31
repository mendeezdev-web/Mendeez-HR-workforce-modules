// The rules of the Website tab: what a category should look like, and where a sold-out product should send people.
// Pure, no I/O. Nothing here changes the store.
import type { WebsiteProduct } from "@/lib/types";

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

/** The part of a category people see, and the same with sold-out products last. Nothing else moves. */
export function orderPlan(products: WebsiteProduct[]) {
  const now = products.filter((p) => p.live);
  const inStock = now.filter((p) => p.stock > 0);
  const soldOut = now.filter((p) => p.stock <= 0);
  const lastInStock = now.findLastIndex((p) => p.stock > 0);
  const move = now.flatMap((p, i) => (p.stock <= 0 && i < lastInStock ? [{ ...p, place: i + 1 }] : []));
  return { now, next: [...inStock, ...soldOut], move, hidden: products.length - now.length };
}
