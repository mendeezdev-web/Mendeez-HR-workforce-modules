import { describe, expect, it } from "vitest";
import type { ControlInputs } from "@/lib/types";
import { DEFAULT_FINANCE_CONTROLS } from "@/lib/constants";
import { controlCards, unsettledCardDays } from "./controls";

const none: ControlInputs = { cash: null, cardDays: null, transfers: null, targets: null, giftkarte: null, orders: null };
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
