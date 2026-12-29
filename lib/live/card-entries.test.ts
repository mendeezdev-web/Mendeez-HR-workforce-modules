import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CardEntriesDoc, CardEntry } from "@/lib/types";

const store = { doc: { entries: [] } as CardEntriesDoc };
const PEOPLE: Record<string, [name: string, role: string]> = {
  "maker@example.com": ["Maker", "ecom_finance"],
  "checker@example.com": ["Checker", "finance"],
  "tech@example.com": ["Tech", "techmaster"],
};
vi.mock("next/navigation", () => ({ redirect: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/access-store", () => ({
  usersSnapshot: () => Object.entries(PEOPLE).map(([email, [full_name, role]]) => ({ email, full_name, role, shop_code: null, active: true })),
  refreshAccess: async () => {},
  isSignInAllowed: () => true,
}));
vi.mock("@/lib/live/app-config", () => ({
  readAppConfigRow: async () => ({ value: structuredClone(store.doc), updated_at: "t", updated_by: null }),
  writeAppConfigIf: async (_k: string, value: CardEntriesDoc) => (void (store.doc = value), true),
}));

const { addEntry, canReviewCard, editEntry, reviewEntry } = await import("@/lib/live/card-entries");
const fields = { kind: "charge" as const, d: "2026-12-01", desc: "FACEBOOK", usd: 10, pkr: null, note: "" };
const get = (id: string) => store.doc.entries.find((e) => e.id === id) as CardEntry;

beforeEach(() => {
  store.doc = { entries: [] };
});

describe("reviewing card entries", () => {
  it("the maker cannot review, reopen or query their own entry; somebody else can", async () => {
    const id = await addEntry(fields, "Maker", false, "maker@example.com");
    for (const act of ["review", "query", "reopen"] as const) await expect(reviewEntry([id], act, "Maker", "maker@example.com", "why")).rejects.toThrow("somebody else in finance");
    expect(get(id).reviewed_at).toBeUndefined();
    expect(await reviewEntry([id], "review", "Checker", "checker@example.com")).toEqual({ n: 1, own: 0 });
    expect(get(id).reviewed_by).toBe("Checker");
  });
  it("changing an entry makes it one's own", async () => {
    const id = await addEntry(fields, "Maker", false, "maker@example.com");
    await editEntry(id, { ...fields, usd: 12 }, "Checker", "checker@example.com");
    await expect(reviewEntry([id], "review", "Checker", "checker@example.com")).rejects.toThrow("somebody else");
    await expect(reviewEntry([id], "review", "Maker", "maker@example.com")).rejects.toThrow("somebody else");
  });
  it("in a batch the others are reviewed and the person's own are left", async () => {
    const mine = await addEntry(fields, "Maker", false, "maker@example.com");
    const theirs = await addEntry({ ...fields, usd: 20 }, "Checker", false, "checker@example.com");
    expect(await reviewEntry([mine, theirs], "review", "Maker", "maker@example.com")).toEqual({ n: 1, own: 1 });
    expect([get(mine).reviewed_at, !!get(theirs).reviewed_at]).toEqual([undefined, true]);
  });
  it("an entry made before logins were kept is told apart by name", async () => {
    store.doc = { entries: [{ id: "CE-1", ...fields, by: "Maker", at: "2026-11-01T00:00:00Z" }] };
    await expect(reviewEntry(["CE-1"], "review", "Maker", "maker@example.com")).rejects.toThrow("somebody else");
    expect(await reviewEntry(["CE-1"], "review", "Checker", "checker@example.com")).toEqual({ n: 1, own: 0 });
  });
  it("finance reviews, a tech login does not", () => {
    expect(Object.keys(PEOPLE).filter(canReviewCard)).toEqual(["maker@example.com", "checker@example.com"]);
  });
});
