import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

// A login that only looks (head_read, the retail consultant, the agency) can change nothing. This calls every exported
// server action in the app as such a login, with the real session and access code: each must send it to /read-only before
// it reads its form. An action that is open on purpose is on the list below; a new one that is not listed fails here.

const state = { email: "", role: "head_read" };

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT FOUND");
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "token" }), set: () => {}, delete: () => {} }),
  headers: async () => new Headers({ "next-action": "abc" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/services/auth", async (real) => ({ ...(await real<object>()), readSession: () => state.email, readSessionId: () => "" }));
vi.mock("@/lib/services/login-log", async (real) => ({ ...(await real<object>()), touchLogin: async () => {} }));
vi.mock("@/lib/services/user-activity", async (real) => ({ ...(await real<object>()), sessionEnded: async () => false }));
vi.mock("@/lib/access-store", async (real) => ({
  ...(await real<object>()),
  usersSnapshot: () => [{ email: state.email, full_name: "Looks", role: state.role, shop_code: null, active: true, territory: null }],
  refreshAccess: async () => {},
  isSignInAllowed: () => true,
}));

const ROOT = path.resolve(__dirname, "..");
const files = [...fs.readdirSync(path.join(ROOT, "lib/actions")).map((f) => `lib/actions/${f}`), "app/ecom/_tabs/actions.ts"].filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));

/** Open to a read-only role on purpose, with the reason. Everything else is refused. */
const OPEN: Record<string, string> = {
  // the person's own account and records
  "feedback.ts sendFeedbackAction": "own",
  // looks something up and saves nothing
  "actions.ts addDemandLine": "reads",
  "outlet-demand.ts checkBarcodeDemand": "reads",
  "reward-bill.ts checkRewardBill": "reads",
  // the person's own task: the action checks they gave it or were given it
  "tasks.ts createTask": "mine",
  "tasks.ts saveTask": "mine",
  "tasks.ts moveTask": "mine",
  "tasks.ts commentTask": "mine",
  "tasks.ts linkTask": "mine",
};
/** Before sign-in, so there is no login to refuse. */
const SIGN_IN = "login.ts";

const listed: string[] = [];

beforeEach(() => {
  state.email = "looks@example.com";
  vi.stubGlobal("fetch", async () => {
    throw new Error("NETWORK");
  });
});

const run = async (fn: (...a: unknown[]) => unknown) => {
  try {
    const out = await fn(new FormData(), new FormData());
    return `returned ${JSON.stringify(out)?.slice(0, 80)}`;
  } catch (e) {
    return (e as Error).message;
  }
};

describe.each(files.filter((f) => path.basename(f) !== SIGN_IN))("%s", (file) => {
  it("refuses a read-only login on every action", async () => {
    const mod = (await import(/* @vite-ignore */ pathToFileURL(path.join(ROOT, file)).href)) as Record<string, unknown>;
    const src = fs.readFileSync(path.join(ROOT, file), "utf8");
    const passed: string[] = [];
    for (const [name, fn] of Object.entries(mod)) {
      if (typeof fn !== "function") continue;
      const id = `${path.basename(file)} ${name}`;
      const at = src.indexOf(`function ${name}(`);
      const body = src.slice(at, src.indexOf("\nexport ", at) === -1 ? undefined : src.indexOf("\nexport ", at));
      // an own-account action says { own: true } in its own guard
      if (OPEN[id] || /\{ own: true/.test(body)) {
        listed.push(id);
        continue;
      }
      const said = await run(fn as (...a: unknown[]) => unknown);
      if (said !== "REDIRECT /read-only?why=role") passed.push(`${name}: ${said}`);
    }
    expect(passed).toEqual([]);
  }, 60_000);
});

it("every exception on the list still exists", () => {
  expect(Object.keys(OPEN).filter((id) => !listed.includes(id))).toEqual([]);
});

describe("the refusal and its exceptions", () => {
  it.each(["head_read", "retail_consultant"])("%s", async (role) => {
    state.role = role;
    const { requireUser, sessionEmail } = await import("@/lib/session");
    await expect(requireUser()).rejects.toThrow("/read-only?why=role");
    await expect(requireUser({ power: "roster_editor" })).rejects.toThrow("/read-only?why=role");
    await expect(requireUser({ own: true })).resolves.toBe(state.email);
    expect(await sessionEmail({ write: true })).toBeNull();
    expect(await sessionEmail()).toBe(state.email);
    state.role = "head_read";
  });
  it("Asher keeps the roster through a named power, and nothing else", async () => {
    state.email = "systems@mendeez.com";
    const { requireUser } = await import("@/lib/session");
    await expect(requireUser({ power: "roster_editor" })).resolves.toBe(state.email);
    await expect(requireUser({ power: "finance_head" })).rejects.toThrow("/read-only?why=role");
    await expect(requireUser()).rejects.toThrow("/read-only?why=role");
  });
});
