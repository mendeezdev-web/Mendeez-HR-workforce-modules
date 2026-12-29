import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClearAct, Clear } from "@/lib/types";

// Hand clears on Finance > Courier: finance only, on the record or not at all, and one person per item.
const who = { email: "", role: "finance" };
const store = { clears: {} as Record<string, Clear>, log: [] as ClearAct[], fault: "" as "" | "read" | "write" | "not-ready" };
const item = (key: string, amount: number, now = "return_not_posted") => ({ key, now, amount, status: "pending", awaiting: false, courier: "PostEX" });

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${decodeURIComponent(url.replace(/\+/g, " "))}`);
  },
}));
vi.mock("@/lib/session", () => ({ requireUser: async () => who.email }));
vi.mock("@/lib/access-store", () => ({ usersSnapshot: () => [{ email: who.email, full_name: "P", role: who.role, shop_code: null, active: true }], refreshAccess: async () => {}, isSignInAllowed: () => true }));
vi.mock("@/lib/api/db", async (real) => ({
  ...(await real<object>()),
  dbSelect: async (table: string) => {
    if (table === "app_courier_clears") return Object.entries(store.clears).map(([key, doc]) => ({ key, doc }));
    if (table === "app_courier_clear_log") {
      if (store.fault === "read") throw new Error("app_courier_clear_log read failed (500)");
      return store.log.filter((l) => l.act === "clear" && l.doc?.awaiting).map((l) => ({ key: l.key }));
    }
    return [];
  },
  // what supabase/migrations/0023_finance_guards.sql does, in one step
  dbRpc: async (_fn: string, { p_rows }: { p_rows: ClearAct[] }) => {
    if (store.fault === "write") throw new Error("rpc app_courier_clear_acts failed (500)");
    if (store.fault === "not-ready") throw new Error('rpc app_courier_clear_acts failed (404): {"code":"PGRST202"}');
    const done: string[] = [];
    for (const r of JSON.parse(JSON.stringify(p_rows)) as ClearAct[]) {
      const now = store.clears[r.key];
      if (r.act === "clear" ? now : !now || now.at !== r.seen) continue;
      if (r.doc) store.clears[r.key] = r.doc;
      else delete store.clears[r.key];
      store.log.push(r);
      done.push(r.key);
    }
    return done;
  },
}));
const pending = { items: [item("A1", 500), item("A2", 700)] };
vi.mock("@/lib/live/courier-recon", async (real) => ({ ...(await real<object>()), pendingItems: async () => pending }));

const { approveClearAction, clearPendingAction, reopenAction } = await import("@/lib/actions/courier");
const send = async (action: (f: FormData) => Promise<void>, fields: Record<string, string>, keys: string[] = []) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  for (const k of keys) f.append("key", k);
  return action(f).then(() => "", (e: Error) => e.message);
};
const clear = (keys: string[]) => send(clearPendingAction, { reason: "checked with the courier" }, keys);

beforeEach(() => {
  Object.assign(who, { email: "fin@example.com", role: "finance" });
  Object.assign(store, { clears: {}, log: [], fault: "" });
  pending.items = [item("A1", 500), item("A2", 700)];
  vi.stubEnv("LOGIN_EMAIL", "owner@example.com");
});

describe("a hand clear", () => {
  it("is saved with its record", async () => {
    expect(await clear(["A1", "A2"])).toContain("2 cleared");
    expect(store.log.map((l) => [l.act, l.key, l.by])).toEqual([["clear", "A1", "fin@example.com"], ["clear", "A2", "fin@example.com"]]);
  });
  it.each([["read", "could not be read or written"], ["write", "could not be read or written"], ["not-ready", "0023_finance_guards.sql"]] as const)("is refused when the record fails (%s)", async (fault, says) => {
    store.fault = fault;
    const said = await clear(["A1"]);
    expect(said).toContain("error=Nothing was changed");
    expect(said).toContain(says);
    expect(store.clears).toEqual({});
  });
  it("goes to one person: the second is told, and the first one's words stay", async () => {
    await clear(["A1"]);
    who.email = "second@example.com";
    expect(await clear(["A1"])).toContain("Someone else cleared these");
    expect(await clear(["A1", "A2"])).toContain("1 cleared, 1 left out");
    expect(store.clears.A1.by).toBe("fin@example.com");
  });
  it.each([["tech@example.com", "techmaster"], ["owner@example.com", "owner"]])("is not for %s", async (email, role) => {
    Object.assign(who, { email, role });
    expect(await clear(["A1"])).toContain("Only finance clears");
    expect(await send(reopenAction, { key: "A1", reason: "wrong one" })).toContain("Only finance clears");
    expect(store.clears).toEqual({});
  });
  it("over the limit it still waits for the finance head, who approves it once", async () => {
    pending.items = [item("B1", 20_000, "delivered_but_return_posted")];
    expect(await clear(["B1"])).toContain("0 cleared, 1 waiting for the finance head");
    expect(await send(approveClearAction, { approve: "yes" }, ["B1"])).toContain("Only the finance head");
    who.email = "finance1@mendeez.com";
    expect(await send(approveClearAction, { approve: "yes" }, ["B1"])).toContain("1 approved");
    expect(store.clears.B1.approved?.by).toBe("finance1@mendeez.com");
    expect(await send(approveClearAction, { approve: "yes" }, ["B1"])).toContain("None of these is waiting");
  });
});
