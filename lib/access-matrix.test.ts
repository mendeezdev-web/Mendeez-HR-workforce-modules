import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The access matrix: every role against every screen, for a head-office login and a shop-locked login, plus where a
// refused login is sent, plus a scan of the code for entry points without a guard. No browser and no signed sessions:
// this checks the rules and that every page, route and server action reaches them, not the rendered pages.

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
vi.mock("@/lib/access-store", () => ({
  usersSnapshot: () => rows,
  refreshAccess: async () => {},
  isSignInAllowed: () => true,
}));

const { canOpen, canOpenWebsiteJobs, canWriteFinance, homeFor, navFor, requireCash, requireModule, requireWrite } = await import("@/lib/access");
const { canUseUploader } = await import("@/lib/uploader-access");
const { mayWriteShopify } = await import("@/lib/live/shopify-write");
const { modulesOf } = await import("@/lib/access-roles");
const { isPayApprover } = await import("@/lib/hr/pay-control");
const { approvesPhones } = await import("@/lib/live/hr");
const { CASH_FINANCE_ROLES, DEMAND_DECIDER_ROLES, FLOAT_ROLES, MODULES, READ_ONLY_ROLES, REWARD_REVIEW_ROLES, ROLES, ROLE_HOME, ROLE_IDS, SHOPS } = await import("@/lib/constants");

const SHOP = SHOPS[0].code;
const MODULE_IDS = MODULES.map((m) => m.id as string);

// Kept here on purpose, not imported: the screens that hold cost, margin, pay, rent and limits. A shop-locked login
// must never open one, whatever its role. If the app's own list loses an entry, this test still fails.
const SHOP_BLOCKED = ["today", "retail", "finance", "ceo", "hr", "audit", "marketing", "customers", "aisha", "cheques", "notices", "performance", "workforce"];

const office = (role: string) => `office-${role}@example.com`;
const shop = (role: string) => `shop-${role}@example.com`;

beforeEach(() => {
  rows.length = 0;
  for (const role of ROLE_IDS) {
    rows.push({ email: office(role), full_name: role, role, shop_code: null, active: true });
    rows.push({ email: shop(role), full_name: role, role, shop_code: SHOP, active: true });
  }
  rows.push({ email: "inactive@example.com", full_name: "Left", role: "techmaster", shop_code: null, active: false });
  vi.stubEnv("LOGIN_EMAIL", "owner@example.com");
});

function expectedFor(role: string, locked: boolean): string[] {
  if (role === "outlet" && !locked) return [];
  const mods = modulesOf(role);
  return locked ? mods.filter((m) => !SHOP_BLOCKED.includes(m)) : mods;
}

async function guard(email: string, moduleId: string): Promise<string> {
  signedIn = email;
  try {
    await requireModule(moduleId);
    return "OPEN";
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!msg.startsWith("REDIRECT ")) throw e;
    return msg;
  }
}

describe("the shop cash book and petty box", () => {
  it("open for the outlet screens and for head-office finance, and for nobody else", async () => {
    for (const role of ROLE_IDS)
      for (const locked of [false, true]) {
        signedIn = locked ? shop(role) : office(role);
        const mods = expectedFor(role, locked);
        const want = mods.includes("outlets") || (mods.includes("finance") && !locked);
        const got = await requireCash().then(() => true, () => false);
        expect(got, `${role} ${locked ? "shop" : "office"}`).toBe(want);
      }
    signedIn = office("finance");
    await expect(requireCash()).resolves.toBe(signedIn);
  });
});

