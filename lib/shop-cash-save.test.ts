import { beforeEach, describe, expect, it, vi } from "vitest";
import { pktToday } from "@/lib/services/dates";

const insert = vi.hoisted(() => vi.fn());
const bills = vi.hoisted(() => vi.fn());
vi.mock("@/lib/access", () => ({ person: () => ({ role: "manager", name: "Test" }), shopLock: () => "00100010023" }));
vi.mock("@/lib/live/commission-feed", () => ({ getBillsRecent: bills }));
vi.mock("@/lib/live/shop-cash-feed", () => ({ getShopCash: async () => { throw new Error("no feed"); }, shopCashShop: () => null }));
vi.mock("@/lib/records/cash-slips", () => ({ checkSlip: () => "", saveCashSlip: async () => ({ id: "slip-1" }) }));
vi.mock("@/lib/records/shop-cash", () => ({ insertCashDoc: insert, listCashDay: async () => [], listCashOfType: async () => [], listCashStore: async () => [], nextCashId: async () => "T-1" }));

import { rewardNeedsNumber } from "@/lib/shop-cash-rules";
import { findReward, saveCashEntry } from "@/lib/shop-cash-save";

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

describe("staff till reward needs a customer number", () => {
  const purchase = (reward: number, number_missing: boolean) => ({ gift_bills: [{ no: "SMMC-221226-0002", loc: "00100010023" }], purchases: [{ loc: "00100010023", d: "2026-12-26", reward, number_missing, bills: [{ no: "SMAT-261226-0009" }], name: "Test", sellers: [], flags: [] }] });
  const reward = () => {
    const form = new FormData();
    form.set("date", pktToday());
    form.set("category", "reward");
    form.set("bill", "smat-261226-0009");
    form.set("slip", new File([new Uint8Array([1])], "slip.jpg", { type: "image/jpeg" }));
    return saveCashEntry(form, "shop@example.com", "00100010023", "expense");
  };
  beforeEach(() => insert.mockClear());

  it("applies to sales from 1 December 2026", () => {
    expect(rewardNeedsNumber("2026-11-30", [""])).toBe(false);
    expect(rewardNeedsNumber("2026-12-01", [""])).toBe(true);
    expect(rewardNeedsNumber("2026-12-01", ["03001234567"])).toBe(false);
    // a split purchase needs the number on every bill, not just one
    expect(rewardNeedsNumber("2026-12-01", ["", "03001234567"])).toBe(true);
  });
  it("refuses the reward when the number is missing, and writes nothing", async () => {
    bills.mockResolvedValue(purchase(0, true));
    expect(await reward()).toBe("nonumber");
    expect(insert).not.toHaveBeenCalled();
  });
  it("finds the reward due when the number is there", async () => {
    bills.mockResolvedValue(purchase(750, false));
    expect(await findReward("00100010023", "SMAT-261226-0009")).toMatchObject({ flag: "", owed: { due: 750, paid: 0 } });
    expect((await findReward("00100010017", "SMAT-261226-0009")).flag).toBe("nobill");
  });
  it("says a gift card bill earns no reward, only to the shop it belongs to", async () => {
    bills.mockResolvedValue(purchase(750, false));
    expect((await findReward("00100010023", "SMMC-221226-0002")).flag).toBe("giftcard");
    expect((await findReward("00100010017", "SMMC-221226-0002")).flag).toBe("nobill");
  });
});
