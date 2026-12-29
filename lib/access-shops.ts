// Server-side helpers that apply the outlet scope (lib/access-scope.ts) to a signed-in person. They load the regional
// territories from the targets document. If that config cannot be read, the scope is empty (fails closed).
import { CASH_WRITE_ROLES, SHOPS } from "@/lib/constants";
import type { AccessShopsShop, Scope } from "@/lib/types";
import { redirect } from "next/navigation";
import { person, shopScopeOf } from "@/lib/access";

import { inScope } from "@/lib/access-scope";
import { readTerritories } from "@/lib/live/targets-config";

/**
 * `view: true` gives the wider scope for reading sales figures (a regional manager sees both territories, see
 * salesViewScope). Leave it off for anything that saves or changes rows.
 */
export async function scopeFor(email: string, view = false): Promise<Scope> {
  let territories = null;
  try {
    territories = await readTerritories();
  } catch (e) {
    console.warn("[access] territory config read failed:", e instanceof Error ? e.message : "unknown error");
  }
  return shopScopeOf(email, territories, view);
}

/** True when this person may see and change the rows of this shop. */
export async function canSeeShop(email: string, code: string): Promise<boolean> {
  return inScope(await scopeFor(email), code);
}

/** True when this person writes in this shop's cash book: the shop itself, its area or regional manager, or finance. */
export async function mayWriteCash(email: string, code: string): Promise<boolean> {
  const me = person(email);
  if (!me || !me.active) return false;
  if (me.shop) return me.role === "outlet" && me.shop === code;
  return CASH_WRITE_ROLES.has(me.role) && (await canSeeShop(email, code));
}

/** The shops this person may see, in shop order. If there are none, the person is sent to their phone page. */
export async function scopedShopsOrLeave(email: string, view = false): Promise<AccessShopsShop[]> {
  const scope = await scopeFor(email, view);
  const shops = SHOPS.filter((s) => inScope(scope, s.code));
  if (shops.length === 0) redirect("/app");
  return shops;
}

/** The requested shop if it is in the list the person may see, otherwise the first of that list. */
export function pickShop(shops: AccessShopsShop[], requested: string | undefined): AccessShopsShop {
  return shops.find((s) => s.code === String(requested || "")) || shops[0];
}

/**
 * For retail pages that take a shop filter. Head office: the requested shop, or "" for all shops. Anyone with a
 * narrower scope: the requested shop if it is in their scope, else the first shop in it. They never get "all".
 */
export async function retailShop(
  email: string,
  requested: string | undefined,
  view = false,
): Promise<{ code: string; shops: AccessShopsShop[]; seesAll: boolean }> {
  const scope = await scopeFor(email, view);
  const shops = SHOPS.filter((s) => inScope(scope, s.code));
  if (scope.all) {
    const valid = SHOPS.some((s) => s.code === String(requested || ""));
    return { code: valid ? String(requested) : "", shops, seesAll: true };
  }
  if (shops.length === 0) redirect("/app");
  const hit = shops.find((s) => s.code === String(requested || ""));
  return { code: (hit || shops[0]).code, shops, seesAll: false };
}

/** The shop codes this person may see, or undefined when they see every shop (head office). */
export async function scopedCodes(email: string, view = false): Promise<string[] | undefined> {
  const scope = await scopeFor(email, view);
  if (scope.all) return undefined;
  return SHOPS.map((s) => s.code).filter((code) => inScope(scope, code));
}
