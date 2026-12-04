// Which outlets a person may see rows for. A screen check (lib/access.ts canOpen) says whether a person may open
// a page; this says which shops' rows that page may return. Pure: no server imports, so it is safe to test.
//
// Rules:
//  - A shop-locked login sees its own shop only.
//  - A regional sales manager sees the shops of their territory (targets config: commission_v2.regional.territories).
//    No territory, or a territory the config does not know, sees nothing (fails closed).
//  - An outlet role without a shop sees nothing.
//  - Everyone else (ASM, finance, senior manager, ...) sees all shops.

export type Territories = Record<string, { label?: string; shops?: string[] }>;

export type ScopeInput = { role: string; shop: string; territory?: string | null };

export type Scope = { all: boolean; shops: string[] };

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

/** True when a row whose shop is `code` may be shown to this scope. */
export function inScope(scope: Scope, code: string): boolean {
  return scope.all || scope.shops.includes(code);
}
