import { afterEach, beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ batch: vi.fn() }));
vi.mock("@/lib/api/gtech", () => ({ getPool: async () => null, gtechBatch: h.batch }));
vi.mock("@/lib/live/targets-config", () => ({
  readTargetsConfig: async () => ({
    commission_v2: { cash_reward: { slabs: [{ min_bill: 24901, bonus: 750 }, { min_bill: 34901, bonus: 1000 }, { min_bill: 44901, bonus: 2000 }] } },
    months: { "2026-12": { approved: true, retail: { stores: [{ code: "S1", name: "Shop", target: 100 }] } } },
  }),
}));

const { getBillsRecent } = await import("@/lib/live/commission-feed");

type Bill = { no: string; at: string; net: number; cust: string; phone: string };
async function purchasesOf(day: string, bills: Bill[]) {
  h.batch.mockResolvedValue([
    bills.map((b) => ({ bill: b.no, dt: new Date(day), loc: "S1", code: "01", name: "Seller", bill_net: b.net, items: 1, free_items: 0 })),
    bills.map((b) => ({ bill: b.no, loc: "S1", d: new Date(day), et: new Date(`${day}T${b.at}:00Z`), cust: b.cust, phone: b.phone, cash: b.net, card: 0, redeem: 0, onacct: 0, is_return: "False", gift: 0 })),
  ]);
  return (await getBillsRecent()).purchases.map((p) => ({ bills: p.bills.map((b) => b.no), reward: p.reward, missing: p.number_missing }));
}

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-31T10:00:00Z"), toFake: ["Date"] }));
afterEach(() => vi.useRealTimers());

const anon = { no: "B4", at: "22:12", net: 4193, cust: "1", phone: "1" };
const sakib = { no: "B5", at: "22:21", net: 25404, cust: "SAKIB", phone: "03008267450" };

it("keeps a bill without a number apart from a customer's bill, whichever was rung first (Malir Cantt, 27 Dec 2026)", async () => {
  const apart = [{ bills: ["B4"], reward: 0, missing: false }, { bills: ["B5"], reward: 750, missing: false }];
  expect(await purchasesOf("2026-12-27", [anon, sakib])).toEqual(apart);
  expect(await purchasesOf("2026-12-27", [{ ...sakib, at: "22:12" }, { ...anon, at: "22:21" }])).toEqual([...apart].reverse());
});

it("does not let a big bill without a number earn through a small one that has it (Atrium, 25 Dec 2026)", async () => {
  expect(await purchasesOf("2026-12-25", [{ ...anon, net: 43421 }, { ...sakib, net: 3494 }])).toEqual([
    { bills: ["B4"], reward: 0, missing: true },
    { bills: ["B5"], reward: 0, missing: false },
  ]);
});

it("still joins one customer's bills, by number or by name, and two bills that both have no number", async () => {
  expect(await purchasesOf("2026-12-27", [{ ...sakib, no: "B1", at: "22:12", net: 20000 }, sakib])).toEqual([{ bills: ["B1", "B5"], reward: 2000, missing: false }]);
  expect(await purchasesOf("2026-12-27", [{ ...anon, cust: "Sakib" }, sakib])).toEqual([{ bills: ["B4", "B5"], reward: 0, missing: true }]);
  expect(await purchasesOf("2026-12-27", [anon, { ...anon, no: "B6", at: "22:15", net: 25000 }])).toEqual([{ bills: ["B4", "B6"], reward: 0, missing: true }]);
});

it("leaves the days before 1 December 2026 as they were paid", async () => {
  expect(await purchasesOf("2026-11-30", [anon, sakib])).toEqual([{ bills: ["B4", "B5"], reward: 750, missing: false }]);
});
