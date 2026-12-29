import { describe, expect, it } from "vitest";
import type { GlReconRow } from "@/lib/types";
import { bookBalanceOn, cleanRef, glReconcile, glRows, sameAmount, statementBalanceOn } from "./gl-recon";

const row = (row_id: string, date: string, amount: number, ref = "", description = ""): GlReconRow => ({ row_id, id: row_id, date, amount, ref, key: cleanRef(ref), description });
const run = (gl: GlReconRow[], bank: GlReconRow[], glB = { opening: 0, closing: 0 }, bankB: { opening: number | null; closing: number | null } = { opening: 0, closing: 0 }) =>
  glReconcile({ gl, bank, from: "2026-12-01", to: "2026-12-31", glBalance: glB, bankBalance: bankB });

describe("normalising", () => {
  it("cleans references", () => {
    expect(cleanRef("0001234")).toBe("1234");
    expect(cleanRef(" 12-34. ")).toBe("1234");
    expect(cleanRef("000")).toBe("");
  });
  it("signs GL debits plus and credits minus", () => {
    const g = { account: "hbl" as const, date: "2026-12-01", amount: 10, party: "", party_name: "", gl_code: "", ref: "" };
    expect(glRows([{ ...g, id: "a", side: "in" }, { ...g, id: "b", side: "out" }]).map((r) => r.amount)).toEqual([10, -10]);
  });
  it("allows GTech's whole-rupee rounding only", () => {
    expect(sameAmount(82821, 82820.8)).toBe(true);
    expect(sameAmount(82821, 82820.4)).toBe(false);
    expect(sameAmount(82820.5, 82820.8)).toBe(false);
    expect(sameAmount(-100, 100)).toBe(false);
  });
});

describe("passes", () => {
  it("puts each pair in the first pass that finds it", () => {
    const r = run(
      [row("G1", "2026-12-01", -500, "0001234"), row("G2", "2026-12-02", -600, "5678"), row("G3", "2026-12-03", 700, "998877")],
      [row("B1", "2026-12-01", -500, "1234"), row("B2", "2027-03-01", -600, "05678"), row("B3", "2026-12-05", 700, "", "IBFT 998877 from customer")],
    );
    expect(r.pairs.map((p) => [p.pass, p.gl.row_id, p.bank.row_id])).toEqual([[1, "G1", "B1"], [2, "G2", "B2"], [3, "G3", "B3"]]);
    expect(r.reconciled).toEqual({ count: 3, in: 700, out: 1100 });
  });
  it("stops at 180 days", () => {
    expect(run([row("G1", "2026-12-01", -5, "5678")], [row("B1", "2027-05-30", -5, "5678")]).pairs).toHaveLength(1);
    expect(run([row("G1", "2026-12-01", -5, "5678")], [row("B1", "2027-05-31", -5, "5678")]).pairs).toHaveLength(0);
  });
  it("uses each row once and prefers the nearest date", () => {
    const r = run([row("G1", "2026-12-01", -5, "5678"), row("G2", "2026-12-10", -5, "5678")], [row("B1", "2026-12-11", -5, "5678")]);
    expect(r.pairs.map((p) => p.gl.row_id)).toEqual(["G2"]);
    expect(r.buckets.unpresented.map((x) => x.row_id)).toEqual(["G1"]);
  });
  it("does not pair a plain word across dates", () => {
    expect(run([row("G1", "2026-12-01", 5, "payfast")], [row("B1", "2026-12-01", 5, "Payfast")]).pairs).toHaveLength(1);
    expect(run([row("G1", "2026-12-01", 5, "payfast")], [row("B1", "2026-12-20", 5, "Payfast")]).pairs).toHaveLength(0);
  });
});

describe("exceptions and variance", () => {
  it("sorts the four buckets and balances to zero", () => {
    const r = run(
      [row("G1", "2026-12-02", -100), row("G2", "2026-12-02", 200)], [row("B1", "2026-12-20", 30), row("B2", "2026-12-20", -4)],
      { opening: 1000, closing: 1100 }, { opening: 1000, closing: 1026 },
    );
    expect(Object.fromEntries(Object.entries(r.buckets).map(([k, v]) => [k, v.map((x) => x.row_id)]))).toEqual({ unpresented: ["G1"], transit: ["G2"], credits: ["B1"], debits: ["B2"] });
    expect(r.variance).toBe(0);
  });
  it("treats a cheque cleared after the period as open on its last day", () => {
    const r = run([row("G1", "2026-12-30", -100, "4455")], [row("B1", "2027-01-05", -100, "4455")], { opening: 1000, closing: 900 }, { opening: 1000, closing: 1000 });
    expect(r.reconciled.count).toBe(1);
    expect(r.variance).toBe(0);
  });
  it("marks a same-amount pair without a reference as likely, not reconciled", () => {
    const r = run([row("G1", "2026-12-02", 82821, "Merchant")], [row("B1", "2026-12-03", 82820.8)]);
    expect(r.pairs).toHaveLength(0);
    expect(r.likely_count).toBe(1);
    expect(r.likely.G1.row_id).toBe("B1");
    expect(r.buckets.transit).toHaveLength(1);
    expect(r.buckets.credits).toHaveLength(1);
  });
  it("reports ledger postings with no voucher, and blanks without a balance", () => {
    expect(run([row("G1", "2026-12-02", 50)], [], { opening: 0, closing: 80 }).unlisted).toBe(30);
    expect(run([], [], { opening: 0, closing: 80 }, { opening: null, closing: null }).variance).toBeNull();
  });
});

it("reads the bank book balance around the dates", () => {
  const e = [{ date: "2026-11-05", mode: "in" as const, amount: 100, void: false }, { date: "2026-12-05", mode: "out" as const, amount: 30, void: false }, { date: "2026-12-06", mode: "in" as const, amount: 9, void: true }];
  expect(bookBalanceOn(e, { date: "2026-11-01", amount: 1000 }, "2026-12-01", "2026-12-31")).toEqual({ opening: 1100, closing: 1070 });
  expect(bookBalanceOn(e, { date: "2026-11-01", amount: 1000 }, "2026-10-01", "2026-10-31")).toEqual({ opening: null, closing: null });
});

it("keeps the last statement balance for a bank with no line in the dates", () => {
  const l = (date: string, balance: number | null) => ({ id: date, seq: 1, account: "hbl" as const, date, description: "", ref: "", debit: 0, credit: 5, balance, category: "", note: "" });
  expect(statementBalanceOn([l("2026-10-20", 700), l("2027-01-04", 705)], "2026-12-01", "2026-12-31")).toEqual({ opening: 700, closing: 700 });
  expect(statementBalanceOn([l("2026-10-20", null)], "2026-12-01", "2026-12-31")).toEqual({ opening: null, closing: null });
  expect(statementBalanceOn([l("2026-12-20", 700)], "2026-12-01", "2026-12-31")).toEqual({ opening: 695, closing: 700 });
});
