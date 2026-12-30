import { describe, expect, it } from "vitest";
import type { GlReconRow } from "@/lib/types";
import { bookBalanceOn, cleanRef, glReconcile, glRows, partyDepts, sameAmount, statementBalanceOn } from "./gl-recon";

const row = (row_id: string, date: string, amount: number, ref = "", description = "", depts: string[] = []): GlReconRow => ({ row_id, id: row_id, date, amount, ref, key: cleanRef(ref), description, depts });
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
  it("allows GTech's rounded or dropped paisa only", () => {
    expect(sameAmount(82821, 82820.8)).toBe(true);
    expect(sameAmount(-82821, -82820.4)).toBe(false);
    expect(sameAmount(2557, 2557.65)).toBe(true);
    expect(sameAmount(2556, 2557.65)).toBe(false);
    expect(sameAmount(-82820.5, -82820.8)).toBe(false);
    expect(sameAmount(-100, 100)).toBe(false);
  });
});

it("lets a deposit differ by up to 90 paisa, either way", () => {
  expect(sameAmount(100.5, 101.4)).toBe(true);
  expect(sameAmount(101.4, 100.5)).toBe(true);
  expect(sameAmount(100.5, 101.41)).toBe(false);
  expect(sameAmount(-100.5, -101.4)).toBe(false);
});

describe("passes", () => {
  it("puts each pair in the first pass that finds it", () => {
    const r = run(
      [row("G1", "2026-12-01", -500, "0001234"), row("G2", "2026-12-02", -600, "5678"), row("G3", "2026-12-03", -700, "998877")],
      [row("B1", "2026-12-01", -500, "1234"), row("B2", "2027-03-01", -600, "05678"), row("B3", "2026-12-05", -700, "", "IBFT 998877 to vendor")],
    );
    expect(r.pairs.map((p) => [p.pass, p.gl.row_id, p.bank.row_id])).toEqual([[1, "G1", "B1"], [2, "G2", "B2"], [3, "G3", "B3"]]);
    expect(r.reconciled).toEqual({ count: 3, in: 0, out: 1800 });
  });
  it("reaches six months, whatever the date", () => {
    expect(run([row("G1", "2026-12-01", -5, "5678")], [row("B1", "2027-06-03", -5, "5678")]).pairs).toHaveLength(1);
    expect(run([row("G1", "2026-12-01", -5, "5678")], [row("B1", "2027-06-04", -5, "5678")]).pairs).toHaveLength(0);
  });
  it("uses each row once and prefers the nearest date", () => {
    const r = run([row("G1", "2026-12-01", -5, "5678"), row("G2", "2026-12-10", -5, "5678")], [row("B1", "2026-12-11", -5, "5678")]);
    expect(r.pairs.map((p) => p.gl.row_id)).toEqual(["G2"]);
    expect(r.buckets.unpresented.map((x) => x.row_id)).toEqual(["G1"]);
  });
  it("does not pair a plain word across dates", () => {
    expect(run([row("G1", "2026-12-01", -5, "transfer")], [row("B1", "2026-12-01", -5, "Transfer")]).pairs).toHaveLength(1);
    expect(run([row("G1", "2026-12-01", -5, "transfer")], [row("B1", "2026-12-20", -5, "Transfer")]).pairs).toHaveLength(0);
  });
});

describe("deposits: date, amount and shop", () => {
  const gl = (date: string, amount: number, depts: string[], id = "G1", ref = "Cash deposit") => row(id, date, amount, ref, "", depts);
  const bk = (date: string, amount: number, dept: string, id = "B1", ref = "") => row(id, date, amount, ref, "", [dept]);
  it("knows the shop or department behind a GTech customer", () => {
    expect(partyDepts("0060015")).toEqual(["dolmen"]);
    expect(partyDepts("0060006")).toEqual(["ocean"]);
    expect(partyDepts("0010017")).toEqual(["ecommerce", "advance"]);
    expect(partyDepts("0099999")).toEqual([]);
  });
  it("reconciles without a reference, up to 3 days apart", () => {
    expect(run([gl("2026-12-01", 11464, ["tariq"])], [bk("2026-12-01", 11464, "tariq")]).pairs.map((p) => p.pass)).toEqual([4]);
    expect(run([gl("2026-12-01", 11464, ["tariq"])], [bk("2026-12-04", 11464, "tariq")]).pairs).toHaveLength(1);
    expect(run([gl("2026-12-01", 11464, ["tariq"])], [bk("2026-12-05", 11464, "tariq")]).pairs).toHaveLength(0);
  });
  it("takes a Payfast receipt under Head Office too, with the paisa GTech dropped, but not under a shop", () => {
    expect(run([gl("2026-12-02", 7151, partyDepts("0010028"))], [bk("2026-12-02", 7151.21, "ho")]).pairs).toHaveLength(1);
    expect(run([gl("2026-12-06", 13588, partyDepts("0010028"))], [bk("2026-12-06", 13587.86, "squareone")]).pairs).toHaveLength(0);
    expect(run([gl("2026-12-02", 900, partyDepts("0010017"))], [bk("2026-12-02", 900, "ho")]).pairs).toHaveLength(0);
  });

  it("takes a courier receipt under Ecommerce or Advance Customer", () => {
    for (const d of ["ecommerce", "advance"]) expect(run([gl("2026-12-01", 900, partyDepts("0010017"))], [bk("2026-12-01", 900, d)]).pairs).toHaveLength(1);
    expect(run([gl("2026-12-01", 900, partyDepts("0010017"))], [bk("2026-12-01", 900, "tariq")]).pairs).toHaveLength(0);
  });
  it("leaves another shop's deposit as likely, even when the reference agrees", () => {
    const r = run([gl("2026-12-01", 5992, ["luckyone"], "G1", "778899")], [bk("2026-12-01", 5992, "atrium", "B1", "778899")]);
    expect(r.pairs).toHaveLength(0);
    expect(r.likely.G1.row_id).toBe("B1");
  });
  it("gives each of two equal amounts to its own shop", () => {
    const r = run([gl("2026-12-01", 500, ["tariq"], "G1"), gl("2026-12-01", 500, ["ocean"], "G2")], [bk("2026-12-01", 500, "ocean", "B1"), bk("2026-12-01", 500, "tariq", "B2")]);
    expect(r.pairs.map((p) => [p.gl.row_id, p.bank.row_id]).sort()).toEqual([["G1", "B2"], ["G2", "B1"]]);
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
  it("marks a same-amount deposit with no known shop as likely, not reconciled", () => {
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
