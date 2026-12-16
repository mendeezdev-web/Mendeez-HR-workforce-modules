import { describe, expect, it } from "vitest";
import type { GiftkarteSettlement } from "@/lib/types";
import { giftkarteRows, readGiftkarteForm } from "./giftkarte";

const settled = (month: string, statement: number | null, paid: number | null): GiftkarteSettlement => ({
  month, statement_pkr: statement, paid_pkr: paid, paid_date: paid ? "2026-11-10" : "", reference: "", note: "",
});

describe("giftkarteRows", () => {
  const months = [
    { month: "2026-08", bills: 5, net_pkr: 40000, gift_pkr: 30000 },
    { month: "2026-09", bills: 5, net_pkr: 40000, gift_pkr: 20000 },
    { month: "2026-10", bills: 5, net_pkr: 40000, gift_pkr: 10000 },
    { month: "2026-11", bills: 5, net_pkr: 40000, gift_pkr: 8000 },
    { month: "2026-12", bills: 1, net_pkr: 5000, gift_pkr: 4000 },
  ];
  const { rows, outstanding, recorded } = giftkarteRows(months, [settled("2026-09", 20000, 20000), settled("2026-10", 12000, null)], "2026-12-07");
  const level = (m: string) => rows.find((r) => r.month === m)?.level;

  it("marks a month paid when the payment covers the gift part", () => {
    expect(level("2026-09")).toBe("paid");
  });

  it("is red when the statement differs from the till", () => {
    expect(level("2026-10")).toBe("red");
  });

  it("ages unpaid months from the month end", () => {
    expect(level("2026-08")).toBe("red"); // 97 days after August
    expect(level("2026-11")).toBe("open"); // 6 days after November
    expect(level("2026-12")).toBe("running");
  });

  it("sums what is still open, newest month first", () => {
    expect(outstanding).toBe(30000 + 10000 + 8000 + 4000);
    expect(rows[0].month).toBe("2026-12");
    expect(recorded).toBe(2);
  });
});

describe("readGiftkarteForm", () => {
  const base = { month: "2026-11", statement_pkr: "", paid_pkr: "", paid_date: "", reference: "", note: "" };

  it("accepts a statement alone", () => {
    expect(readGiftkarteForm({ ...base, statement_pkr: "8,000" })).toMatchObject({ ok: true, value: { statement_pkr: 8000, paid_pkr: null } });
  });

  it("needs a date with a payment", () => {
    expect(readGiftkarteForm({ ...base, paid_pkr: "8000" })).toEqual({ ok: false, error: "date" });
    expect(readGiftkarteForm({ ...base, paid_pkr: "8000", paid_date: "2026-12-05" }).ok).toBe(true);
  });

  it("refuses an empty entry, decimals and a bad month", () => {
    expect(readGiftkarteForm(base)).toEqual({ ok: false, error: "empty" });
    expect(readGiftkarteForm({ ...base, paid_pkr: "10.5" })).toEqual({ ok: false, error: "paid" });
    expect(readGiftkarteForm({ ...base, month: "2026-13", paid_pkr: "1" })).toEqual({ ok: false, error: "month" });
  });
});

describe("mergeSettlement", () => {
  it("keeps stored values where the new entry is blank", async () => {
    const { mergeSettlement } = await import("./giftkarte");
    const prev = { month: "2026-11", statement_pkr: 8000, paid_pkr: null, paid_date: "", reference: "ST-11", note: "" };
    const next = { month: "2026-11", statement_pkr: null, paid_pkr: 8000, paid_date: "2026-12-05", reference: "", note: "" };
    expect(mergeSettlement(prev, next)).toEqual({ month: "2026-11", statement_pkr: 8000, paid_pkr: 8000, paid_date: "2026-12-05", reference: "ST-11", note: "" });
    expect(mergeSettlement(null, next)).toEqual(next);
  });
});
