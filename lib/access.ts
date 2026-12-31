// Who may open which screen. The people and their roles come from the users table (lib/access-store.ts); the screens
// each role opens come from lib/access-roles.ts. The owner (LOGIN_EMAIL) is not in the table and opens every screen,
// the CEO room included (complete access, like the tech master role), so a bad edit on /access can never lock the owner out.
//
// The checks are synchronous and read the snapshot the store keeps. Pages reach them after requireUser(), which
// refreshes the snapshot first.
import { ADMINS, MODULES, MONTH_TARGETS_PAGE, NAV_CHILDREN, PAY_ALL_ROLES, READ_ONLY_ROLES, ROLE_HOME, SENSITIVE, SHOPS, SHOP_HOME, UPLOADER_PAGE, UPLOADER_ROLES, WEBSITE_JOB_PAGES } from "@/lib/constants";
import type { AppSidebarItem, Person, Scope, Territories } from "@/lib/types";
import { redirect } from "next/navigation";
import { requireUser, type WriteOpts } from "@/lib/session";
import { isRole, modulesOf } from "@/lib/access-roles";
import { salesViewScope, shopScope } from "@/lib/access-scope";
import { isSignInAllowed, refreshAccess, usersSnapshot } from "@/lib/access-store";
import { getConfig } from "@/lib/config";
import { canSetMonthTargets } from "@/lib/month-targets";
import { holdsPower, isCeoApprover } from "@/lib/powers";

