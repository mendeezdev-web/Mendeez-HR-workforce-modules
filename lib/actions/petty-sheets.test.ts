import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PettyDraftLine, PettySheet } from "@/lib/types";

const who = vi.hoisted(() => ({ email: "" }));
const store = vi.hoisted(() => new Map<string, { value: unknown; updated_at: string }>());
const ATA = "ata@mendeez.com";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`to ${url}`);
  },
}));
vi.mock("@/lib/session", () => ({ requireUser: async () => who.email }));
vi.mock("@/lib/access", () => ({
  person: (email: string) => ({ name: email, role: email.startsWith("reader") ? "head_read" : "admin" }),
  canOpen: () => true,
  shopLock: () => "",
}));
vi.mock("@/lib/api/supabase", () => ({ supabaseConfigured: () => true }));
vi.mock("@/lib/api/gemini", () => ({ geminiGenerate: async () => '{"entries":[{"description":"Tea","amount":250},{"description":"Fuel","amount":900}]}' }));
vi.mock("@/lib/live/app-config", () => {
  let n = 0;
  const put = (key: string, value: unknown) => store.set(key, { value: structuredClone(value), updated_at: String(++n) });
  return {
    supabaseBase: () => "",
    supabaseServiceAuth: () => ({}),
    supabaseRequest: async () => ({ ok: true, json: async () => [...store].filter(([k]) => k.startsWith("petty_sheet:")).map(([, row]) => ({ value: row.value })) }),
    readAppConfig: async (key: string) => store.get(key)?.value ?? null,
    readAppConfigRow: async (key: string) => store.get(key) ?? null,
    writeAppConfig: async (key: string, value: unknown) => void put(key, value),
    writeAppConfigIf: async (key: string, value: unknown, _by: string, seen: string | null) => {
      if ((store.get(key)?.updated_at ?? null) !== seen) return false;
      put(key, value);
      return true;
    },
  };
});

import { decidePettySheetAction, deletePettySheetAction, editPettySheetAction, readPettyPictureAction, submitPettyEntriesAction } from "@/lib/actions/petty-sheets";
import { pktToday } from "@/lib/services/dates";
import { listPettySheets } from "@/lib/services/petty-sheets";

const ID = "0123456789abcdef";
const entry = (over: Partial<PettyDraftLine> = {}): PettyDraftLine => ({ date: pktToday(), branch: "Ocean Mall", category: "Repair", description: "AC service", voucher: "V-1", amount: "1500", requested_by: "Test", remarks: "", photos: [], ...over });
const saved = () => store.get(`petty_sheet:${ID}`)!.value as PettySheet;
async function decide(decision: string, seen: number) {
  who.email = ATA;
  const f = new FormData();
  for (const [k, v] of Object.entries({ id: ID, decision, note: "check it", seen: String(seen) })) f.set(k, v);
  return decidePettySheetAction(f).then(() => "", (e: Error) => e.message.split("?")[1]);
}

beforeEach(async () => {
  store.clear();
  who.email = "sender@x.com";
  expect(await submitPettyEntriesAction(ID, [entry(), entry({ voucher: "V-2" })])).toEqual({ id: ID });
});

describe("petty cash sheet actions", () => {
  it("reads several entries from one picture and saves nothing", async () => {
    const f = new FormData();
    f.set("photo", new File([new Uint8Array([0xff, 0xd8, 0xff, 0])], "b.jpg", { type: "image/jpeg" }));
    const before = [...store.keys()];
    const res = await readPettyPictureAction(f);
    expect("lines" in res && res.lines.map((l) => [l.description, l.amount, l.photos])).toEqual([["Tea", "250", []], ["Fuel", "900", []]]);
    expect([...store.keys()]).toEqual(before);
    who.email = "reader@x.com";
    expect(await readPettyPictureAction(f)).toHaveProperty("error");
  });

  it("keeps the photos an older sheet has when it is edited, and takes no new ones", async () => {
    const old = "3f2b8c1a-0d4e-4f5a-9b6c-7d8e9f0a1b2c";
    saved().lines[0].photos = [old];
    expect(await editPettySheetAction(ID, 1, [entry({ amount: "1600", photos: [old] }), entry({ voucher: "V-2" })])).toEqual({ id: ID });
    expect(saved().lines[0].photos).toEqual([old]);
    expect(await submitPettyEntriesAction("fedcba9876543210", [entry({ voucher: "V-9", photos: [old] })])).toHaveProperty("problems");
  });

  it("lets only the sender edit or delete", async () => {
    for (const email of ["other@x.com", "reader@x.com", ATA]) {
      who.email = email;
      expect(await editPettySheetAction(ID, 1, [entry({ amount: "9" })])).toHaveProperty("problems");
      expect(await deletePettySheetAction(ID)).toHaveProperty("error");
    }
    expect(saved()).toMatchObject({ total: 3000, status: "waiting" });
  });

  it("locks a sheet once it is approved or rejected", async () => {
    expect(await decide("approved", 1)).toBe("ok=approved");
    who.email = "sender@x.com";
    expect(await editPettySheetAction(ID, 2, [entry()])).toHaveProperty("problems");
    expect(await deletePettySheetAction(ID)).toHaveProperty("error");
    expect(saved()).toMatchObject({ total: 3000, status: "approved" });
  });

  it("puts an edited sent-back sheet to waiting, with the change in its history", async () => {
    expect(await decide("returned", 1)).toBe("ok=returned");
    who.email = "sender@x.com";
    expect(await editPettySheetAction(ID, 2, [entry()])).toEqual({ id: ID });
    expect(saved()).toMatchObject({ total: 1500, status: "waiting" });
    expect(saved().decided_by).toBeUndefined();
    expect(saved().history.map((h) => h.action)).toEqual(["submitted", "returned", "edited"]);
    expect(saved().history[2].changes).toEqual(["Removed V-2 of Ocean Mall: AC service, Rs 1500"]);
  });

  it("does not approve a version the approver has not seen", async () => {
    await editPettySheetAction(ID, 1, [entry({ amount: "99000" })]);
    expect(await decide("approved", 1)).toBe("e=changed");
    expect(saved().status).toBe("waiting");
    expect(await decide("approved", 2)).toBe("ok=approved");
  });

  it("takes a deleted sheet off the list, keeps the record, and frees its vouchers", async () => {
    expect(await deletePettySheetAction(ID)).toEqual({});
    expect(await listPettySheets()).toEqual([]);
    expect(saved()).toMatchObject({ status: "deleted", total: 3000 });
    expect(saved().history.at(-1)).toMatchObject({ action: "deleted", by: "sender@x.com" });
    expect(await submitPettyEntriesAction("fedcba9876543210", [entry()])).toEqual({ id: "fedcba9876543210" });
  });
});
