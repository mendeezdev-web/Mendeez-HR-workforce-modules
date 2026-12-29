import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AedDoc, AedRow } from "@/lib/types";

const PEOPLE: Record<string, string> = { "maker@example.com": "Maker", "checker@example.com": "Checker" };
const store = { doc: {} as AedDoc };
vi.mock("next/navigation", () => ({ redirect: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/access-store", () => ({
  usersSnapshot: () => Object.entries(PEOPLE).map(([email, full_name]) => ({ email, full_name, role: "finance", shop_code: null, active: true })),
  refreshAccess: async () => {},
  isSignInAllowed: () => true,
}));
vi.mock("@/lib/live/app-config", () => ({
  readAppConfigRow: async () => ({ value: structuredClone(store.doc), updated_at: "t", updated_by: null }),
  writeAppConfigIf: async (_k: string, value: AedDoc) => (void (store.doc = value), true),
}));
const { reviewRows } = await import("@/lib/live/aed-vendors");
const row = (id: string, by: string, more: Partial<AedRow> = {}): AedRow => ({ id, vendor: "V", d: "2026-12-01", kind: "debit", desc: "FACEBOOK", aed: 10, ref: "", pkr: null, src: "typed", note: "", by, at: "t", ...more });

beforeEach(() => {
  store.doc = { vendors: [], rates: [], rows: [row("A", "Maker"), row("B", "Other"), row("C", "Other", { edited_by: "Maker" })] };
});

describe("reviewing AED card rows", () => {
  it("leaves the rows a person entered or changed for somebody else", async () => {
    expect(await reviewRows(["A", "B", "C"], "review", "Maker", "maker@example.com")).toEqual({ n: 1, own: 2 });
    expect(store.doc.rows.map((r) => r.reviewed_by)).toEqual([undefined, "Maker", undefined]);
    await expect(reviewRows(["A"], "review", "Maker", "maker@example.com")).rejects.toThrow("somebody else in finance");
    expect(await reviewRows(["A", "C"], "review", "Checker", "checker@example.com")).toEqual({ n: 2, own: 0 });
  });
});
