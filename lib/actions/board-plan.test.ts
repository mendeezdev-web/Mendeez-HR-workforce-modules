import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardPlan } from "@/lib/types";

// The real access rules and the real action, against an in-memory app_config and users table.
const SHOAIB = "finance1@mendeez.com";
const s = vi.hoisted(() => ({ me: "", docs: {} as Record<string, { value: unknown; updated_at: string }>, history: [] as { key: string; by: string }[] }));

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("@/lib/session", () => ({ requireUser: async () => s.me }));
vi.mock("@/lib/access-store", () => ({
  usersSnapshot: () =>
    [["finance1@mendeez.com", "finance"], ["clerk@example.com", "finance"], ["ata@mendeez.com", "techmaster"], ["techmaster@mendeez.com", "techmaster"], ["read@example.com", "head_read"], ["retail@example.com", "retail"]].map(([email, role]) => ({ email, role, full_name: "", shop_code: null, active: true })),
  refreshAccess: async () => {},
  isSignInAllowed: () => true,
}));
vi.mock("@/lib/live/config-history", () => ({ recordConfigChange: async (e: { key: string; by: string }) => (s.history.push(e), true) }));
vi.mock("@/lib/live/app-config", () => ({
  readAppConfigRow: async (key: string) => (s.docs[key] ? { ...structuredClone(s.docs[key]), updated_by: null } : null),
  writeAppConfigIf: async (key: string, value: unknown, _by: string, seen: string | null) => {
    if ((s.docs[key]?.updated_at ?? null) !== seen) return false;
    s.docs[key] = { value: structuredClone(value), updated_at: `v${Number(seen?.slice(1) ?? 0) + 1}` };
    return true;
  },
}));

const { saveBoardPlan } = await import("./board-plan");

const save = async (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [k, v] of Object.entries({ seen: s.docs.board_plan?.updated_at ?? "", ...fields })) form.set(k, v);
  return saveBoardPlan(form).then(() => "", (e: Error) => e.message);
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-31T07:00:00Z"), toFake: ["Date"] });
  s.me = SHOAIB;
  s.history = [];
  s.docs = { targets: { value: { months: { "2026-12": { status: "active", approved: true } } }, updated_at: "v1" } };
});

describe("the company total", () => {
  it("is saved by Shoaib in its own document, with a history line, and the targets stay as they are", async () => {
    const before = structuredClone(s.docs.targets);
    expect(await save({ "total.2027-01": "30,000,000" })).toBe("redirect:/finance/company-target?ok=1");
    expect((s.docs.board_plan.value as BoardPlan).months).toEqual({ "2027-01": { total: 30_000_000, by: SHOAIB, at: "2026-12-31 12:00" } });
    expect(s.history).toMatchObject([{ key: "board_plan", by: SHOAIB }]);
    expect(s.docs.targets).toEqual(before);
    expect(Object.keys(s.docs).sort()).toEqual(["board_plan", "targets"]);
  });

  it.each(["clerk@example.com", "ata@mendeez.com", "techmaster@mendeez.com", "read@example.com", "retail@example.com"])("%s cannot save it", async (email) => {
    s.me = email;
    expect(await save({ "total.2027-01": "30000000" })).toMatch(/e=who|read-only|redirect:\/retail/);
    expect(s.docs.board_plan).toBeUndefined();
  });

  it("refuses a finished month, a wrong amount and a page that is out of date", async () => {
    expect(await save({ "total.2026-11": "30000000" })).toContain("e=same");
    expect(await save({ "total.2027-01": "30" })).toContain("e=amount%3A2027-01");
    await save({ "total.2027-01": "30000000" });
    expect(await save({ seen: "", "total.2027-01": "31000000" })).toContain("e=changed");
    expect((s.docs.board_plan.value as BoardPlan).months["2027-01"].total).toBe(30_000_000);
  });
});
