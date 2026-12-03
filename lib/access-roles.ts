// The roles and the screens each one may open. A user has exactly one role (users table, app_users.role), so a
// screen is open to a person only if their role lists it. Change a role here and every user with that role changes.
// The owner (LOGIN_EMAIL) is not a role: the owner can open every screen except the CEO room.
//
// This file has no server imports, so it is safe to read anywhere.

export const ROLES = {
  outlet: {
    label: "Outlet staff (locked to one shop)",
    modules: ["outlets", "tasks", "admin-desk"],
  },
  area_manager: {
    label: "Area manager",
    modules: ["approvals", "admin-desk", "tasks", "outlets"],
  },
  retail: {
    label: "Retail manager",
    modules: ["retail", "outlets", "admin-desk", "tasks"],
  },
  warehouse: {
    label: "Warehouse",
    modules: ["outlets", "approvals", "admin-desk", "tasks"],
  },
  production: {
    label: "Production",
    modules: ["production", "approvals", "admin-desk"],
  },
  planning: {
    label: "Planning",
    modules: ["production", "planning", "ecom-ops", "ecom", "approvals", "admin-desk", "tasks", "outlets"],
  },
  ecom_ops: {
    label: "E-com support",
    modules: ["ecom-ops", "ecom", "approvals", "admin-desk", "tasks"],
  },
  ecom_creative: {
    label: "E-com and creative",
    modules: ["ecom", "creative"],
  },
  creative: {
    label: "Creative and marketing",
    modules: ["creative", "admin-desk", "tasks"],
  },
  hr: {
    label: "HR",
    modules: ["approvals", "hr", "admin-desk", "tasks"],
  },
  finance: {
    label: "Finance",
    modules: ["planning", "finance", "admin-desk"],
  },
  ecom_finance: {
    label: "E-com finance",
    modules: ["ecom-ops", "finance", "admin-desk", "outlets"],
  },
  auditor: {
    label: "External auditor",
    modules: ["audit"],
  },
  manager: {
    label: "Senior manager",
    modules: ["outlets", "planning", "finance", "consultant", "marketing", "creative", "hr", "admin-desk", "tasks"],
  },
  aisha: {
    label: "CEO room (Aisha)",
    modules: ["aisha"],
  },
  // Every screen in the app, including the CEO room (aisha).
  techmaster: {
    label: "Tech master (complete access)",
    modules: [
      "today", "retail", "outlets", "warehouse", "production", "planning", "audit", "approvals", "consultant", "ceo",
      "marketing", "creative", "customers", "hr", "admin-desk", "tasks", "policy", "ecom", "ecom-ops", "finance", "access",
      "aisha",
    ],
  },
} as const;

export type RoleId = keyof typeof ROLES;

export const ROLE_IDS = Object.keys(ROLES) as RoleId[];

export function isRole(value: string): value is RoleId {
  return (ROLE_IDS as string[]).includes(value);
}

/** The screens a role opens. An unknown role opens nothing (fails closed). */
export function modulesOf(role: string): string[] {
  return isRole(role) ? [...ROLES[role].modules] : [];
}
