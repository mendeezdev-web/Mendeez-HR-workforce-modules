import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The outside ad agency: it opens Ads performance and Creative, and every save in the app refuses it. This runs the real
// session and access code; only the cookie, the users table and the redirect are stand-ins.

let signedIn = "";
let action = false;
const rows = [
  { email: "agency@example.com", full_name: "Agency", role: "agency", shop_code: null, active: true, territory: null },
  { email: "designer@example.com", full_name: "Designer", role: "creative", shop_code: null, active: true, territory: null },
];

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "token" }) }),
  headers: async () => new Headers(action ? { "next-action": "abc" } : {}),
}));
vi.mock("@/lib/services/auth", () => ({ readSession: () => signedIn, readSessionId: () => "" }));
vi.mock("@/lib/services/login-log", () => ({ touchLogin: async () => {} }));
vi.mock("@/lib/services/user-activity", () => ({ sessionEnded: async () => false }));
vi.mock("@/lib/access-store", () => ({ usersSnapshot: () => rows, refreshAccess: async () => {}, isSignInAllowed: () => true }));

const { canOpen, homeFor, requireModule, requireWrite } = await import("@/lib/access");
const { requireUser, sessionEmail } = await import("@/lib/session");
const { studioUser } = await import("@/lib/services/studio-auth");
const { canEnterCard, canManageCards, canReviewCard } = await import("@/lib/live/card-entries");
const { MODULES } = await import("@/lib/constants");

const AGENCY = "agency@example.com";
const said = async (run: () => Promise<unknown>) => {
  try {
    return String(await run());
  } catch (e) {
    return (e as Error).message;
  }
};
const REFUSED = "REDIRECT /read-only?why=role";

beforeEach(() => {
  signedIn = AGENCY;
  action = false;
});

describe("the ad agency login", () => {
  it("opens Ads performance and Creative, nothing else, and lands on Ads performance", () => {
    expect(MODULES.filter((m) => canOpen(AGENCY, m.id)).map((m) => m.id)).toEqual(["performance", "creative"]);
    expect(homeFor(AGENCY)).toBe("/performance");
  });

  it("can look at its pages", async () => {
    expect(await said(() => requireModule("performance"))).toBe(AGENCY);
    expect(await said(() => requireModule("creative"))).toBe(AGENCY);
  });

  it("is refused on every kind of save, its own account included", async () => {
    action = true;
    for (const run of [() => requireUser(), () => requireUser({ own: true }), () => requireModule("creative"), () => requireModule("performance"), () => requireWrite("creative")]) expect(await said(run)).toBe(REFUSED);
    expect(await sessionEmail({ write: true })).toBeNull();
    expect(await studioUser({ write: true })).toBeNull();
    expect(await studioUser()).toBe(AGENCY);
  });

  it("does not close saving for a designer", async () => {
    signedIn = "designer@example.com";
    action = true;
    expect(await said(() => requireModule("creative"))).toBe(signedIn);
    expect(await studioUser({ write: true })).toBe(signedIn);
  });

  it("cannot enter, review or set up card rows", () => {
    expect([canEnterCard(AGENCY), canReviewCard(AGENCY), canManageCards(AGENCY)]).toEqual([false, false, false]);
  });
});

// A new route that saves must refuse this login too, so the list of routes is read from the code.
describe("every route that takes a POST refuses the agency", () => {
  const ROOT = path.resolve(__dirname, "..");
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  // The page-view beacon saves nothing the person typed; the other two answer to a secret or a signature, not to a login.
  const NOT_A_LOGIN = ["app/api/track/route.ts", "app/api/cron/ad-channels/route.ts", "app/api/whatsapp/webhook/route.ts"];
  // Needs the outlets screen, which the role does not have.
  const OTHER_SCREEN = ["app/api/walk/photo/route.ts"];

  const files = walk(path.join(ROOT, "app"))
    .filter((f) => f.endsWith(`${path.sep}route.ts`))
    .map((f) => ({ name: path.relative(ROOT, f).split(path.sep).join("/"), src: fs.readFileSync(f, "utf8") }))
    .filter((f) => /export (?:async function|const) (?:POST|PUT|PATCH|DELETE)\b/.test(f.src));

  it("finds the routes", () => expect(files.length).toBeGreaterThanOrEqual(10));

  it.each(files)("$name", ({ name, src }) => {
    if (NOT_A_LOGIN.includes(name) || OTHER_SCREEN.includes(name)) return;
    for (const m of src.matchAll(/export (?:async function|const) (?:POST|PUT|PATCH|DELETE)\b/g)) {
      const body = src.slice(m.index, src.indexOf("\nexport ", m.index + 1) === -1 ? undefined : src.indexOf("\nexport ", m.index + 1));
      expect(body).toMatch(/\{ write: true|isViewOnlyLogin\(/);
    }
  });
});
