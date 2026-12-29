import { beforeEach, describe, expect, it, vi } from "vitest";

// The write switch at the guard every action goes through: a save from a closed module is sent to /read-only, a page
// open (no next-action header) is not, and an action of another module is not touched.

let actionCall = true;
let closed = "";
let accessRequired = false;
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "tok" }) }),
  headers: async () => ({ has: (n: string) => n === "next-action" && actionCall, get: () => null }),
}));
vi.mock("@/lib/services/auth", () => ({ readSession: () => "a@x.com", readSessionId: () => "" }));
vi.mock("@/lib/services/login-log", () => ({ touchLogin: async () => {} }));
vi.mock("@/lib/services/user-activity", () => ({ sessionEnded: async () => false }));
vi.mock("@/lib/access-store", () => ({ refreshAccess: async () => {}, isSignInAllowed: () => true, usersSnapshot: () => [] }));
vi.mock("@/lib/config", () => ({
  getConfig: () => ({ shopWritesOpen: true, readonlyModules: closed ? closed.split(",") : [], accessRequired }),
}));

const { requireUser, sessionEmail } = await import("@/lib/session");

beforeEach(() => {
  actionCall = true;
  closed = "";
  accessRequired = false;
});

describe("a request that did not come through Cloudflare Access", () => {
  it("is served until CF_ACCESS_REQUIRED is on, then refused even with a good session", async () => {
    await expect(requireUser()).resolves.toBe("a@x.com");
    accessRequired = true;
    await expect(requireUser()).rejects.toThrow("REDIRECT /login?e=front");
    await expect(requireUser({ own: true })).rejects.toThrow("REDIRECT /login?e=front");
    expect(await sessionEmail()).toBeNull();
  });
});

describe("requireUser with a module", () => {
  it("lets a save through when nothing is closed", async () => {
    await expect(requireUser({ module: "outlets", area: "outlets:cash" })).resolves.toBe("a@x.com");
  });
  it("refuses a save from a closed module", async () => {
    closed = "outlets";
    await expect(requireUser({ module: "outlets" })).rejects.toThrow("REDIRECT /read-only?why=module&m=outlets");
  });
  it("names the closed area when only that area is closed", async () => {
    closed = "outlets:cash";
    await expect(requireUser({ module: "outlets", area: "outlets:cash" })).rejects.toThrow("m=outlets%3Acash");
  });
  it("leaves the other areas of the module open", async () => {
    closed = "outlets:cash";
    await expect(requireUser({ module: "outlets", area: "outlets:walk" })).resolves.toBe("a@x.com");
    await expect(requireUser({ module: "outlets" })).resolves.toBe("a@x.com");
  });
  it("closes the petty box with the cash book: they are one book with one switch", async () => {
    closed = "outlets:cash";
    await expect(requireUser({ module: "outlets", area: "outlets:petty" })).rejects.toThrow("/read-only?why=module");
  });
  it("leaves other modules open", async () => {
    closed = "outlets";
    await expect(requireUser({ module: "warehouse" })).resolves.toBe("a@x.com");
  });
  it("still opens the screen: only a save (server action) is refused", async () => {
    closed = "outlets";
    actionCall = false;
    await expect(requireUser({ module: "outlets" })).resolves.toBe("a@x.com");
  });
  it("keeps a person's own-account action open", async () => {
    closed = "outlets";
    await expect(requireUser({ own: true, module: "outlets" })).resolves.toBe("a@x.com");
  });
});

describe("sessionEmail for a route that saves", () => {
  it("answers nothing for a closed module", async () => {
    closed = "outlets";
    expect(await sessionEmail({ write: true, module: "outlets" })).toBeNull();
  });
  it("answers for a read, or another module", async () => {
    closed = "outlets";
    expect(await sessionEmail({ module: "outlets" })).toBe("a@x.com");
    expect(await sessionEmail({ write: true, module: "warehouse" })).toBe("a@x.com");
  });
});
