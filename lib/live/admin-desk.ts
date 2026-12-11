// The Admin and IT desk: the shop request book (app_shop_requests, the same book as Retail > Shop requests) seen from
// the desk. Port of the legacy admin-desk board. Who sees and does what, as the legacy app decided it on the server
// (api/_lib/requests.js):
//   desk owners (app_config requests_config.owners)              act on any request, raise for any location
//   admins (owner, techmaster)                                   see the whole book, raise for any location, and
//                                                                 act on a request from its dialog
//   head office readers, area and regional managers, finance      see the whole book, raise for an office
//   a shop login                                                  its own shop's requests, raises for its own shop
//   everyone else                                                 raises for Head office / Warehouse / E-commerce and
//                                                                 follows the requests they raised
import { ADMINS, READERS, SHOPS } from "@/lib/constants";
import type { DeskAccess } from "@/lib/types";
import { person, shopLock } from "@/lib/access";
import { readAppConfig } from "@/lib/live/app-config";
import { requestPlaces } from "@/lib/live/retail-requests";

export async function deskOwners(fresh = false): Promise<string[]> {
  const cfg = await readAppConfig<{ owners?: string[] }>("requests_config", fresh ? { fresh: true } : undefined);
  return (cfg?.owners || []).map((o) => String(o).toLowerCase());
}

/**
 * True when this login may change a request from the request dialog (components/request-dialog.tsx): a listed desk
 * owner, or an active owner or tech master. The older "Act on a request" form stays with the listed desk owners.
 */
export async function canActOnRequests(email: string, opts: { fresh?: boolean } = {}): Promise<boolean> {
  const me = person(email);
  if (me && me.active && ADMINS.has(me.role)) return true;
  return (await deskOwners(opts.fresh)).includes(email.toLowerCase());
}

export async function deskAccess(email: string, opts: { fresh?: boolean } = {}): Promise<DeskAccess> {
  const me = person(email);
  const role = me?.role || "";
  const shop = shopLock(email);
  const places = requestPlaces().map((p) => ({ code: p.code, name: p.name }));
  const offices = places.filter((p) => !SHOPS.some((s) => s.code === p.code));
  // acting on a request is for the listed desk owners only (lib/actions/requests.ts checks the same list)
  const owner = (await deskOwners(opts.fresh)).includes(email.toLowerCase());
  if (owner || ADMINS.has(role)) return { owner, codes: null, ownOnly: false, raisePlaces: places };
  if (shop) return { owner: false, codes: [shop], ownOnly: false, raisePlaces: places.filter((p) => p.code === shop) };
  if (READERS.has(role)) return { owner: false, codes: null, ownOnly: false, raisePlaces: offices };
  return { owner: false, codes: null, ownOnly: true, raisePlaces: offices };
}
