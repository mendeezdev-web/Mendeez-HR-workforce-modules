import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BillingDoc } from "@/lib/types";

// The stored ledger and its version stamp. Each successful write moves the stamp, as the database does.
const store = vi.hoisted(() => ({ doc: null as unknown, stamp: 1, beforeWrite: null as null | (() => void) }));

vi.mock("@/lib/access", () => ({ canOpen: () => true, canWriteFinance: (e: string) => e.startsWith("fin"), person: (e: string) => ({ role: e.startsWith("fin") ? "finance" : "ecom_ops" }) }));
const history = vi.hoisted(() => [] as { by: string; before: unknown; after: unknown }[]);
vi.mock("./config-history", () => ({ recordConfigChange: async (e: { by: string; before: unknown; after: unknown }) => { history.push(e); return true; } }));
vi.mock("./card-ledger", () => ({ currentSummary: async () => null }));
vi.mock("./app-config", () => ({
  readAppConfig: async () => store.doc,
  readAppConfigRow: async () => (store.doc ? { value: structuredClone(store.doc), updated_at: String(store.stamp), updated_by: null } : null),
  writeAppConfigIf: async (_key: string, value: unknown, _by: string, seen: string | null) => {
    const hook = store.beforeWrite;
    store.beforeWrite = null;
    hook?.();
    if (seen !== String(store.stamp)) return false;
    store.doc = value;
    store.stamp++;
    return true;
  },
}));

import { addBillingLine, updateBillingLine } from "./ecom-spend";

const line = (id: number, platform: string) => ({ id, department: "ecom", platform, category: "subscription", amount: null, currency: "PKR", billing_cycle: "monthly", status: "active", notes: null, budget_pkr: 1000 });
const ledger = () => store.doc as BillingDoc;

beforeEach(() => {
  store.doc = { schema_version: 1, department: "ecom", next_id: 3, items: [line(1, "Klaviyo"), line(2, "Judge.me")] };
  store.stamp = 1;
  store.beforeWrite = null;
});

describe("billing saves when two people save at once", () => {
  it("keeps the other person's change and applies this one on top", async () => {
    // someone else changes line 2 after this save has read the ledger and before it writes
    store.beforeWrite = () => {
      const doc = structuredClone(ledger());
      doc.items[1].budget_pkr = 7777;
      store.doc = doc;
      store.stamp++;
    };
    await updateBillingLine({ email: "fin@example.com", id: 1, budget: "2500", actual: "", month: "2026-12" });
    expect(ledger().items[0].budget_pkr).toBe(2500);
    expect(ledger().items[1].budget_pkr).toBe(7777);
  });

  it("gives two lines added at once different ids", async () => {
    store.beforeWrite = () => {
      const doc = structuredClone(ledger());
      doc.items.push(line(3, "Other tool"));
      doc.next_id = 4;
      store.doc = doc;
      store.stamp++;
    };
    const added = await addBillingLine({ email: "fin@example.com", name: "New tool", budget: "500", actual: "", month: "2026-12" });
    expect(added.id).toBe(4);
    expect(ledger().items.map((i) => i.id)).toEqual([1, 2, 3, 4]);
    expect(ledger().next_id).toBe(5);
  });

  it("refuses a missing ledger and writes nothing", async () => {
    store.doc = null;
    await expect(updateBillingLine({ email: "fin@example.com", id: 1, budget: "1", actual: "", month: "2026-12" })).rejects.toThrow(/not saved in the app/);
    expect(store.doc).toBeNull();
  });
});

describe("who sets a tool's budget", () => {
  const save = (email: string, over: object) => updateBillingLine({ email, id: 1, month: "2026-12", ...over });
  beforeEach(() => void (history.length = 0));

  it("the e-com team types what was charged and cannot change a budget", async () => {
    await save("desk@example.com", { actual: "900" });
    expect(ledger().items[0]).toMatchObject({ budget_pkr: 1000, actuals: { "2026-12": { amount_pkr: 900, by: "desk@example.com" } } });
    await expect(save("desk@example.com", { budget: "5000", actual: "900" })).rejects.toThrow("Only Ata and finance");
    await expect(addBillingLine({ email: "desk@example.com", name: "New", budget: "10", actual: "", month: "2026-12" })).rejects.toThrow("Only Ata and finance");
    expect(ledger().items).toHaveLength(2);
    expect(ledger().items[0].budget_pkr).toBe(1000);
  });
  it("finance sets a budget without touching what was charged, and each save is in the history", async () => {
    await save("desk@example.com", { actual: "900" });
    await save("fin@example.com", { budget: "2000" });
    expect(ledger().items[0]).toMatchObject({ budget_pkr: 2000, actuals: { "2026-12": { amount_pkr: 900 } } });
    expect(history.map((h) => h.by)).toEqual(["desk@example.com", "fin@example.com"]);
    expect((history[1].before as BillingDoc).items[0].budget_pkr).toBe(1000);
  });
});
