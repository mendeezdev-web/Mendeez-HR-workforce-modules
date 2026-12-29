import { beforeEach, describe, expect, it, vi } from "vitest";

// The sign-in actions from the form to the cookie. Supabase, the database and the browser are stand-ins; the rules, the
// attempt counters, the cookies' signatures and the address check are the real ones.
const SID = "3f2b8c1e-9d4a-4e7b-8a2c-1b2c3d4e5f60";
const world = vi.hoisted(() => ({
  headers: {} as Record<string, string>,
  cookies: new Map<string, string>(),
  users: [] as { email: string; role: string; shop_code: string | null; active: boolean; full_name: string; territory: null }[],
  sid: null as string | null,
  startedFrom: [] as string[],
  sent: [] as string[],
  passwordsAsked: 0,
  mobileOwner: "",
  keys: 0,
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(world.headers),
  cookies: async () => ({
    get: (name: string) => (world.cookies.has(name) ? { value: world.cookies.get(name) } : undefined),
    set: (name: string, value: string) => void world.cookies.set(name, value),
    delete: (name: string) => void world.cookies.delete(name),
  }),
}));
vi.mock("@/lib/access-store", async (real) => ({
  ...(await real<object>()),
  usersSnapshot: () => world.users,
  refreshAccess: async () => {},
  isSignInAllowed: (email: string) => world.users.some((u) => u.email === email && u.active),
}));
vi.mock("@/lib/api/db", () => ({ dbSelect: async () => [], dbInsert: async () => [], dbDelete: async () => {} }));
vi.mock("@/lib/services/user-activity", () => ({ recordEvent: async () => {}, markEnded: () => {}, sessionEnded: async () => false }));
vi.mock("@/lib/services/email-code", () => ({
  sendSignInCode: async (email: string) => (world.sent.push(email), "ok"),
  verifyEmailCode: async (_email: string, code: string) => code === "123456",
  passwordSignIn: async (_email: string, password: string) => (world.passwordsAsked++, password === "right"),
}));
vi.mock("@/lib/services/login-log", async (real) => ({
  ...(await real<object>()),
  startLogin: async (_email: string, _method: string, ip: string) => (world.startedFrom.push(ip), world.sid),
}));
vi.mock("@/lib/services/staff-logins", async (real) => ({ ...(await real<object>()), mobileSignIn: async (_m: string, password: string) => (password === "right" ? world.mobileOwner : "") }));
vi.mock("@/lib/services/staff-passkeys", () => ({
  passkeysOf: async () => Array.from({ length: world.keys }, () => ({})),
  authenticationOptions: async () => ({}),
  verifyAuthentication: async (_email: string, response: { ok?: boolean }) => response.ok === true,
}));

import { CODE_STEP_COOKIE, MAX_ATTEMPTS_PER_LOGIN, MAX_SENDS, SESSION_COOKIE, SHOPS, attempts } from "@/lib/constants";
import { openShortOwner, readSession, readSessionId } from "@/lib/services/auth";
import { loginKeyFinishAction, requestCode, signInWithMobile, signInWithPassword, verifyCode } from "@/lib/actions/login";

const user = (email: string, role: string, shop: string | null = null) => ({ email, role, shop_code: shop, active: true, full_name: "", territory: null });
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const went = async (p: Promise<unknown>) => {
  try {
    return `returned ${JSON.stringify(await p)}`;
  } catch (e) {
    return (e as Error).message.replace("REDIRECT ", "");
  }
};
const signedIn = () => readSession(world.cookies.get(SESSION_COOKIE));
const finishKey = (ok: boolean) => went(loginKeyFinishAction({ ok } as never));

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("AUTH_SECRET", "test-secret-of-sixteen-plus");
  vi.stubEnv("LOGIN_EMAIL", "");
  for (const name of ["BLOCK_ADMIN_PASSWORD", "PASSWORD_OK_EMAILS", "SHOP_PASSWORD_UNTIL", "ADMIN_SIGNIN_IPS", "ADMIN_REQUIRE_KEY", "CF_ACCESS_REQUIRED"]) vi.stubEnv(name, "");
  attempts.clear();
  Object.assign(world, { headers: { "x-vercel-forwarded-for": "198.51.100.2" }, cookies: new Map(), sid: SID, startedFrom: [], sent: [], passwordsAsked: 0, mobileOwner: "", keys: 0 });
  world.users = [user("ata@example.com", "techmaster"), user("fin@example.com", "finance"), user("shop@example.com", "outlet", SHOPS[0].code), user("03001234567@staff.mendeez.local", "staff")];
});

describe("sign-in by code", () => {
  it("signs in, and the email is never in an address", async () => {
    const step1 = await went(requestCode(form({ email: "Fin@example.com" })));
    expect(step1).toBe("/login?step=code");
    expect(world.sent).toEqual(["fin@example.com"]);
    expect(openShortOwner(world.cookies.get(CODE_STEP_COOKIE), "code-step")?.email).toBe("fin@example.com");
    expect(await went(verifyCode(form({ email: "fin@example.com", code: "999999", sent: "1" })))).toBe("/login?step=code&e=code");
    expect(await went(verifyCode(form({ email: "fin@example.com", code: "123456" })))).toBe("/");
    expect(signedIn()).toBe("fin@example.com");
    expect(readSessionId(world.cookies.get(SESSION_COOKIE))).toBe(SID);
    expect(world.cookies.has(CODE_STEP_COOKIE)).toBe(false);
  });

  it("makes no session when the sign-in could not be recorded", async () => {
    world.sid = null;
    expect(await went(verifyCode(form({ email: "fin@example.com", code: "123456" })))).toBe("/login?e=record");
    expect(world.cookies.has(SESSION_COOKIE)).toBe(false);
  });

  it("stops sending codes after the limit, and says the same for an email nobody has", async () => {
    for (const email of ["fin@example.com", "nobody@example.com"]) {
      for (let i = 0; i < MAX_SENDS; i++) expect(await went(requestCode(form({ email })))).toBe("/login?step=code");
      expect(await went(requestCode(form({ email })))).toBe("/login?step=code&e=rate");
    }
    expect(world.sent).toHaveLength(MAX_SENDS);
    // the code already in the inbox still works, and signing in starts the count again
    expect(await went(verifyCode(form({ email: "fin@example.com", code: "123456" })))).toBe("/");
    expect(await went(requestCode(form({ email: "fin@example.com" })))).toBe("/login?step=code");
  });
});