function owner(): Person | null {
  const email = getConfig().ownerEmail;
  if (!email) return null;
  return {
    email,
    name: "Owner",
    role: "owner",
    modules: MODULES.map((m) => m.id),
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
export function shopScopeOf(email: string, territories: Territories | null, view = false): Scope {
  const me = person(email);
  if (!me || !me.active) return { all: false, shops: [] };
  return (view ? salesViewScope : shopScope)(
    { role: me.role, shop: me.shop, territory: me.territory },
    SHOPS.map((s) => s.code),
    territories,
  );
}

/**
 * The Website tab's own pages (category order, sold-out links, the log of Shopify changes): Ata, the owner and the tech
 * master. The other roles with the tab see the links to their own work only.
 */
export function canOpenWebsiteJobs(email: string) {
  return canOpen(email, "website") && ["techmaster", "owner"].includes(person(email)?.role || "") && !shopLock(email);
}

/** The guard of those pages and their actions. */
export async function requireWebsiteJobs() {
  const email = await requireModule("website");
  if (!canOpenWebsiteJobs(email)) redirect("/website");
  return email;
}

/** payScope(email).all without the read of the territories: everyone's pay. A login locked to a shop never has it. */
function seesAllPay(email: string) {
  const me = person(email);
  return !!me?.active && !me.shop && (PAY_ALL_ROLES.has(me.role) || isCeoApprover(email) || holdsPower(email, "pay_viewer"));
}

/** Who the commission page lets in: payScope (lib/pay-scope.ts, which reads this file) without its list of shops. */
function seesCommission(email: string) {
  const me = person(email);
  if (!me?.active) return false;
  if (me.shop) return me.role === "outlet";
  return seesAllPay(email) || me.role === "area_manager" || (me.role === "regional_manager" && !!me.territory);
}

/** The menu pages with a stricter rule than their screen that this person may not open. lib/menu.test.ts runs the real guards. */
export function closedPages(email: string): string[] {
  const role = person(email)?.role || "";
  // the same rule as canUseUploader (lib/uploader-access.ts), which reads this file
  const uploader = canOpen(email, "ecom-ops") || UPLOADER_ROLES.has(role);
  return [
    ...(uploader ? [] : [UPLOADER_PAGE]),
    ...(canOpenWebsiteJobs(email) ? [] : WEBSITE_JOB_PAGES),
    ...(seesCommission(email) ? [] : ["/outlets/commission"]),
    // the finance screens are open to more people than pay is
    ...(seesAllPay(email) ? [] : ["/finance/rm-pay"]),
    ...(canSetMonthTargets(canOpen(email, "ceo"), role, shopLock(email) ? [] : undefined) ? [] : [MONTH_TARGETS_PAGE]),
  ];
}

/** The screens in the sidebar. `hide` names pages under a screen that are not for this person, so no link bounces. */
export function navFor(email: string): AppSidebarItem[] {
  const shop = shopLock(email);
  const closed = closedPages(email);
  const links = MODULES.filter((m) => canOpen(email, m.id)).map((m) => ({
    ...m,
    href: m.id === "outlets" && shop ? `/outlets?shop=${shop}` : m.href,
    hide: (NAV_CHILDREN[m.id] ?? [])
      .map((child) => child.href)
      // the uploader is listed under Planning and Creative: once is enough for a person with both
      .filter((href) => closed.includes(href) || (m.id === "planning" && href === UPLOADER_PAGE && canOpen(email, "creative"))),
  }));
  return [...links, { id: "app", title: "Phone", href: "/app" }];
}

/** True when this person may open the screen a page belongs to. */
function opensPage(email: string, page: string) {
  const mod = MODULES.filter((m) => (m.href === "/" ? page === "/" : page === m.href || page.startsWith(`${m.href}/`))).sort((a, b) => b.href.length - a.href.length)[0];
  return mod ? canOpen(email, mod.id) : page === "/profile";
}

/**
 * This person's home page: their own shop's Today for a shop login, else the page ROLE_HOME gives their role. Also where
 * they are sent when they lack the module a URL needs, so a page they may not open is never given: that would send them
 * round in a circle. The first page they can open is used instead.
 */
export function homeFor(email: string) {
  const shop = shopLock(email);
  if (shop && opensPage(email, SHOP_HOME)) return `${SHOP_HOME}?shop=${shop}`;
  const role = person(email)?.role || "";
  const home = isRole(role) ? ROLE_HOME[role] : "";
  if (home && opensPage(email, home)) return home;
  const first = navFor(email).find((l) => l.href !== "/app");
  // Staff logins have no screens of their own: their home is My profile (pay, leave, check-in).
  return first?.href || "/profile";
}

/**
 * For an action that changes a record on a screen the read-only head-office role can open: the module check, then a
 * refusal for READ_ONLY_ROLES. Those people look at everything but do not decide or administer.
 */
export async function requireWrite(moduleId: string, area?: string) {
  const email = await requireModule(moduleId, area);
  if (READ_ONLY_ROLES.has(person(email)?.role || "")) redirect("/read-only?why=role");
  return email;
}

/**
 * May open the shop cash book and the petty box: everyone with the outlet screens, and finance, who has no other outlet
 * screen. Which shops they see and whether they write is decided by lib/access-shops.ts.
 */
export function canOpenCash(email: string) {
  return canOpen(email, "outlets") || (canOpen(email, "finance") && !shopLock(email));
}

/** The guard of the cash pages and their actions. Saving stops while the cash switch is closed (lib/module-freeze.ts). */
export async function requireCash(opts?: WriteOpts) {
  const email = await requireUser({ ...opts, module: "outlets", area: "outlets:cash" });
  if (!canOpenCash(email)) redirect(homeFor(email));
  return email;
}

/** May change finance records: the finance screen, not a shop login, not a role that only looks. */
export function canWriteFinance(email: string) {
  return canOpen(email, "finance") && !shopLock(email) && !READ_ONLY_ROLES.has(person(email)?.role || "");
}

/** The guard of every action that changes a finance record. */
export async function requireFinanceWrite() {
  const email = await requireWrite("finance");
  if (!canWriteFinance(email)) redirect("/read-only?why=role");
  return email;
}

/**
 * Finance's own decisions (a hand clear, a card review), and who sees every admin expense: the people who change finance
 * records, less the tech logins, which approve nothing.
 */
export function decidesFinance(email: string) {
  return canWriteFinance(email) && (isCeoApprover(email) || !ADMINS.has(person(email)?.role || ""));
}

export async function requireModule(moduleId: string, area?: string, opts?: WriteOpts) {
  const email = await requireUser({ ...opts, module: moduleId, area });
  if (!canOpen(email, moduleId)) redirect(homeFor(email));
  return email;
}
