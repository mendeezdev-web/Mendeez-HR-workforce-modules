// The saved roster (app_roster_months) placed over a month's targets document. Pure, so it can be tested.

export type RosterShop = { manager?: string | null; staff?: unknown[] };
export type PlacedStaff = { code: string; name?: string; t100?: number };
export type PlacedStore = { code: string; name: string; target?: number; staff?: PlacedStaff[] };

function code(value: unknown) {
  return String(value ?? "").trim().slice(0, 40);
}

/**
 * The month's stores with the roster placed over the targets document's staff lists, the same rule the commission
 * feed uses: a shop on the roster takes its listed salespeople (the starred manager is not a seller) and the shop
 * target is split equally over them. A shop the roster does not list keeps its targets staff. Names come from the
 * targets document where the person is listed anywhere in it; otherwise they are left blank for GTech's name.
 */
export function placeRoster<S extends PlacedStore>(stores: S[], rosterShops: Record<string, RosterShop> | null | undefined): S[] {
  if (!rosterShops || typeof rosterShops !== "object") return stores;
  const known = new Map<string, string>();
  for (const store of stores) for (const person of store.staff || []) if (person.code && person.name) known.set(person.code, person.name);
  return stores.map((store) => {
    const row = rosterShops[store.code];
    if (!row || !Array.isArray(row.staff)) return store;
    const manager = code(row.manager);
    const sellers = [...new Set(row.staff.map(code))].filter((c) => c && c !== manager);
    const total = Number(store.target) || 0;
    const per = sellers.length > 0 && total > 0 ? Math.round(total / sellers.length) : 0;
    return { ...store, staff: sellers.map((c) => ({ code: c, name: known.get(c) || "", t100: per })) };
  });
}

/** The latest saved roster month before `month`, or "" when there is none. */
export function latestSavedBefore(saved: Record<string, unknown>, month: string): string {
  let best = "";
  for (const [key, doc] of Object.entries(saved)) {
    if (/^\d{4}-\d{2}$/.test(key) && key < month && key > best && doc && typeof doc === "object" && (doc as { shops?: unknown }).shops) best = key;
  }
  return best;
}
