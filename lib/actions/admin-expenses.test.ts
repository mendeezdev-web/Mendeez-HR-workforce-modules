import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminExpense, AdminExpenseMonth } from "@/lib/types";

const who = { email: "" };
const docs = new Map<string, AdminExpenseMonth>();
const store = { down: false };
const PEOPLE: Record<string, string> = { "maker@example.com": "hr", "other@example.com": "hr", "finance1@mendeez.com": "finance", "tech@example.com": "techmaster", "ata@mendeez.com": "techmaster" };

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/session", () => ({ requireUser: async () => who.email }));
vi.mock("@/lib/access-store", () => ({
  usersSnapshot: () => Object.entries(PEOPLE).map(([email, role]) => ({ email, full_name: email.split("@")[0], role, shop_code: null, active: true })),
  refreshAccess: async () => {},
  isSignInAllowed: () => true,
}));
vi.mock("@/lib/live/app-config", () => ({
  readAppConfigRow: async (key: string) => (docs.has(key) ? { value: structuredClone(docs.get(key)), updated_at: "t", updated_by: null } : null),
  writeAppConfigIf: async (key: string, value: AdminExpenseMonth) => (docs.set(key, structuredClone(value)), true),
}));
vi.mock("@/lib/api/db", () => ({
  dbSelect: async () => {
    if (store.down) throw new Error("app_config read failed (500)");
    return [...docs.values()].map((value) => ({ value }));
  },
}));

const { addExpenseAction, decideExpenseAction, postExpenseAction, sendDraftsAction } = await import("@/lib/actions/admin-expenses");
const { seesExpense, waitingCount, waitingEntries } = await import("@/lib/services/admin-expenses");
const { pktToday } = await import("@/lib/services/dates");

const send = async (action: (f: FormData) => Promise<unknown>, fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return action(f).then(() => "", (e: Error) => e.message);
};
const entry = (id: string, date: string, status: AdminExpense["status"], extra: Partial<AdminExpense> = {}): AdminExpense => ({ id, date, title: "AC repair", amount: 1000, head: "repair", by: "maker@example.com", by_name: "maker", at: `${date}T08:00:00Z`, status, ...extra });
const put = (e: AdminExpense) => {
  const key = `admin_expenses:${e.date.slice(0, 7)}`;
  docs.set(key, { ...docs.get(key), [e.id]: e });
};
const read = (month: string, id: string) => docs.get(`admin_expenses:${month}`)?.[id];

beforeEach(() => {
  docs.clear();
  store.down = false;
  who.email = "ata@mendeez.com";
  vi.stubEnv("LOGIN_EMAIL", "owner@example.com");
});

describe("admin expenses", () => {
  it("a waiting entry stays in Ata's queue whatever its age, and can still be decided", async () => {
    put(entry("old", "2024-01-15", "waiting"));
    put(entry("new", "2026-12-01", "waiting"));
    expect((await waitingEntries()).map((e) => e.id)).toEqual(["old", "new"]);
    expect(await waitingCount("ata@mendeez.com")).toEqual({ n: 2, amount: 2000 });
    expect(await send(decideExpenseAction, { month: "2024-01", id: "old", decision: "approved" })).toContain("ok=approved");
    expect(read("2024-01", "old")?.status).toBe("approved");
  });
  it("a queue that cannot be read is not called empty", async () => {
    store.down = true;
    await expect(waitingEntries()).rejects.toThrow();
    expect(await waitingCount("ata@mendeez.com")).toBeNull();
  });
  it.each(["", "yes", "Approved", "draft", "waiting"])("accepts only approved or rejected, not %j", async (decision) => {
    put(entry("x", "2026-12-01", "waiting"));
    expect(await send(decideExpenseAction, { month: "2026-12", id: "x", decision, note: "because" })).toContain("e=decision");
    expect(read("2026-12", "x")?.status).toBe("waiting");
  });
  it("one line is at most Rs 5,000,000, also for a draft saved earlier", async () => {
    who.email = "maker@example.com";
    const day = pktToday();
    const line = { date: day, title: "Lift repair", head: "repair" };
    expect(await send(addExpenseAction, { ...line, amount: "5,000,001" })).toContain("e=amount");
    expect(await send(addExpenseAction, { ...line, amount: "5,000,000" })).toContain("ok=added");
    put(entry("big", day, "draft", { amount: 9_000_000 }));
    expect(await send(sendDraftsAction, { month: day.slice(0, 7) })).toContain("e=amount");
    expect(await waitingEntries()).toEqual([]);
  });
  it("only the maker, Ata and finance see an entry, and a draft only its maker", async () => {
    const e = entry("x", "2026-12-01", "approved");
    expect(Object.keys(PEOPLE).filter((p) => seesExpense(e, p))).toEqual(["maker@example.com", "finance1@mendeez.com", "ata@mendeez.com"]);
    expect(Object.keys(PEOPLE).filter((p) => seesExpense({ ...e, status: "draft" }, p))).toEqual(["maker@example.com"]);
    put(entry("w", "2026-12-01", "waiting"));
    expect(await waitingCount("other@example.com")).toEqual({ n: 0, amount: 0 });
  });
  it("finance marks an approved entry as posted, with the voucher, and a correction keeps the old number", async () => {
    put(entry("x", "2026-12-01", "approved"));
    put(entry("w", "2026-12-01", "waiting"));
    who.email = "maker@example.com";
    expect(await send(postExpenseAction, { month: "2026-12", id: "x", voucher: "PV-100" })).toMatch(/read-only|finance|REDIRECT/);
    who.email = "tech@example.com";
    expect(await send(postExpenseAction, { month: "2026-12", id: "x", voucher: "PV-100" })).toContain("e=finance-only");
    expect(read("2026-12", "x")?.posted).toBeUndefined();
    who.email = "finance1@mendeez.com";
    expect(await send(postExpenseAction, { month: "2026-12", id: "x", voucher: "?" })).toContain("e=voucher");
    expect(await send(postExpenseAction, { month: "2026-12", id: "w", voucher: "PV-100" })).toContain("e=gone");
    expect(await send(postExpenseAction, { month: "2026-12", id: "x", voucher: "pv-100" })).toContain("ok=posted");
    await send(postExpenseAction, { month: "2026-12", id: "x", voucher: "PV-101" });
    expect(read("2026-12", "x")).toMatchObject({ posted: { voucher: "PV-101", by: "finance1@mendeez.com" }, posted_before: [{ voucher: "PV-100" }] });
  });
});