describe("every role against every screen", () => {
  for (const role of ROLE_IDS) {
    for (const locked of [false, true]) {
      it(`${role} (${locked ? "shop-locked" : "head office"}) opens exactly its screens`, async () => {
        const email = locked ? shop(role) : office(role);
        const want = expectedFor(role, locked);
        const home = locked && want.includes("outlets") ? `/outlets/today?shop=${SHOP}` : homeFor(email);
        for (const id of MODULE_IDS) {
          expect(canOpen(email, id), `${role} ${id}`).toBe(want.includes(id));
          const got = await guard(email, id);
          expect(got, `${role} ${id}`).toBe(want.includes(id) ? "OPEN" : `REDIRECT ${home}`);
        }
      });
    }
  }

  it("the owner opens every screen, the CEO room (aisha) included", async () => {
    for (const id of MODULE_IDS) {
      expect(await guard("owner@example.com", id), id).toBe("OPEN");
    }
  });

  it("an inactive login opens nothing and is sent to My profile", async () => {
    for (const id of MODULE_IDS) expect(await guard("inactive@example.com", id), id).toBe("REDIRECT /profile");
  });

  it("every role lists only screens that exist", () => {
    for (const role of ROLE_IDS) for (const id of ROLES[role].modules) expect(MODULE_IDS, `${role} ${id}`).toContain(id);
  });

  it("a refused head-office login is never sent to a screen it cannot open (no redirect loop)", () => {
    for (const role of ROLE_IDS) {
      const home = homeFor(office(role));
      const mod = MODULES.find((m) => m.href === home);
      // each role's line in ROLE_HOME is a page it can open, so the person really lands there
      if (role !== "outlet") expect(home, role).toBe(ROLE_HOME[role]);
      if (mod) expect(canOpen(office(role), mod.id), role).toBe(true);
      else expect(home, role).toBe("/profile");
    }
  });
});

describe("every role against every power", () => {
  const who = (allowed: (email: string) => boolean) => ROLE_IDS.filter((r) => allowed(office(r)));

  it("finance records are changed by the finance roles and the tech master, never by a shop login or a role that looks", () => {
    expect(who(canWriteFinance).sort()).toEqual(ROLE_IDS.filter((r) => modulesOf(r).includes("finance") && !READ_ONLY_ROLES.has(r)).sort());
    expect(who(canWriteFinance)).not.toContain("head_read");
    expect(ROLE_IDS.filter((r) => canWriteFinance(shop(r)))).toEqual([]);
  });

  it("a role that looks is refused on every screen it opens, one by one", async () => {
    for (const role of READ_ONLY_ROLES) {
      signedIn = office(role);
      for (const id of modulesOf(role)) await expect(requireWrite(id), `${role} ${id}`).rejects.toThrow("/read-only?why=role");
    }
  });

  it("shop demands and reward reviews: not the tech master, not a role that looks", () => {
    expect(ROLE_IDS.filter((r) => DEMAND_DECIDER_ROLES.has(r))).toEqual(["warehouse"]);
    expect(ROLE_IDS.filter((r) => REWARD_REVIEW_ROLES.has(r)).sort()).toEqual(["area_manager", "ecom_finance", "finance", "regional_manager"]);
  });

  it("the product uploader: E-com support and the creative roles, not the agency; only Sufyan's login publishes", () => {
    expect(who(canUseUploader).sort()).toEqual([...ROLE_IDS.filter((r) => modulesOf(r).includes("ecom-ops")), "creative", "ecom_creative"].sort());
    for (const r of ROLE_IDS) {
      expect(navFor(office(r)).some((l) => l.id === "creative" && !l.hide?.length), r).toBe(canUseUploader(office(r)) && modulesOf(r).includes("creative"));
      expect(mayWriteShopify(office(r), "publish"), r).toBe(false);
    }
  });

  it("the Website tab: its own pages are for the tech master (Ata's two logins have that role), the others see links only", () => {
    expect(who((e) => canOpen(e, "website")).sort()).toEqual(["creative", "ecom_creative", "ecom_ops", "head_read", "manager", "techmaster"]);
    expect(who(canOpenWebsiteJobs)).toEqual(["techmaster"]);
    expect(canOpenWebsiteJobs("owner@example.com")).toBe(true);
    expect(canOpenWebsiteJobs(shop("techmaster"))).toBe(false);
    for (const r of ROLE_IDS) {
      const tab = navFor(office(r)).find((l) => l.id === "website");
      if (tab) expect(tab.hide?.includes("/website/order"), r).toBe(r !== "techmaster");
    }
  });

  it("pay and leave changes: Ata and the finance head by name, no role, not the tech master and not HR", () => {
    expect(who(isPayApprover)).toEqual([]);
    expect(["ata@mendeez.com", "xsatta@gmail.com", "finance1@mendeez.com"].filter(isPayApprover)).toHaveLength(3);
    expect(isPayApprover("systems@mendeez.com")).toBe(false);
  });

  it("check-in phones: HR, and the systems coordinator and Ata by name; not the tech master", () => {
    expect(who(approvesPhones)).toEqual(["hr"]);
    for (const email of ["systems@mendeez.com", "ata@mendeez.com"]) {
      expect(approvesPhones(email), email).toBe(false);
      rows.push({ email, full_name: email, role: "head_read", shop_code: null, active: true });
      expect(approvesPhones(email), email).toBe(true);
    }
  });

  it("the HR screen: finance opens it now; the other finance and shop roles do as they did", () => {
    expect(modulesOf("finance")).toContain("hr");
    expect(modulesOf("ecom_finance")).not.toContain("hr");
    expect(canOpen(shop("finance"), "hr")).toBe(false);
  });

  it("the retail consultant opens retail and shops, and no approvals, cash or pay", () => {
    expect([...modulesOf("retail_consultant")].sort()).toEqual(["outlets", "retail"]);
    expect([DEMAND_DECIDER_ROLES, REWARD_REVIEW_ROLES, CASH_FINANCE_ROLES, FLOAT_ROLES].some((set) => set.has("retail_consultant"))).toBe(false);
  });
});

