// The roles and the screens each one may open. A user has exactly one role (users table, app_users.role), so a
// screen is open to a person only if their role lists it. Change a role here and every user with that role changes.
// The owner (LOGIN_EMAIL) is not a role: the owner can open every screen, the CEO room included.
//
// This file has no server imports, so it is safe to read anywhere.

import { ROLES, ROLE_IDS } from "@/lib/constants";
import type { RoleId } from "@/lib/types";

export function isRole(value: string): value is RoleId {
  return (ROLE_IDS as string[]).includes(value);
}

/** The screens a role opens. An unknown role opens nothing (fails closed). */
export function modulesOf(role: string): string[] {
  return isRole(role) ? [...ROLES[role].modules] : [];
}
