import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BillingDoc } from "@/lib/types";

// The stored ledger and its version stamp. Each successful write moves the stamp, as the database does.
const store = vi.hoisted(() => ({ doc: null as unknown, stamp: 1, beforeWrite: null as null | (() => void) }));

vi.mock("@/lib/access", () => ({ canOpen: () => true }));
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
    await updateBillingLine({ email: "a@example.com", id: 1, budget: "2500", actual: "", month: "2026-12" });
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
    const added = await addBillingLine({ email: "a@example.com", name: "New tool", budget: "500", actual: "", month: "2026-12" });
    expect(added.id).toBe(4);
    expect(ledger().items.map((i) => i.id)).toEqual([1, 2, 3, 4]);
    expect(ledger().next_id).toBe(5);
  });

  it("refuses a missing ledger and writes nothing", async () => {
    store.doc = null;
    await expect(updateBillingLine({ email: "a@example.com", id: 1, budget: "1", actual: "", month: "2026-12" })).rejects.toThrow(/not saved in the app/);
    expect(store.doc).toBeNull();
  });
});
