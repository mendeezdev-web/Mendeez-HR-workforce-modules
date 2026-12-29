import { describe, expect, it } from "vitest";
import type { ControlInputs } from "@/lib/types";
import { DEFAULT_FINANCE_CONTROLS } from "@/lib/constants";
import { controlCards, unsettledCardDays } from "./controls";

const none: ControlInputs = { dsr: null, cash: null, cardDays: null, transfers: null, targets: null, giftkarte: null, orders: null, audit: null, walk: null, rewards: null, voids: null, outliers: null };
const card = (cards: ReturnType<typeof controlCards>, key: string) => cards.find((c) => c.key === key)!;

describe("controlCards", () => {
  it("shows a card grey, with the reason, when its source is missing", () => {
    const cards = controlCards(none, DEFAULT_FINANCE_CONTROLS);
    expect(card(cards, "unbanked")).toMatchObject({ status: "grey", value: expect.stringMatching(/could not be read/) });
    expect(card(cards, "voids").status).toBe("grey");
  });

  it("judges banking against the thresholds", () => {
    const cash = (deposit_pct: number) => ({ cash_collected: 100, banked: deposit_pct, unbanked: 100 - deposit_pct, deposit_pct, float_now: 0, stores_reporting: 9 });
    expect(card(controlCards({ ...none, cash: cash(55) }, DEFAULT_FINANCE_CONTROLS), "unbanked").status).toBe("red");
    expect(card(controlCards({ ...none, cash: cash(70) }, DEFAULT_FINANCE_CONTROLS), "unbanked").status).toBe("amber");
    expect(card(controlCards({ ...none, cash: cash(90) }, DEFAULT_FINANCE_CONTROLS), "unbanked").status).toBe("green");
  });

  it("shows missing daily sales reports and undeposited cash as two cards", () => {
    const cash = { cash_collected: 100, banked: 100, unbanked: 0, deposit_pct: 100, float_now: 0, stores_reporting: 0 };
    const cards = controlCards({ ...none, cash, dsr: { shops: 1, worst: 9, names: ["Ocean 9"] } }, DEFAULT_FINANCE_CONTROLS);
    expect(card(cards, "dsr")).toMatchObject({ status: "red", value: expect.stringContaining("Ocean 9") });
    expect(card(cards, "unbanked").status).toBe("green");
    expect(card(controlCards({ ...none, dsr: { shops: 0, worst: 0, names: [] } }, DEFAULT_FINANCE_CONTROLS), "dsr").status).toBe("green");
  });

  it("does not judge the trajectory before the set day", () => {
    const targets = { days_elapsed: 5, retail_target: 100, retail_mtd: 10, retail_proj: 50, ecom: { target: 100, mtd: 10, proj: 99 } };
    expect(card(controlCards({ ...none, targets }, DEFAULT_FINANCE_CONTROLS), "traj").status).toBe("grey");
    expect(card(controlCards({ ...none, targets: { ...targets, days_elapsed: 12 } }, DEFAULT_FINANCE_CONTROLS), "traj").status).toBe("red");
  });

  it("keeps GiftKarte amber until anything is recorded", () => {
    const g = { outstanding: 5000, recorded: 0, openMonths: 2, worst: "red" as const };
    expect(card(controlCards({ ...none, giftkarte: g }, DEFAULT_FINANCE_CONTROLS), "giftkarte").status).toBe("amber");
    expect(card(controlCards({ ...none, giftkarte: { ...g, recorded: 1 } }, DEFAULT_FINANCE_CONTROLS), "giftkarte").status).toBe("red");
  });

  it("puts red cards first", () => {
    const cards = controlCards({ ...none, transfers: { count: 3, pieces: 40, oldest: 20 } }, DEFAULT_FINANCE_CONTROLS);
    expect(cards[0].key).toBe("sti");
  });
});

describe("unsettledCardDays", () => {
  it("counts days in the window with card sales and nothing settled", () => {
    const day = (d: string, card: number, settle: number | null) => ({ d, pos: { card }, dsr: { filed: settle != null, terminals: settle == null ? undefined : [{ settle }] } });
    const shops = [{ days: [day("2026-12-01", 1000, 1000), day("2026-12-02", 500, 0), day("2026-12-03", 300, null), day("2026-12-04", 0, 0), day("2026-11-30", 900, 0)] }];
    expect(unsettledCardDays(shops, "2026-12-01", "2026-12-06")).toEqual({ days: 2, amount: 800 });
  });
});

