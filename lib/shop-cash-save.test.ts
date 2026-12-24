import { beforeEach, describe, expect, it, vi } from "vitest";
import { pktToday } from "@/lib/services/dates";

const insert = vi.hoisted(() => vi.fn());
vi.mock("@/lib/access", () => ({ person: () => ({ role: "manager", name: "Test" }), shopLock: () => "00100010023" }));
vi.mock("@/lib/live/commission-feed", () => ({ getBillsRecent: vi.fn() }));
vi.mock("@/lib/live/shop-cash-feed", () => ({ getShopCash: async () => { throw new Error("no feed"); }, shopCashShop: () => null }));
vi.mock("@/lib/records/cash-slips", () => ({ checkSlip: () => "", saveCashSlip: async () => ({ id: "slip-1" }) }));
vi.mock("@/lib/records/shop-cash", () => ({ insertCashDoc: insert, listCashDay: async () => [], listCashOfType: async () => [], listCashStore: async () => [], nextCashId: async () => "T-1" }));

import { saveCashEntry } from "@/lib/shop-cash-save";

function settlement(photo: boolean) {
  const form = new FormData();
  form.set("date", pktToday());
  form.set("amount", "50000");
  form.set("batch", "000515");
  form.set("terminal", "Keenu");
  if (photo) form.set("slip", new File([new Uint8Array([1, 2, 3])], "slip.jpg", { type: "image/jpeg" }));
  return saveCashEntry(form, "shop@example.com", "00100010023", "card_settlement");
}

describe("card settlement photo", () => {
  beforeEach(() => insert.mockClear());
  it("is refused without the slip photo, and nothing is written", async () => {
    expect(await settlement(false)).toBe("cardslip");
    expect(insert).not.toHaveBeenCalled();
  });
  it("is saved with the typed amount and the photo", async () => {
    expect(await settlement(true)).toBe("saved");
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ type: "card_settlement", amount: 50000, slip: { id: "slip-1" } }));
  });
});