// ---------------------------------------------------------------- the code scan

const ROOT = path.resolve(__dirname, "..");

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === "node_modules" || e.name.startsWith(".")) return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join("/");
const read = (f: string) => (fs.existsSync(f) ? stripComments(fs.readFileSync(f, "utf8")) : "");
// requireCash is requireUser on the cash switch plus canOpenCash. requireWrite is requireModule plus the read-only-role refusal; requireUser may take { own: true }.
// requireUploader is requireUser plus the uploader rule (lib/uploader-access.ts).
// requireWebsiteJobs is requireModule plus canOpenWebsiteJobs.
const GUARD = /require(?:Module|Write|User|FinanceWrite|Cash|Uploader|WebsiteJobs)\(/;
const appFiles = walk(path.join(ROOT, "app"));

// Pages anyone may open: the sign-in page.
const PUBLIC_PAGES = new Set(["app/login/page.tsx", "app/login/key/page.tsx"]);
// auth/ended only clears the cookie of a session that was ended elsewhere. track is the page-view beacon: it reads the
// session itself, records nothing for a login that was turned off or ended, and returns no data.
const FEEDBACK_ROUTES = new Set(["app/api/feedback/shot/route.ts", "app/api/feedback/transcribe/route.ts"]);
// workforce/ping is called by the Android app with no session: it checks the phone's own key, that the login it belongs
// to is still active, and then the same rule as the open page (lib/live/workforce.ts pingFor). It returns no data.
const PUBLIC_ROUTES = new Set(["app/auth/ended/route.ts", "app/api/track/route.ts", "app/api/workforce/ping/route.ts"]);

describe("every entry point reaches a guard", () => {
  it("every page calls requireModule or requireUser itself or in a layout below the root", () => {
    const missing: string[] = [];
    for (const f of appFiles.filter((f) => f.endsWith(`${path.sep}page.tsx`))) {
      if (PUBLIC_PAGES.has(rel(f))) continue;
      let ok = GUARD.test(read(f));
      let dir = path.dirname(f);
      // The root layout does not count: it renders the sign-in page too.
      while (!ok && dir !== path.join(ROOT, "app")) {
        ok = GUARD.test(read(path.join(dir, "layout.tsx")));
        dir = path.dirname(dir);
      }
      if (!ok) missing.push(rel(f));
    }
    expect(missing).toEqual([]);
  });

  it("every route handler checks for itself (layouts do not run for routes)", () => {
    const missing: string[] = [];
    for (const f of appFiles.filter((f) => f.endsWith(`${path.sep}route.ts`))) {
      const src = read(f);
      const ok =
        GUARD.test(src) ||
        (/readSession\(/.test(src) && /canOpen\(/.test(src)) ||
        // sessionEmail is requireUser for routes (lib/session.ts); the studio helpers call it and check the module.
        // opensPettySheets is the admin desk without shop logins, plus the petty cash approvers (lib/services/petty-sheets.ts)
        // usesExpenses is the same for the admin expense sheet (lib/services/admin-expenses.ts)
        // hasBell is who gets alerts; the route gives a person only their own (lib/services/alerts.ts)
        (/sessionEmail\(/.test(src) && /canOpen\(|canSeeCardBalances\(|opensPettySheets\(|usesExpenses\(|hasBell\(/.test(src)) ||
        /studio(?:User|Viewer)\(|uploaderUser\(/.test(src) ||
        // connector() is sessionEmail plus canOpen("marketing") and the shop-login refusal (lib/live/ad-connect-http.ts)
        /connector\(\)/.test(src) ||
        // feedback is open to any signed-in login on purpose: the route refuses a missing or ended session itself
        FEEDBACK_ROUTES.has(rel(f)) ||
        PUBLIC_ROUTES.has(rel(f)) ||
        /cronAuthorized\(/.test(src) ||
        /signatureOk\(/.test(src);
      if (!ok) missing.push(rel(f));
    }
    expect(missing).toEqual([]);
  });

  it("every exported server action calls a guard, directly or through a helper in its file", () => {
    const ALLOWED = new Set(["lib/actions/login.ts"]);
    const missing: string[] = [];
    for (const f of [...walk(path.join(ROOT, "lib")), ...appFiles].filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".test.ts"))) {
      const src = read(f);
      if (!/^\s*["']use server["']/.test(src) || ALLOWED.has(rel(f))) continue;
      const fns = [...src.matchAll(/(?:export\s+)?async\s+function\s+(\w+)|(?:^|\n)function\s+(\w+)/g)].map((m) => ({
        name: m[1] ?? m[2],
        at: m.index ?? 0,
        exported: /^\s*export/.test(src.slice(m.index ?? 0, (m.index ?? 0) + 12)),
      }));
      const bodies = new Map<string, string>();
      fns.forEach((fn, i) => bodies.set(fn.name, src.slice(fn.at, i + 1 < fns.length ? fns[i + 1].at : src.length)));
      const guarded = (name: string) => {
        const body = bodies.get(name) ?? "";
        if (GUARD.test(body)) return true;
        return [...bodies.keys()].some((h) => h !== name && new RegExp(`\\b${h}\\(`).test(body) && GUARD.test(bodies.get(h) ?? ""));
      };
      for (const fn of fns) if (fn.exported && !guarded(fn.name)) missing.push(`${rel(f)} ${fn.name}`);
    }
    expect(missing).toEqual([]);
  });

  it("every requireModule names a screen that exists", () => {
    const unknown: string[] = [];
    for (const f of [...appFiles, ...walk(path.join(ROOT, "lib"))].filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".test.ts"))) {
      for (const m of read(f).matchAll(/requireModule\("([a-z-]+)"\)/g)) if (!MODULE_IDS.includes(m[1])) unknown.push(`${rel(f)} ${m[1]}`);
    }
    expect(unknown).toEqual([]);
  });

  it("the screens that hold cost, margin and pay are guarded by their own module", () => {
    // A page under one of these folders must check that folder's module (in the page or its layout), so a role
    // that lacks the module cannot reach it through a guard for some other screen.
    const FOLDERS: Record<string, string> = { finance: "finance", ceo: "ceo", hr: "hr", retail: "retail", audit: "audit", aisha: "aisha", customers: "customers", marketing: "marketing", cheques: "cheques", notices: "notices", performance: "performance" };
    const wrong: string[] = [];
    for (const f of appFiles.filter((f) => /(page\.tsx|route\.ts)$/.test(f))) {
      const top = rel(f).split("/")[1];
      const mod = FOLDERS[top];
      if (!mod) continue;
      const own = read(f);
      const layout = read(path.join(ROOT, "app", top, "layout.tsx"));
      const want = `requireModule("${mod}")`;
      const ok = f.endsWith("route.ts") ? own.includes(want) : own.includes(want) || layout.includes(want);
      if (!ok) wrong.push(rel(f));
    }
    expect(wrong).toEqual([]);
  });
});