describe("purchase order card", () => {
  const orders = (needAnswer: number) => ({ ...none, orders: { needAnswer, pos: 40, remaining: 12000 } });
  it("is grey when the open orders could not be read, and never green", () => {
    expect(card(controlCards(none, DEFAULT_FINANCE_CONTROLS), "po").status).toBe("grey");
  });
  it("turns amber at one unanswered order and red at five", () => {
    expect(card(controlCards(orders(0), DEFAULT_FINANCE_CONTROLS), "po").status).toBe("green");
    expect(card(controlCards(orders(1), DEFAULT_FINANCE_CONTROLS), "po").status).toBe("amber");
    expect(card(controlCards(orders(5), DEFAULT_FINANCE_CONTROLS), "po").status).toBe("red");
  });
});

describe("self audit and photo walk cards", () => {
  const audit = (...pcts: (number | null)[]) => ({ ...none, audit: pcts.map((pct, i) => ({ name: `S${i}`, pct, counted: pct == null ? 0 : 10 })) });
  const walk = (over: Partial<NonNullable<ControlInputs["walk"]>>) => ({ ...none, walk: { open: 0, red: 0, over7: 0, notWalked: 0, visitDue: [], ...over } });
  it("both are grey when their source is missing", () => {
    const cards = controlCards(none, DEFAULT_FINANCE_CONTROLS);
    expect(card(cards, "selfaudit").status).toBe("grey");
    expect(card(cards, "pwalk").status).toBe("grey");
  });
  it("self audit goes red under 50%, amber under 80%, ignores shops with nothing to judge yet", () => {
    expect(card(controlCards(audit(95, 90), DEFAULT_FINANCE_CONTROLS), "selfaudit").status).toBe("green");
    expect(card(controlCards(audit(95, 70), DEFAULT_FINANCE_CONTROLS), "selfaudit").status).toBe("amber");
    expect(card(controlCards(audit(95, 40), DEFAULT_FINANCE_CONTROLS), "selfaudit").status).toBe("red");
    expect(card(controlCards(audit(null, null), DEFAULT_FINANCE_CONTROLS), "selfaudit").status).toBe("grey");
  });
  it("photo walk is red for an old defect or an overdue visit, amber for open ones", () => {
    expect(card(controlCards(walk({}), DEFAULT_FINANCE_CONTROLS), "pwalk").status).toBe("green");
    expect(card(controlCards(walk({ open: 2 }), DEFAULT_FINANCE_CONTROLS), "pwalk").status).toBe("amber");
    expect(card(controlCards(walk({ notWalked: 1 }), DEFAULT_FINANCE_CONTROLS), "pwalk").status).toBe("amber");
    expect(card(controlCards(walk({ over7: 1 }), DEFAULT_FINANCE_CONTROLS), "pwalk").status).toBe("red");
    expect(card(controlCards(walk({ visitDue: ["Ocean"] }), DEFAULT_FINANCE_CONTROLS), "pwalk").status).toBe("red");
  });
});

describe("rewards and voids cards", () => {
  it("are grey when unreadable", () => {
    const cards = controlCards(none, DEFAULT_FINANCE_CONTROLS);
    expect(card(cards, "rewards").status).toBe("grey");
    expect(card(cards, "voids").status).toBe("grey");
  });
  it("rewards: amber from 1 open, red from 10", () => {
    const r = (open: number) => card(controlCards({ ...none, rewards: { open, flagged: 20 } }, DEFAULT_FINANCE_CONTROLS), "rewards").status;
    expect([r(0), r(1), r(10)]).toEqual(["green", "amber", "red"]);
  });
  it("voids: judged by the busiest shop", () => {
    const v = (...counts: number[]) => card(controlCards({ ...none, voids: counts.map((count, i) => ({ name: `S${i}`, count, amount: count * 100, late: 0 })) }, DEFAULT_FINANCE_CONTROLS), "voids").status;
    expect([v(0, 7), v(0, 8), v(11, 1), v(12, 1)]).toEqual(["green", "amber", "amber", "red"]);
  });
});

describe("outliers card", () => {
  const o = (discount: number, returns: number, shops: number) => card(controlCards({ ...none, outliers: { discount, returns, shops, names: [], days: 30 } }, DEFAULT_FINANCE_CONTROLS), "outliers").status;
  it("is grey unreadable, green with none, amber with any", () => {
    expect(card(controlCards(none, DEFAULT_FINANCE_CONTROLS), "outliers").status).toBe("grey");
    expect([o(0, 0, 0), o(1, 0, 0), o(0, 0, 1)]).toEqual(["green", "amber", "amber"]);
  });
});
