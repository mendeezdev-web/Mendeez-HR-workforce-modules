import { describe, expect, it, vi } from "vitest";
import november from "@/lib/fixtures/november-2026.json";
import type { CommissionTerritory } from "@/lib/types";

// The pay engine against a month finance has already paid: closed November 2026, from the inputs saved at the close.
// If this fails, the engine or the inputs changed. Find out which; never edit the saved statement to make it pass.

const shopCode = (tail: string) => november.targets.months["2026-11"].retail.stores.find((s) => s.code.endsWith(tail))!.code;
type Closed = [string, string, number, number | null, number, number];
const asked: string[] = [];
let rosterMonth = "2026-11";

vi.mock("@/lib/live/targets-config", () => ({ readTargetsConfig: async () => structuredClone(november.targets) }));
vi.mock("@/lib/live/app-config", () => ({ readAppConfig: async (key: string) => structuredClone(key === "bounty_plan" ? november.bounty_plan : november.rm_pay) }));
vi.mock("@/lib/records/roster", () => ({ listRosterMonths: async () => ({ [rosterMonth]: structuredClone(november.roster) }) }));
vi.mock("@/lib/live/retail-people-feed", () => ({ getRetailPeople: async () => ({ people: [] }) }));
vi.mock("@/lib/api/gtech", () => ({
  getPool: async () => null,
  gtechBatch: async (sql: string) => {
    asked.push(sql);
    const bills = november.bills as [string, string, number, string, string, string, number, number, number, number, number, number, number, [string, number][]][];
    const day = (d: number) => `2026-11-${String(d).padStart(2, "0")}`;
    return [
      november.staff.map(([code, net, count, units]) => ({ code, net, bills: count, units })),
      bills.flatMap(([shop, bill, d, , , , , , , , , items, free, sellers]) =>
        // the pieces of a shared bill are only used in the review notes: they are kept on its first seller
        sellers.map(([code, net], i) => ({ bill, dt: new Date(day(d)), loc: shopCode(shop), code, name: code, bill_net: net, items: i ? 0 : items, free_items: i ? 0 : free })),
      ),
      bills.map(([shop, bill, d, time, cust, phone, cash, card, redeem, onacct]) => ({ bill, loc: shopCode(shop), d: new Date(day(d)), et: new Date(`${day(d)}T${time}:00Z`), cust, phone, cash, card, redeem, onacct, is_return: "" })),
      Object.entries(november.shop_nets).map(([loc, net]) => ({ loc, net })),
    ];
  },
}));

const { replayCommissionMonth } = await import("@/lib/live/commission-feed");
const { closeSummary } = await import("@/lib/commission-close");
const { feed, ledger } = await replayCommissionMonth("2026-11");
const closed = november.closed;

describe("closed November 2026, worked out again", () => {
  it("pays 144 rewards, Rs 150,000, on the same bills and to the same people", () => {
    expect(ledger.till).toHaveLength(144);
    expect(ledger.till_total).toBe(150_000);
    const line = (bills: string[], reward: number, sellers: [string, number][]) => `${[...bills].sort().join("+")} ${reward} ${sellers.map((s) => s.join(":")).sort().join(" ")}`;
    expect(ledger.till.map((r) => line(r.bills, r.reward, r.sellers.map((s) => [s.code, s.rs]))).sort()).toEqual((closed.rewards as [string[], number, [string, number][]][]).map((r) => line(...r)).sort());
  });

  it("gives each person the same ladder result", () => {
    const line = (code: string, base: number, cash: number) => `${code} is paid ${base} and ${cash} till`;
    expect(feed.staff.map((s) => line(s.code, Number(s.base), Number(s.till_cash))).sort()).toEqual((closed.staff as Closed[]).map((s) => line(s[0], s[4], s[5])).sort());
  });

  // The old engine lost 0213, moved from DHA to Ocean Mall on the November roster: it cleared DHA's list after placing
  // them. The statement shows them off the roster, this engine shows them at Ocean Mall. Below the first rung either way.
  it("places everyone the same, but for the one person the old engine dropped", () => {
    const place = (code: string, store: string, target: number, ach: number | null) => `${code} at ${store || "no shop"}, target ${target}, ${ach}%`;
    const now = feed.staff.map((s) => place(s.code, s.store_code, Number(s.target), s.achievement as number | null));
    const then = (closed.staff as Closed[]).map((s) => place(s[0], s[1], s[2], s[3]));
    expect(now.filter((l) => !then.includes(l))).toEqual(["0213 at 00100010003, target 1250000, 46.4%"]);
    expect(then.filter((l) => !now.includes(l))).toEqual(["0213 at no shop, target 0, null%"]);
  });

  it("gives the managers, the regions and the totals finance was given", () => {
    expect(feed.managers.map((m) => [m.code, m.store_code, m.band, m.shop_achievement, m.manager_pay]).sort()).toEqual([...closed.managers].sort());
    expect(Object.fromEntries(Object.entries((feed.regions || {}) as Record<string, CommissionTerritory>).map(([k, r]) => [k, [r.net, r.target, r.shops_at_gate, r.tier_reached, r.pays]]))).toEqual(closed.regions);
    expect(closeSummary(feed)).toEqual(closed.summary);
  });

  it("asks GTech only for what the pay needs", () => {
    expect(asked).toHaveLength(1);
    expect(asked[0].split(";").filter((q) => /SELECT/i.test(q))).toHaveLength(4);
  });

  it("uses the last saved roster when the month has none of its own, and never a later one", async () => {
    rosterMonth = "2026-10";
    const carried = await replayCommissionMonth("2026-11");
    expect(carried.feed.staff).toEqual(feed.staff);
    expect(carried.feed.managers).toEqual(feed.managers);
    rosterMonth = "2026-12";
    expect((await replayCommissionMonth("2026-11")).feed.managers).toEqual([]);
  });
});
