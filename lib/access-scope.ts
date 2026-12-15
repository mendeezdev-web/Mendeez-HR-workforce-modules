// Which outlets a person may see rows for. A screen check (lib/access.ts canOpen) says whether a person may open
// a page; this says which shops' rows that page may return. Pure: no server imports, so it is safe to test.
//
// Rules:
//  - A shop-locked login sees its own shop only.
//  - A regional sales manager sees the shops of their territory (targets config: commission_v2.regional.territories).
//    No territory, or a territory the config does not know, sees nothing (fails closed).
//  - An outlet role without a shop sees nothing.
//  - Everyone else (ASM, finance, senior manager, ...) sees all shops.

import type { Scope, ScopeInput, Territories } from "@/lib/types";

export function shopScope(person: ScopeInput, allShops: string[], territories: Territories | null): Scope {
  if (person.shop) return { all: false, shops: [person.shop] };
  if (person.role === "outlet") return { all: false, shops: [] };
  if (person.role === "regional_manager") {
    if (!person.territory || !territories) return { all: false, shops: [] };
    const area = territories[person.territory];
    const shops = (area?.shops || []).filter((code) => allShops.includes(code));
    return { all: false, shops };
  }
  return { all: true, shops: [...allShops] };
}

/**
 * The wider scope for READING sales figures. A regional manager sees every territory (South and Central), as in the old
 * app, where both regional managers had the ASM's view with a South / Central filter. Saving rows (roster, counts,
 * cash, visits) stays on shopScope: their own territory only. Everyone else gets the same scope as shopScope.
 */
export function salesViewScope(person: ScopeInput, allShops: string[], territories: Territories | null): Scope {
  if (person.role !== "regional_manager" || person.shop || !territories) return shopScope(person, allShops, territories);
  const own = shopScope(person, allShops, territories);
  // fails closed like shopScope: a manager with no known territory of their own does not get the others either
  if (!own.shops.length) return own;
  const every = new Set(Object.values(territories).flatMap((area) => area?.shops || []));
  return { all: false, shops: allShops.filter((code) => every.has(code)) };
}

/** True when a row whose shop is `code` may be shown to this scope. */
export function inScope(scope: Scope, code: string): boolean {
  return scope.all || scope.shops.includes(code);
}
