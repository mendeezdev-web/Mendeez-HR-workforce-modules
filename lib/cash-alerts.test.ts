import { describe, expect, it } from "vitest";
import { alertTotals, depositAlert, dsrAlert } from "@/lib/cash-alerts";
import { readsLikeReward, rewardPhotos } from "@/lib/shop-cash-rules";
import { withLastMonth, type RecentPurchase } from "@/lib/reward-ledger";
import { CASH_FINANCE_ROLES } from "@/lib/constants";
import type { CashAlert, TillLedgerRow } from "@/lib/types";

const day = (date: string, filed: boolean, net = 1000) => ({ date, filed, net });

describe("DSR not entered in GTech", () => {
  it("counts sales days since the last report, not days without sales or older gaps", () => {
    expect(dsrAlert([day("2026-12-01", false), day("2026-12-02", true), day("2026-12-03", false), day("2026-12-04", false, 0), day("2026-12-05", false)])).toEqual({ days: 2, last: "2026-12-02", level: "amber" });
    expect(dsrAlert([day("2026-12-01", true)])).toMatchObject({ days: 0, level: "green" });
    expect(dsrAlert([day("2026-12-01", false), day("2026-12-02", false), day("2026-12-03", false)])).toEqual({ days: 3, last: "", level: "red" });
  });
});

describe("cash not deposited", () => {
  it("leaves out the newest day, and turns red with age when the sum is not small", () => {
    const open = [{ date: "2026-12-20", still: 5000 }, { date: "2026-12-19", still: 6000 }];
    expect(depositAlert(open, "2026-12-20", "2026-12-21")).toEqual({ amount: 6000, days: 1, oldest: "2026-12-19", level: "amber" });
    expect(depositAlert(open, "2026-12-20", "2026-12-22").level).toBe("red");
    expect(depositAlert([{ date: "2026-10-13", still: 120 }], "2026-12-20", "2026-12-22").level).toBe("amber");
    expect(depositAlert([open[0]], "2026-12-20", "2026-12-21")).toEqual({ amount: 0, days: 0, oldest: "", level: "green" });
  });
});

describe("the two alerts are independent", () => {
  const shop = (code: string, dsrDays: number, amount: number | null): CashAlert => ({
    code, name: code, dsr: { days: dsrDays, last: "", level: "green" },
    deposit: amount == null ? null : { amount, days: 1, oldest: "2026-12-19", level: "amber" }, month: { due: 100000, open: amount || 0 },
  });
  it("a shop that banked its cash but filed no report is behind on reports only", () => {
    const t = alertTotals([shop("Ocean", 9, 0), shop("Atrium", 0, 25000)]);
    expect(t.dsr).toEqual({ shops: 1, worst: 9, names: ["Ocean 9"] });
    expect(t.cash).toMatchObject({ cash_collected: 200000, unbanked: 25000, deposit_pct: 87.5, float_now: 25000, stores_reporting: 1 });
  });
  it("a shop with no first count is left out of the cash figures", () => {
    expect(alertTotals([shop("New", 1, null)]).cash).toMatchObject({ cash_collected: 0, stores_reporting: 0 });
  });
});

describe("staff till reward rules", () => {
  it("asks for one photo per bill, and the card slip only when part was paid by card", () => {
    expect(rewardPhotos([{ no: "A-1", card: 0 }, { no: "A-2", card: 0 }]).map((p) => p.of)).toEqual(["A-1", "A-2"]);
    expect(rewardPhotos([{ no: "A-1", card: 0 }, { no: "A-2", card: 9000 }]).map((p) => p.of)).toEqual(["A-1", "A-2", "card"]);
  });
  it("knows a reward typed under another head, and leaves ordinary expenses alone", () => {
    for (const text of ["Staff reward", "till cash bonus", "REWARDS dec", "Incentive to seller"]) expect(readsLikeReward(text), text).toBe(true);
    for (const text of ["Tea and water", "Alteration bill", "Till roll", "Courier to warehouse"]) expect(readsLikeReward(text), text).toBe(false);
    expect(readsLikeReward("tea", null, "reward for Ali")).toBe(true);
  });
  it("the cash rules exempt finance and the owner, never the tech login", () => {
    expect([...CASH_FINANCE_ROLES].sort()).toEqual(["ecom_finance", "finance", "owner"]);
  });
});

describe("last month's rewards on the first days", () => {
  const purchase = (d: string, no: string, reward = 500) => ({ loc: "s", shop: "S", d, cust: "", code: "1", name: "A", shared: false, sellers: [], bills: [{ no }], net: 20000, cash: 20000, card: 0, reward, paid_base: 20000, redeem: 0, flags: [], max_gap_min: 0 }) satisfies RecentPurchase;
  const row = (dt: string, bill: string) => ({ dt, bill, bills: [bill], shop: "S", loc: "s" }) as TillLedgerRow;
  it("adds last month's rewarded purchases only", () => {
    const out = withLastMonth([row("2027-01-01", "J1")], [purchase("2026-12-31", "D1"), purchase("2026-12-30", "D0", 0), purchase("2027-01-01", "J1")], "2027-01-02");
    expect(out.map((r) => r.bill)).toEqual(["D1", "J1"]);
  });
  it("adds nothing when the ledger itself still holds last month", () => {
    const till = [row("2026-12-31", "D1")];
    expect(withLastMonth(till, [purchase("2026-12-31", "D1")], "2027-01-01")).toBe(till);
  });
});
