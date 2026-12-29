import { describe, expect, it } from "vitest";
import type { RetailOpsMark } from "@/lib/types";
import { shopChecklist, type ChecklistInput } from "@/lib/shop-checklist";

// The shop's checklist on Today. The rule that matters most: a record that could not be read is never shown as done.

const mark = (st: string, more: object = {}) => ({ st, ...more }) as unknown as RetailOpsMark;
const base: ChecklistInput = {
  code: "00100010003",
  today: "2026-12-29",
  hm: "14:30",
  cash: { feedTo: "2026-12-28", days: [{ date: "2026-12-28", net: 90_000, cash: 40_000, filed: true }], open: [], dsrDays: 0, needsFirstCount: false },
  tasks: { walk: mark("pass", { at: "10:40" }), count: mark("pass", { at: "12:10" }) } as unknown as ChecklistInput["tasks"],
  walkBy: "11:00",
  demands: [{ created_at: "2026-12-29 13:05", status: "open" }] as unknown as ChecklistInput["demands"],
  transfers: [],
};
const states = (input: Partial<ChecklistInput>) => Object.fromEntries(shopChecklist({ ...base, ...input }).map((line) => [line.key, line.state]));
const detail = (input: Partial<ChecklistInput>, key: string) => shopChecklist({ ...base, ...input }).find((line) => line.key === key)!.detail;
const cash = (more: Partial<NonNullable<ChecklistInput["cash"]>>) => ({ cash: { ...base.cash!, ...more } });

describe("a shop's checklist", () => {
  it("has the six lines in the order asked for, each linked to its own page with the shop", () => {
    const lines = shopChecklist(base);
    expect(lines.map((line) => line.key)).toEqual(["cash", "dsr", "walk", "count", "demand", "transfers"]);
    for (const line of lines) expect(line.href).toMatch(/^\/outlets\/[a-z]+\?shop=00100010003$/);
    expect(new Set(lines.map((line) => line.state))).toEqual(new Set(["done"]));
  });

  it("nothing could be read: every line says so, none is done", () => {
    const lines = shopChecklist({ ...base, cash: null, tasks: null, demands: null, transfers: null });
    for (const line of lines) expect(line).toMatchObject({ state: "unknown", detail: expect.stringContaining("could not be read") });
  });

  it("the till figures of yesterday are not in yet: cash and report are unknown, not done", () => {
    expect(states(cash({ feedTo: "2026-12-27", days: [] }))).toMatchObject({ cash: "unknown", dsr: "unknown" });
  });

  it("cash: open money, a first count owed, and a day without sales", () => {
    expect(states(cash({ open: [{ date: "2026-12-28", still: 12_500 }] })).cash).toBe("todo");
    expect(detail(cash({ open: [{ date: "2026-12-28", still: 12_500 }] }), "cash")).toContain("Rs 12,500");
    expect(states(cash({ needsFirstCount: true })).cash).toBe("todo");
    expect(states(cash({ days: [] })).cash).toBe("none");
  });

  it("the daily report: not entered is to do, several days behind is late", () => {
    const day = { date: "2026-12-28", net: 90_000, cash: 40_000, filed: false };
    expect(states(cash({ days: [day], dsrDays: 1 })).dsr).toBe("todo");
    expect(states(cash({ days: [day], dsrDays: 3 })).dsr).toBe("late");
  });

  it("the walk and the count follow the daily tasks marks", () => {
    const tasks = (walk: string, count: string) => ({ tasks: { walk: mark(walk), count: mark(count) } as unknown as ChecklistInput["tasks"] });
    expect(states(tasks("late", "na"))).toMatchObject({ walk: "done", count: "none" });
    expect(states(tasks("fail", "pending"))).toMatchObject({ walk: "late", count: "todo" });
  });

  it("demands: before 6 pm, after it, only a cancelled one, only yesterday's", () => {
    const sent = (created_at: string, status = "open") => ({ demands: [{ created_at, status }] as unknown as ChecklistInput["demands"] });
    expect(states({ demands: [] }).demand).toBe("todo");
    expect(states({ demands: [], hm: "18:00" }).demand).toBe("late");
    expect(states({ ...sent("2026-12-29 18:20"), hm: "18:30" }).demand).toBe("late");
    expect(states(sent("2026-12-29 13:05", "cancelled")).demand).toBe("todo");
    expect(states(sent("2026-12-28 13:05")).demand).toBe("todo");
  });

  it("transfers on the way are to do, with how many and how old", () => {
    const transfers = [{ units: 12, age: 1 }, { units: 30, age: 4 }];
    expect(states({ transfers }).transfers).toBe("todo");
    expect(detail({ transfers }, "transfers")).toBe("2 transfers, 42 pieces. Oldest sent 4 days ago");
  });
});
