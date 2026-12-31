import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The menu: every link each login is shown, against the real guard of the page it opens. The guards are read from the
// page and its layouts and then run, so a page that gets a stricter guard fails here until the menu hides it (navFor).
// No page is rendered: this checks who may open it, not what it shows.

type Row = { email: string; full_name: string; role: string; shop_code: string | null; active: boolean; territory?: string | null };

const rows: Row[] = [];
let signedIn = "";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }));
vi.mock("@/lib/session", () => ({ requireUser: async () => signedIn, isReadOnlyRole: () => false }));
vi.mock("@/lib/access-store", () => ({ usersSnapshot: () => rows, refreshAccess: async () => {}, isSignInAllowed: () => true }));
vi.mock("@/lib/live/targets-config", async () => {
  const { SHOPS } = await import("@/lib/constants");
  const all = SHOPS.map((s) => s.code as string);
  return { readTerritories: async () => ({ south: { label: "South", shops: all.slice(0, 4) }, central: { label: "Central", shops: all.slice(4) } }) };
});

const { canOpen, closedPages, navFor, person, requireCash, requireModule, requireWebsiteJobs } = await import("@/lib/access");
const { retailShop, scopedCodes, scopedShopsOrLeave } = await import("@/lib/access-shops");
const { requireUploader } = await import("@/lib/uploader-access");
const { payScope } = await import("@/lib/pay-scope");
const { canSetMonthTargets } = await import("@/lib/month-targets");
const { usesExpenses } = await import("@/lib/services/admin-expenses");
const { MODULES, NAV_CHILDREN, NAV_GROUPS, ROLE_IDS, SHOPS } = await import("@/lib/constants");
const { FINANCE_GROUPS } = await import("@/app/finance/_nav");

const ROOT = path.resolve(__dirname, "..");
const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1") : "");
const pageFile = (page: string) => path.join(ROOT, "app", ...page.split("/").filter(Boolean), "page.tsx");

/** The page's code with the layouts above it. The root layout is left out: it has no guard of its own. */
function sourceOf(page: string): string {
  const parts = page.split("/").filter(Boolean);
  return [read(pageFile(page)), ...parts.map((_, i) => read(path.join(ROOT, "app", ...parts.slice(0, i + 1), "layout.tsx")))].join("\n");
}

const refuse = (ok: unknown) => {
  if (!ok) throw new Error("REDIRECT");
};

const GUARDS: Record<string, (email: string) => Promise<unknown>> = {
  requireUser: async () => {},
  requireCash: () => requireCash(),
  requireUploader: () => requireUploader(),
  requireWebsiteJobs: () => requireWebsiteJobs(),
  // these send a person with no shops of their own to the phone page
  scopedShopsOrLeave: (email) => scopedShopsOrLeave(email),
  retailShop: (email) => retailShop(email, undefined),
};

// Pages that turn somebody away in their own code, with the same rule. A menu page with its own redirect, or with a guard
// that is not one plain module name, must have a line here.
const OWN_RULE: Record<string, (email: string) => Promise<unknown>> = {
  "/outlets/commission": async (email) => refuse(await payScope(email)),
  "/finance/rm-pay": async (email) => refuse((await payScope(email))?.all),
  "/admin-desk/expenses": async (email) => refuse(usesExpenses(email)),
  "/outlets/special-discount": () => requireModule(canOpen(signedIn, "ceo") ? "ceo" : "outlets"),
  "/retail/stock": async (email) => refuse((await scopedCodes(email))?.length !== 0),
  // no redirect: the page opens and only says that head office sets the targets
  "/retail/targets": async (email) => refuse(canSetMonthTargets(canOpen(email, "ceo"), person(email)?.role, await scopedCodes(email))),
};

async function opens(email: string, page: string): Promise<boolean> {
  signedIn = email;
  const src = sourceOf(page);
  try {
    for (const m of src.matchAll(/requireModule\("([a-z-]+)"\)/g)) await requireModule(m[1]);
    for (const [name, run] of Object.entries(GUARDS)) if (src.includes(`${name}(`)) await run(email);
    await OWN_RULE[page]?.(email);
    return true;
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("REDIRECT")) return false;
    throw e;
  }
}

const SHOP = SHOPS[0].code;
/** What the sidebar draws for this person: the groups in order, each screen with the pages under it. */
function menuOf(email: string) {
  const items = navFor(email);
  return NAV_GROUPS.flatMap((g) => g.ids.flatMap((id) => items.filter((item) => item.id === id)))
    .flatMap((item) => [{ id: item.id, href: item.href }, ...(NAV_CHILDREN[item.id] ?? []).filter((c) => !item.hide?.includes(c.href)).map((c) => ({ id: item.id, href: c.href }))])
    .map((link) => ({ ...link, href: link.href.split("?")[0] }));
}

