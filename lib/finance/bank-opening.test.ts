import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkOpening, planOpenings } from "./bank-opening";

const who = { email: "f@x", role: "finance" };
const store = { value: null as unknown, at: null as string | null, raced: false, history: [] as Record<string, unknown>[] };
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(decodeURIComponent(url.replace(/\+/g, " ")));
  },
}));
vi.mock("@/lib/session", () => ({ requireUser: async () => who.email }));
vi.mock("@/lib/access-store", () => ({ usersSnapshot: () => [{ email: who.email, full_name: "P", role: who.role, shop_code: null, active: true }], refreshAccess: async () => {}, isSignInAllowed: () => true }));
vi.mock("@/lib/live/app-config", async (real) => ({
  ...(await real<object>()),
  readAppConfigRow: async () => (store.value ? { value: store.value, updated_at: store.at, updated_by: null } : null),
  writeAppConfigIf: async (_k: string, value: unknown, _by: string, seen: string | null) => {
    if (store.raced || seen !== store.at) return false;
    Object.assign(store, { value, at: "t2" });
    return true;
  },
}));
vi.mock("@/lib/live/config-history", async (real) => ({ ...(await real<object>()), recordConfigChange: async (e: Record<string, unknown>) => (store.history.push(e), true) }));
const { saveOpeningsAction } = await import("@/lib/actions/bank");
const save = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return saveOpeningsAction(f).then(() => "", (e: Error) => e.message);
};

beforeEach(() => {
  who.role = "finance";
  Object.assign(store, { value: null, at: null, raced: false, history: [] });
});

describe("opening balances", () => {
  it("checks the date and the figure", () => {
    const t = "2026-12-29";
    expect(checkOpening("hbl", "2026-11-01", "1,397,009.50", "statement", t)).toEqual({ ok: true, opening: { date: "2026-11-01", amount: 1397009.5, source: "statement" } });
    expect(checkOpening("hbl", "2026-11-01", "-20", "", t)).toMatchObject({ ok: true, opening: { amount: -20 } });
    for (const [d, a] of [["", "5"], ["2026-12-30", "5"], ["2026-11-01", ""], ["2026-11-01", "about 5"]]) expect(checkOpening("hbl", d, a, "", t).ok).toBe(false);
  });
  it("brings across only banks with none here, and shows the ones that differ", () => {
    const old = { hbl: { date: "2026-11-01", amount: 100, source: "x" }, hmb: { date: "2026-11-01", amount: 7 }, dex: { date: "soon", amount: 1 } };
    const p = planOpenings(old, { hmb: { date: "2026-11-01", amount: 9 } }, "2026-12-29");
    expect(p.add).toEqual({ hbl: { date: "2026-11-01", amount: 100, source: "old dashboard: x" } });
    expect(p.differ.map((d) => [d.bank, d.old.amount, d.here.amount])).toEqual([["hmb", 7, 9]]);
    expect(p.bad).toHaveLength(1);
    expect(planOpenings(undefined, {}, "2026-12-29")).toEqual({ add: {}, differ: [], bad: [] });
  });
  it("saves the banks typed, keeps the others, and keeps the change in the history", async () => {
    Object.assign(store, { value: { hmb: { date: "2026-11-01", amount: 9 } }, at: "t1" });
    expect(await save({ date_hbl: "2026-11-01", amount_hbl: "100", source_hbl: "page 1" })).toContain("done=Opening balances saved");
    expect(store.value).toEqual({ hmb: { date: "2026-11-01", amount: 9 }, hbl: { date: "2026-11-01", amount: 100, source: "page 1" } });
    expect(store.history).toMatchObject([{ key: "bank_opening", by: "f@x", before: { hmb: { amount: 9 } } }]);
  });
  it("saves nothing on a bad figure, a race, or a login outside finance", async () => {
    expect(await save({ date_hbl: "2026-11-01", amount_hbl: "100", date_hmb: "2026-11-01", amount_hmb: "x" })).toContain("Nothing was saved");
    store.raced = true;
    expect(await save({ date_hbl: "2026-11-01", amount_hbl: "100" })).toContain("at the same time");
    store.raced = false;
    who.role = "production";
    await save({ date_hbl: "2026-11-01", amount_hbl: "100" });
    expect(store.value).toBeNull();
  });
});
