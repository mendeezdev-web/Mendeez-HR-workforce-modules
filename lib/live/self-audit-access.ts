// Who may start and type a shop's daily stock count. Server-only.
//
// The shop's own sign-in counts its own shop. Head office (the same people who may change the roster after the 5th:
// the head-office and retail-manager roles, and admins) may also start and type the count for any shop they can see,
// for a day the shop cannot do it itself. Every count records who started and typed it, so a head-office count shows
// that person's name, not the shop's.

import { canOpen, person, shopLock } from "@/lib/access";
import { scopedCodes } from "@/lib/access-shops";
import { rosterPowers } from "@/lib/roster-rules";
import { shopByCode } from "@/lib/shops";

/** The shop `email` may count for, given the shop asked for (a form field or ?shop=). Null when it may not count. */
export async function countShopFor(email: string, asked: string | null | undefined): Promise<string | null> {
  const locked = shopLock(email);
  if (locked) return locked;
  const shop = String(asked ?? "").trim();
  if (!shop || !shopByCode(shop)) return null;
  if (!rosterPowers(person(email)?.role, canOpen(email, "ceo")).headOffice) return null;
  const within = await scopedCodes(email);
  return !within || within.includes(shop) ? shop : null;
}
