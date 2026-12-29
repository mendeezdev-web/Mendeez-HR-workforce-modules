import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TieoutLine } from "@/lib/types";

// Who may write a reason, and that a reason only ever adds: the difference and the earlier reasons stay.
const state = { email: "", role: "finance", broken: false };
let lines: Partial<TieoutLine>[] = [];
const added: Record<string, unknown>[] = [];

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/session", () => ({ requireUser: async () => state.email }));
vi.mock("@/lib/access-store", () => ({
  usersSnapshot: () => [{ email: state.email, full_name: "Shoaib", role: state.role, shop_code: null, active: true, territory: null }],
  refreshAccess: async () => {},
  isSignInAllowed: () => true,
}));
vi.mock("@/lib/live/tie-out", () => ({
  readTieoutLines: async (filter: string) => lines.filter((l) => filter === `id=eq.${l.id}` || filter === `day=eq.${l.day}`),
}));
vi.mock("@/lib/api/db", () => ({
  // any other write would fail: the action has no other function to call
  dbInsert: async (table: string, rows: Record<string, unknown>[]) => {
    if (state.broken) throw new Error("down");
    expect(table).toBe("app_tieout_reasons");
    added.push(...rows);
    return rows;
  },
}));

const { explainDifference } = await import("@/lib/actions/tie-out");
const send = async (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return explainDifference(f).then(() => "", (e: Error) => e.message);
};
const line = (id: number, extra: Partial<TieoutLine> = {}): Partial<TieoutLine> => ({ id, day: "2027-01-05", status: "different", counts: true, reasons: [], ...extra });

beforeEach(() => {
  Object.assign(state, { email: "finance@example.com", role: "finance", broken: false });
  added.length = 0;
  const old = { id: 1, reason: "first reason", by_name: "", by_email: "x", at: "" };
  lines = [line(1), line(2), line(3, { reasons: [old] }), line(4, { counts: false }), line(5, { status: "same", counts: false }), line(6, { day: "2027-01-06" })];
});

describe("explaining a difference", () => {
  it("finance writes it, with the name and the login", async () => {
    expect(await send({ id: "1", reason: " Late bill at Ocean " })).toBe("REDIRECT /finance/tie-out?ok=1#day-2027-01-05");
    expect(added).toEqual([{ line_id: 1, reason: "Late bill at Ocean", by_name: "Shoaib", by_email: "finance@example.com" }]);
  });
  it("a tech master cannot explain it away", async () => {
    state.role = "techmaster";
    expect(await send({ id: "1", reason: "Late bill at Ocean" })).toBe("REDIRECT /finance/tie-out?e=role");
    expect(added).toEqual([]);
  });
  it("a role that only looks is refused", async () => {
    state.role = "head_read";
    expect(await send({ id: "1", reason: "Late bill at Ocean" })).toContain("/read-only?why=role");
    expect(added).toEqual([]);
  });
  it("one reason for the whole day covers the open ones only", async () => {
    await send({ id: "1", reason: "Late bill at Ocean", whole_day: "on" });
    expect(added.map((r) => r.line_id)).toEqual([1, 2]);
  });
  it("a second reason is added beside the first", async () => {
    expect(await send({ id: "3", reason: "It was a return" })).toContain("ok=1");
    expect(added.map((r) => r.line_id)).toEqual([3]);
  });
  it.each([["1", "short", "e=short"], ["5", "nothing differs here", "e=gone"], ["99", "no such line", "e=gone"], ["1;x", "a bad number", "e=gone"]])("%s, %s: %s", async (id, reason, want) => {
    expect(await send({ id, reason })).toContain(want);
    expect(added).toEqual([]);
  });
  it("says so when it was not saved", async () => {
    state.broken = true;
    expect(await send({ id: "1", reason: "Late bill at Ocean" })).toContain("e=save");
  });
});
