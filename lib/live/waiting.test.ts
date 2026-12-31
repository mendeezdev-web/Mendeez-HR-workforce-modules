import { beforeEach, describe, expect, it, vi } from "vitest";

// "Waiting for you" on Today: at most five lines, taken from the lists the CEO page shows, and never quiet about a list
// that could not be read.

let may = { ceo: false, expenses: false, petty: false };
vi.mock("@/lib/access", () => ({ canOpen: (_email: string, id: string) => id === "ceo" && may.ceo }));
vi.mock("@/lib/live/today", () => ({ soon: (read: Promise<unknown>) => read.catch(() => null) }));
vi.mock("@/lib/live/targets-config", () => ({ readTargetsConfig: async () => ({ months: { "2026-12": { approved: true } } }) }));
vi.mock("@/lib/live/special-discount", () => ({ logSummary: async () => ({ waiting: 0, amount: 0 }) }));
vi.mock("@/lib/live/escalations", () => ({ getEscalations: async () => { throw new Error("down"); } }));
vi.mock("@/lib/services/admin-expenses", () => ({ approvesExpenses: () => may.expenses, waitingEntries: async () => [{ amount: 500 }, { amount: 700 }] }));
vi.mock("@/lib/services/petty-sheets", () => ({ approvesPettySheets: () => may.petty, listPettySheets: async () => [{ status: "waiting", total: 900 }, { status: "approved", total: 5000 }] }));

const { getWaiting, waitingLines } = await import("@/lib/live/waiting");
const items = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `e${i}`, title: `Item ${i}`, detail: "", href: "/x" }));

beforeEach(() => {
  may = { ceo: false, expenses: false, petty: false };
});

describe("waiting for you", () => {
  it("shows five lines, decisions first, and says how many more there are", () => {
    const got = waitingLines({ today: "2026-12-29", ceo: true, targets: { "2026-12": { approved: true } }, expenses: [{ amount: 100 }], petty: [], specials: { waiting: 0, amount: 0 }, escalations: { items: items(9), unread: [] } });
    expect(got.lines).toHaveLength(5);
    expect(got.more).toBe(6);
    expect(got.lines.map((line) => line.key)).toEqual(["targets:2027-01", "expenses", "e0", "e1", "e2"]);
    expect(got.lines[0].title).toContain("January 2027");
  });

  it("asks for next month's targets from the 15th, and for this month's whenever they are missing", () => {
    const keys = (today: string, months: Record<string, { approved?: boolean; set_by?: unknown }>) => waitingLines({ today, ceo: true, targets: months }).lines.map((line) => line.key);
    expect(keys("2026-12-14", { "2026-12": { approved: true } })).toEqual([]);
    expect(keys("2026-12-15", { "2026-12": { approved: true }, "2027-01": { approved: false } })).toEqual(["targets:2027-01"]);
    expect(keys("2027-01-01", {})).toEqual(["targets:2027-01"]);
  });

  it("lists targets somebody proposed for an approved month, once, and not for a past month", () => {
    const keys = (proposed: string[]) => waitingLines({ today: "2026-12-29", ceo: true, targets: { "2026-12": { approved: true } }, proposed }).lines.map((line) => line.key);
    expect(keys(["2027-01", "2026-12", "2026-11"])).toEqual(["targets:2027-01", "proposed:2026-12"]);
  });

  it("lists the buying orders that wait for Ata", () => {
    const line = (buying: number | null) => waitingLines({ today: "2026-12-01", ceo: true, buying });
    expect(line(0).lines).toEqual([]);
    expect(line(2).lines).toMatchObject([{ title: "2 buying orders to approve", href: "/ceo#buying" }]);
    expect(line(null).unread).toEqual(["buying orders"]);
  });

  it("names a list that could not be read instead of leaving it out", () => {
    expect(waitingLines({ today: "2026-12-29", ceo: true, targets: null, expenses: null, petty: undefined, escalations: { items: [], unread: ["cheques"] } })).toMatchObject({ lines: [], unread: ["sales targets", "admin expenses", "cheques"] });
  });

  it("a person who decides nothing gets no list at all", async () => {
    expect(await getWaiting("a@example.com")).toBeNull();
  });

  it("a person who only approves petty cash gets only that, and only what waits", async () => {
    may.petty = true;
    const got = await getWaiting("a@example.com");
    expect(got).toMatchObject({ ceo: false, more: 0, unread: [] });
    expect(got!.lines.map((line) => [line.key, line.detail])).toEqual([["petty", "Rs 900"]]);
  });

  it("the CEO list survives a part that fails, and says which", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T09:00:00Z") });
    may = { ceo: true, expenses: true, petty: true };
    const got = await getWaiting("a@example.com");
    vi.useRealTimers();
    expect(got!.lines.map((line) => line.key)).toEqual(["targets:2027-01", "expenses", "petty"]);
    expect(got!.unread).toEqual(["the attention list"]);
  });
});
