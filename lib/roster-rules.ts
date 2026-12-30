// Who may change the roster, and when. Pure, so it can be checked on its own. Port of the rules in
// finance-dashboard/api/roster/save.js (Ata 2026-11-16, after the round-8 audit):
//  * since 2026-12-16 only ROSTER_EDITORS (Asher, and Ata on either login) may edit; it was the area manager, a regional manager, head
//    office or an admin;
//  * a regional manager changes only the shops of that territory; the other shops keep what was saved;
//  * the current month locks after the 5th (PKT): from the 6th only head office or an admin can save it;
//    a past month is admin-only; a future month is open;
//  * every save is logged with who, when and what moved (last 400).

import { HEAD_OFFICE_ROLES, LOCK_DAY, ROSTER_EDITORS } from "@/lib/constants";
import type { RosterChange, RosterPowers, ShopPlacement } from "@/lib/types";

/** `admin` is a login with the CEO module (owner, tech master). */
export function rosterPowers(role: string | null | undefined, admin: boolean, email = ""): RosterPowers {
  const r = String(role ?? "");
  const headOffice = admin || HEAD_OFFICE_ROLES.has(r);
  // Only Asher and Ata edit the roster (bug doc tab 68; Ata, 23 Dec 2026). Everyone else who opens the page sees it read-only.
  return { canEdit: ROSTER_EDITORS.has(email.trim().toLowerCase()), headOffice, admin };
}

export function rosterLock(month: string, today: string, powers: RosterPowers): { locked: boolean; why: string } {
  // A roster editor (Asher, Ata) changes any month whenever needed (bug doc tab 68), so no month locks for them.
  if (powers.canEdit) return { locked: false, why: "" };
  const current = today.slice(0, 7);
  if (month > current) return { locked: false, why: "" };
  if (month < current) {
    return powers.admin ? { locked: false, why: "" } : { locked: true, why: "That month is closed. Only an admin can change a past month." };
  }
  if (Number(today.slice(8, 10)) <= LOCK_DAY || powers.headOffice) return { locked: false, why: "" };
  return {
    locked: true,
    why: `This month's roster locked after the ${LOCK_DAY}th. From the ${LOCK_DAY + 1}th a change needs head office, because it changes the target split and the pay.`,
  };
}

/**
 * The month's roster after a save: what was there before with the saved shops laid over it, so a save never drops a
 * shop it did not carry. Returns the person listed at two shops when that happens anywhere in the month.
 */
export function mergeRoster(
  prev: Record<string, ShopPlacement> | null,
  saved: Record<string, ShopPlacement>,
): { ok: true; shops: Record<string, ShopPlacement>; changes: RosterChange[] } | { ok: false; twice: string } {
  const shops = { ...(prev ?? {}), ...saved };
  const where = new Map<string, string>();
  for (const [code, shop] of Object.entries(shops)) {
    for (const person of [...(shop.staff ?? []), ...(shop.manager ? [shop.manager] : [])]) {
      if (where.has(person) && where.get(person) !== code) return { ok: false, twice: person };
      where.set(person, code);
    }
  }
  const changes: RosterChange[] = [];
  for (const [code, now] of Object.entries(saved)) {
    const was = prev?.[code] ?? { manager: null, staff: [] };
    if ((was.manager ?? null) !== (now.manager ?? null)) changes.push({ shop: code, manager_from: was.manager ?? null, manager_to: now.manager ?? null });
    const added = now.staff.filter((x) => !(was.staff ?? []).includes(x));
    const removed = (was.staff ?? []).filter((x) => !now.staff.includes(x));
    if (prev && (added.length || removed.length)) changes.push({ shop: code, added, removed });
  }
  return { ok: true, shops, changes };
}