describe("forged headers", () => {
  it("do not give a visitor a new count for each made-up address", async () => {
    const tries: string[] = [];
    for (let i = 0; i < 9; i++) {
      world.headers = { "x-vercel-forwarded-for": "198.51.100.2", "cf-connecting-ip": `10.0.0.${i}`, "x-forwarded-for": `10.0.1.${i}`, "x-real-ip": `10.0.2.${i}` };
      tries.push(await went(verifyCode(form({ email: "fin@example.com", code: "999999" }))));
    }
    expect(tries.at(-1)).toBe("/login?step=code&e=locked");
  });

  it("do not open the network gate, and are not what is logged", async () => {
    vi.stubEnv("ADMIN_SIGNIN_IPS", "203.0.113.7");
    world.headers["cf-connecting-ip"] = "203.0.113.7";
    expect(await went(verifyCode(form({ email: "ata@example.com", code: "123456" })))).toBe("/login?e=network");
    await went(verifyCode(form({ email: "fin@example.com", code: "123456" })));
    expect(world.startedFrom).toEqual(["198.51.100.2"]);
  });
});

describe("the fingerprint step", () => {
  it("cannot be locked by typing its counter's name as an email", async () => {
    world.keys = 1;
    for (let i = 0; i < MAX_ATTEMPTS_PER_LOGIN + 2; i++) {
      world.headers = { "x-vercel-forwarded-for": `10.0.0.${i}` };
      await went(verifyCode(form({ email: "key:ata@example.com", code: "999999" })));
    }
    world.headers = { "x-vercel-forwarded-for": "198.51.100.2" };
    expect(await went(verifyCode(form({ email: "ata@example.com", code: "123456" })))).toBe("/login/key");
    expect(signedIn()).toBeNull();
    expect(await finishKey(false)).toBe('returned {"ok":false}');
    expect(await finishKey(true)).toBe("/");
    expect(signedIn()).toBe("ata@example.com");
  });
});

describe("password and mobile sign-in on the server", () => {
  const password = (email: string) => went(signInWithPassword(form({ email, password: "right" })));
  const mobile = (email: string) => {
    world.mobileOwner = email;
    return went(signInWithMobile(form({ mobile: "0300 1234567", password: "right" })));
  };

  it("refuses head office with the right password, without asking whether it is right", async () => {
    for (const email of ["ata@example.com", "fin@example.com"]) {
      expect(await password(email)).toBe("/login?e=password");
      expect(await mobile(email)).toBe("/login?mode=mobile&e=mobile");
    }
    expect(world.passwordsAsked).toBe(0);
    expect(signedIn()).toBeNull();
  });

  it("keeps staff signing in by mobile, also after the shops' date", async () => {
    vi.stubEnv("SHOP_PASSWORD_UNTIL", "2020-01-01");
    expect(await mobile("03001234567@staff.mendeez.local")).toBe("/");
    expect(signedIn()).toBe("03001234567@staff.mendeez.local");
  });

  it("keeps shops as they are until the date, then asks for the code", async () => {
    expect(await password("shop@example.com")).toBe("/");
    expect(await mobile("shop@example.com")).toBe("/");
    vi.stubEnv("SHOP_PASSWORD_UNTIL", "2020-01-01");
    expect(await password("shop@example.com")).toBe("/login?e=password");
    expect(await mobile("shop@example.com")).toBe("/login?mode=mobile&e=mobile");
    expect(await went(verifyCode(form({ email: "shop@example.com", code: "123456" })))).toBe("/");
  });

  it("BLOCK_ADMIN_PASSWORD=false lets Ata in with a password, still through the fingerprint step", async () => {
    vi.stubEnv("BLOCK_ADMIN_PASSWORD", "false");
    world.keys = 1;
    expect(await password("ata@example.com")).toBe("/login/key");
    expect(signedIn()).toBeNull();
    expect(await finishKey(true)).toBe("/");
    expect(signedIn()).toBe("ata@example.com");
  });
});

describe("while CF_ACCESS_REQUIRED is on", () => {
  it("no sign-in step works for a request without an Access token", async () => {
    vi.stubEnv("CF_ACCESS_REQUIRED", "true");
    const steps = [
      requestCode(form({ email: "fin@example.com" })),
      verifyCode(form({ email: "fin@example.com", code: "123456" })),
      signInWithPassword(form({ email: "shop@example.com", password: "right" })),
      signInWithMobile(form({ mobile: "03001234567", password: "right" })),
      loginKeyFinishAction({} as never),
    ];
    for (const s of steps) expect(await went(s)).toBe("/login?e=front");
    expect(world.sent).toEqual([]);
  });
});
