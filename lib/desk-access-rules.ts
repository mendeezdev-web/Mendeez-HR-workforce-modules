// Who sees and does what on the Admin and IT desk, as pure rules (no I/O) so the cutover parity test can set them beside the
// live dashboard's viewerFor (finance-dashboard/api/_lib/requests.js). lib/live/admin-desk.ts reads the person, the shop
// lock and the desk owners, and asks these.
import { ADMINS, READERS, SHOPS } from "@/lib/constants";
import type { DeskAccess } from "@/lib/types";

type Place = { code: string; name: string };

/** What a login sees of the request book and where it may raise one. */
export function deskAccessRule(i: { role: string; shop: string; listedOwner: boolean; places: Place[] }): DeskAccess {
  const offices = i.places.filter((p) => !SHOPS.some((s) => s.code === p.code));
  if (i.listedOwner || ADMINS.has(i.role)) return { owner: i.listedOwner, codes: null, ownOnly: false, raisePlaces: i.places };
  if (i.shop) return { owner: false, codes: [i.shop], ownOnly: false, raisePlaces: i.places.filter((p) => p.code === i.shop) };
  if (READERS.has(i.role)) return { owner: false, codes: null, ownOnly: false, raisePlaces: offices };
  return { owner: false, codes: null, ownOnly: true, raisePlaces: offices };
}

/** May change a request from its dialog: an active owner or tech master, or a listed desk owner. */
export function mayActRule(i: { active: boolean; role: string; listedOwner: boolean }): boolean {
  if (i.active && ADMINS.has(i.role)) return true;
  return i.listedOwner;
}
