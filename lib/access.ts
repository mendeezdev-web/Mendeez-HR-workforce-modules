// Who may open which screen. The people and their roles come from the users table (lib/access-store.ts); the screens
// each role opens come from lib/access-roles.ts. The owner (LOGIN_EMAIL) is not in the table and opens every screen
// except the CEO room, so a bad edit on /access can never lock the owner out.
//
// The checks are synchronous and read the snapshot the store keeps. Pages reach them after requireUser(), which
// refreshes the snapshot first.
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { modulesOf } from "@/lib/access-roles";
import { shopScope, type Scope, type Territories } from "@/lib/access-scope";
import { isSignInAllowed, refreshAccess, usersSnapshot } from "@/lib/access-store";
import { getConfig } from "@/lib/config";
import { SHOPS } from "@/lib/shops";

export const MODULES = [
  { id: "today", title: "Retail today", href: "/" },
  { id: "retail", title: "Retail month", href: "/retail" },
  { id: "outlets", title: "My Outlet", href: "/outlets" },
  { id: "warehouse", title: "Warehouse", href: "/warehouse" },
  { id: "production", title: "Production", href: "/production" },
  { id: "planning", title: "Planning", href: "/planning" },
  { id: "audit", title: "Audit", href: "/audit" },
  { id: "approvals", title: "Approvals", href: "/approvals" },
  { id: "consultant", title: "Consultant", href: "/consultant" },
  { id: "ceo", title: "CEO", href: "/ceo" },
  { id: "marketing", title: "Marketing", href: "/marketing" },
  { id: "creative", title: "Creative", href: "/creative" },
  { id: "customers", title: "Customers", href: "/customers" },
  { id: "hr", title: "HR", href: "/hr" },
  { id: "admin-desk", title: "Admin", href: "/admin-desk" },
  { id: "tasks", title: "Tasks", href: "/tasks" },
  { id: "policy", title: "Policies", href: "/policy" },
  { id: "ecom", title: "E-commerce", href: "/ecom" },
  { id: "ecom-ops", title: "E-com Ops", href: "/ecom-ops" },
  { id: "finance", title: "Finance", href: "/finance" },
  { id: "access", title: "Access", href: "/access" },
  { id: "users", title: "Users", href: "/users" },
  { id: "aisha", title: "Aisha", href: "/aisha" },
] as const;

/** Screens a shop-locked login may never open, whatever its role says. */
const SENSITIVE = new Set(["today", "retail", "finance", "ceo", "hr", "audit", "consultant", "marketing", "customers", "aisha"]);

export type Person = {
  email: string;
  name: string;
  role: string;
  modules: string[];
  shop: string;
  territory: string | null;
  active: boolean;
};

function owner(): Person | null {
  const email = getConfig().ownerEmail;
  if (!email) return null;
  return {
    email,
    name: "Owner",
    role: "owner",
    modules: MODULES.map((m) => m.id).filter((id) => id !== "aisha"),
    shop: "",
    territory: null,
    active: true,
  };
}

/** Everyone the app knows about: the owner, then every row of the users table. Inactive people are included. */
export function directory(): Person[] {
  const by = new Map<string, Person>();
  for (const row of usersSnapshot()) {
    const shop = SHOPS.some((s) => s.code === row.shop_code) ? row.shop_code : "";
    let modules = modulesOf(row.role);
    // Shop logins never get head-office screens, and an outlet role without a shop opens nothing.
    if (shop) modules = modules.filter((m) => !SENSITIVE.has(m));
    if (row.role === "outlet" && !shop) modules = [];
    by.set(row.email.toLowerCase(), {
      email: row.email.toLowerCase(),
      name: row.full_name || "",
      role: row.role,
      modules,
      shop,
      territory: row.territory || null,
      active: row.active,
    });
  }
  const me = owner();
  if (me) by.set(me.email, me);
  return [...by.values()].sort((a, b) => a.email.localeCompare(b.email));
}

export function person(email: string) {
  const addr = email.trim().toLowerCase();
  return directory().find((p) => p.email === addr) || null;
}

export function canOpen(email: string, moduleId: string) {
  const row = person(email);
  if (!row || !row.active) return false;
  return row.modules.includes(moduleId);
}

/** Who may request a sign-in code: the owner, or an active person in the users table. */
export async function canSignIn(email: string): Promise<boolean> {
  await refreshAccess();
  return isSignInAllowed(email);
}

export function shopLock(email: string) {
  return person(email)?.shop || "";
}

/**
 * Which outlets this person's rows may show. `territories` is the regional config from the targets document
 * (commission_v2.regional.territories), passed in by the caller so this stays synchronous.
 * Inactive or unknown people see nothing.
 */
export function shopScopeOf(email: string, territories: Territories | null): Scope {
  const me = person(email);
  if (!me || !me.active) return { all: false, shops: [] };
  return shopScope(
    { role: me.role, shop: me.shop, territory: me.territory },
    SHOPS.map((s) => s.code),
    territories,
  );
}

export function navFor(email: string) {
  const shop = shopLock(email);
  const links = MODULES.filter((m) => canOpen(email, m.id)).map((m) =>
    m.id === "outlets" && shop ? { ...m, href: `/outlets?shop=${shop}` } : m,
  );
  return [...links, { id: "app", title: "Phone", href: "/app" }];
}

/** The first page this person may open. Used as their landing page when they lack the module a URL needs. */
export function homeFor(email: string) {
  const first = navFor(email).find((l) => l.href !== "/app");
  return first?.href || "/app";
}

export async function requireModule(moduleId: string) {
  const email = await requireUser();
  if (!canOpen(email, moduleId)) {
    const shop = shopLock(email);
    redirect(shop ? `/outlets?shop=${shop}` : homeFor(email));
  }
  return email;
}