beforeEach(() => {
  rows.length = 0;
  const add = (email: string, role: string, more: Partial<Row> = {}) => rows.push({ email, full_name: role, role, shop_code: null, active: true, territory: null, ...more });
  for (const role of ROLE_IDS) {
    add(`office-${role}@example.com`, role, role === "regional_manager" ? { territory: "south" } : {});
    add(`shop-${role}@example.com`, role, { shop_code: SHOP });
  }
  // people with a power of their own, on the role they hold
  add("ata@mendeez.com", "techmaster");
  add("finance1@mendeez.com", "finance");
  add("mendeezdev@gmail.com", "techmaster");
  add("inactive@example.com", "techmaster", { active: false });
  vi.stubEnv("LOGIN_EMAIL", "owner@example.com");
});

const everyone = () => [...rows.map((r) => r.email), "owner@example.com"];

describe("the menu", () => {
  it("shows nobody a link that would turn them away", async () => {
    const bounced: string[] = [];
    for (const email of everyone()) for (const link of menuOf(email)) if (!(await opens(email, link.href))) bounced.push(`${email} ${link.href}`);
    expect(bounced).toEqual([]);
  });

  it("shows nobody a finance link that would turn them away, and hides none they can open", async () => {
    const wrong: string[] = [];
    for (const email of everyone()) {
      if (!(await opens(email, "/finance"))) continue;
      const closed = closedPages(email);
      for (const { href } of FINANCE_GROUPS.flatMap((g) => [...g.screens])) if ((await opens(email, href)) === closed.includes(href)) wrong.push(`${email} ${href}`);
    }
    expect(wrong).toEqual([]);
  });

  it("shows nobody the same address twice", () => {
    for (const email of everyone()) {
      const links = menuOf(email).map((l) => l.href);
      expect(links.filter((href, i) => links.indexOf(href) !== i), email).toEqual([]);
    }
  });

  it("hides a page only from people who cannot open it, or who have it under another screen", async () => {
    const lost: string[] = [];
    for (const email of everyone()) {
      const shown = menuOf(email).map((l) => l.href);
      for (const item of navFor(email)) for (const href of item.hide ?? []) if (!shown.includes(href) && (await opens(email, href))) lost.push(`${email} ${href}`);
    }
    expect(lost).toEqual([]);
  });

  it("holds every screen once, and every link has a page", () => {
    const ids = NAV_GROUPS.flatMap((g) => [...g.ids]) as string[];
    // the phone page (/app) repeats the menu, so it is not in it
    expect([...ids].sort()).toEqual(MODULES.map((m) => m.id as string).sort());
    for (const page of [...MODULES.map((m) => m.href), ...Object.values(NAV_CHILDREN).flat().map((c) => c.href)]) expect(fs.existsSync(pageFile(page)), page).toBe(true);
  });

  it("knows the guard of every page it links to", () => {
    const unknown: string[] = [];
    for (const page of new Set([...MODULES.map((m) => m.href as string), ...Object.values(NAV_CHILDREN).flat().map((c) => c.href)])) {
      const src = sourceOf(page);
      const calls = [...src.matchAll(/\b(require[A-Z]\w*)\((?!"[a-z-]+"\))/g)].map((m) => m[1]).filter((name) => !(name in GUARDS));
      const guarded = /requireModule\("/.test(src) || Object.keys(GUARDS).some((name) => name.startsWith("require") && src.includes(`${name}(`));
      if (!guarded || ((calls.length || /\bredirect\(/.test(src)) && !OWN_RULE[page])) unknown.push(page);
    }
    expect(unknown).toEqual([]);
  });

  it("has at most seven pages under one heading", () => {
    for (const [id, children] of Object.entries(NAV_CHILDREN)) {
      const sections = new Map<string, number>();
      for (const c of children) sections.set(c.section ?? "", (sections.get(c.section ?? "") ?? 0) + 1);
      for (const [section, count] of sections) expect(count, `${id} ${section}`).toBeLessThanOrEqual(7);
    }
  });

  it("leaves out what has ended or was hidden on Ata's instruction; the pages still open", async () => {
    const all = Object.entries(NAV_CHILDREN).flatMap(([id, children]) => children.map((c) => `${id} ${c.href}`));
    for (const link of ["outlets /outlets/bonus", "ecom-ops /ecom-ops/catalog", "ecom-ops /ecom-ops/uploader"]) expect(all).not.toContain(link);
    expect(await opens("shop-outlet@example.com", "/outlets/bonus")).toBe(true);
  });
});
