import { beforeEach, describe, expect, it, vi } from "vitest";

// Saving the audited accounts: signed, by finance, never dropping a month unasked, and always with a line in the history.
const who = { email: "f@x", role: "finance" };
const doc = (months: string[], net = 1) => ({ monthly: Object.fromEntries([["month", months], ...["net_sales", "gross_profit", "operating_profit", "net"].map((l) => [l, months.map(() => net)])]) });
const store = { value: doc(["2026-04", "2026-05"]) as unknown, at: "t1", history: [] as Record<string, unknown>[], fault: "" };

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/session", () => ({ requireUser: async () => who.email }));
vi.mock("@/lib/access-store", () => ({ usersSnapshot: () => [{ email: who.email, full_name: "P", role: who.role, shop_code: null, active: true }], refreshAccess: async () => {}, isSignInAllowed: () => true }));
vi.mock("@/lib/live/app-config", async (real) => ({
  ...(await real<object>()),
  readAppConfigRow: async () => {
    if (store.fault === "read") throw new Error("down");
    return { value: store.value, updated_at: store.at, updated_by: null };
  },
}));
vi.mock("@/lib/api/db", async (real) => ({
  ...(await real<object>()),
  // what supabase/migrations/0024_finance_imports.sql does, in one step
  dbRpc: async (_fn: string, a: { p_doc: unknown; p_seen: string | null; p_row: Record<string, unknown> }) => {
    if (store.fault === "not-ready") throw new Error('rpc app_audited_save failed (404): {"code":"PGRST202"}');
    if (store.fault === "write") throw new Error("rpc app_audited_save failed (500)");
    if (store.fault === "race" || a.p_seen !== store.at) return false;
    store.value = a.p_doc;
    store.at += "+";
    store.history.push(a.p_row);
    return true;
  },
}));

const old = { file: null as unknown };
vi.mock("@/lib/live/old-dashboard", () => ({ oldJson: async () => old.file }));

const { checkAuditedUpload, readOldClosedMonths, saveAuditedUpload } = await import("@/lib/actions/finance-audited");
const save = (body: unknown, extra: Record<string, string> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ data: JSON.stringify(body), kind: "json", seen: "t1", file: "accounts.json", signed: "on", ...extra })) f.set(k, v);
  return saveAuditedUpload(f).then(() => "", (e: Error) => e.message);
};

beforeEach(() => {
  who.role = "finance";
  Object.assign(store, { value: doc(["2026-04", "2026-05"]), at: "t1", history: [], fault: "" });
});

describe("saveAuditedUpload", () => {
  it("saves signed accounts with a history line saying what changed", async () => {
    expect(await save(doc(["2026-04", "2026-05", "2026-06"]))).toContain("saved=1");
    expect(store.history).toHaveLength(1);
    expect(store.history[0]).toMatchObject({ by: "f@x", file: "accounts.json", months: 3, added: ["2026-06"], changed: [], dropped: [] });
  });
  it("refuses accounts nobody says are signed", async () => {
    expect(await save(doc(["2026-04", "2026-05"], 2), { signed: "" })).toContain("e=signed");
    expect(store.at).toBe("t1");
  });
  it("refuses a file that drops a month, unless that was ticked", async () => {
    expect(await save(doc(["2026-05", "2026-06"]))).toContain("e=drop");
    expect(store.history).toEqual([]);
    expect(await save(doc(["2026-05", "2026-06"]), { drop: "on" })).toContain("saved=1");
    expect(store.history[0]).toMatchObject({ dropped: ["2026-04"] });
  });
  it("refuses when somebody saved after the check, before or during the save", async () => {
    expect(await save(doc(["2026-04", "2026-05"], 2), { seen: "t0" })).toContain("e=changed");
    store.fault = "race";
    expect(await save(doc(["2026-04", "2026-05"], 2))).toContain("e=changed");
    expect(store.history).toEqual([]);
  });
  it("saves nothing without the history, and says why", async () => {
    store.fault = "not-ready";
    expect(await save(doc(["2026-04", "2026-05"], 2))).toContain("e=not-ready");
    store.fault = "write";
    expect(await save(doc(["2026-04", "2026-05"], 2))).toContain("e=save");
    store.fault = "read";
    expect(await save(doc(["2026-04", "2026-05"], 2))).toContain("e=save");
  });
  it("is for finance", async () => {
    who.role = "production";
    expect(await save(doc(["2026-04", "2026-05"], 2))).not.toContain("saved=1");
    expect(store.at).toBe("t1");
  });
});

describe("checkAuditedUpload", () => {
  it("says what the file would do, and refuses to guess when the stored accounts cannot be read", async () => {
    expect(await checkAuditedUpload(JSON.stringify(doc(["2026-05"])), "json")).toMatchObject({ ok: true, seen: "t1", plan: { dropped: ["2026-04"] } });
    store.fault = "read";
    expect(await checkAuditedUpload(JSON.stringify(doc(["2026-05"])), "json")).toMatchObject({ ok: false });
  });
});

describe("readOldClosedMonths", () => {
  const closed = { net_sales: 9, gross_profit: 5, ebit: 3, net_profit: 2, _closed: true };
  it("gives only the months that are missing here, and saves nothing", async () => {
    old.file = { fy2627_months_shoaib: { "2026-05": closed, "2026-06": closed } };
    const res = await readOldClosedMonths();
    expect(res).toMatchObject({ ok: true, months: [{ month: "2026-06", net: 2 }] });
    expect(await checkAuditedUpload((res as { text: string }).text, "sheet")).toMatchObject({ ok: true, plan: { added: ["2026-06"], changed: [], dropped: [] } });
    expect(store.history).toEqual([]);
  });
  it("says so when there is no file, or nothing new in it", async () => {
    old.file = null;
    expect(await readOldClosedMonths()).toMatchObject({ ok: false, error: expect.stringContaining("no file") });
    old.file = { fy2627_months_shoaib: { "2026-05": closed } };
    expect(await readOldClosedMonths()).toMatchObject({ ok: false, error: expect.stringContaining("no closed month") });
  });
  it("is for finance only", async () => {
    who.role = "outlet";
    await expect(readOldClosedMonths()).rejects.toThrow("REDIRECT");
  });
});
