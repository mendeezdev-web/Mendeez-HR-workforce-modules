// Who may change the roster, and when. Pure, so it can be checked on its own. Port of the rules in
// finance-dashboard/api/roster/save.js (Ata 2026-11-16, after the round-8 audit):
//  * the area manager, a regional manager, head office or an admin may edit;
//  * a regional manager changes only the shops of that territory; the other shops keep what was saved;
//  * the current month locks after the 5th (PKT): from the 6th only head office or an admin can save it;
//    a past month is admin-only; a future month is open;
//  * every save is logged with who, when and what moved (last 400).

export const LOCK_DAY = 5;

/** Roles that may edit the roster. Head office and admins are added by `rosterPowers`. */
const EDIT_ROLES = new Set(["area_manager", "regional_manager", "retail", "head_read"]);
/** Head office: the old app's department 'all' (Asher, Ata). Here the head-office read role and the retail manager. */
const HEAD_OFFICE_ROLES = new Set(["head_read", "retail"]);

export type RosterPowers = { canEdit: boolean; headOffice: boolean; admin: boolean };

/** `admin` is a login with the CEO module (owner, tech master). */
export function rosterPowers(role: string | null | undefined, admin: boolean): RosterPowers {
  const r = String(role ?? "");
  const headOffice = admin || HEAD_OFFICE_ROLES.has(r);
  return { canEdit: headOffice || EDIT_ROLES.has(r), headOffice, admin };
}

export function rosterLock(month: string, today: string, powers: RosterPowers): { locked: boolean; why: string } {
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

export type ShopPlacement = { manager: string | null; staff: string[] };
export type RosterChange = { shop: string; manager_from?: string | null; manager_to?: string | null; added?: string[]; removed?: string[] };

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
