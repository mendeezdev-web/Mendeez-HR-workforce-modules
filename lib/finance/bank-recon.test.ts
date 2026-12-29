import { describe, expect, it } from "vitest";
import type { BookEntry, GtechTxn, LineMatch, ShopRecord, StatementLine } from "@/lib/types";
import { balanceBreaks, bookBalances, cashFlow, categorise, checkEntry, duplicateOf, matchGtech, matchShop, isMoneyOut, parseStatement, reconcile, sideLabel, toIsoDate, withLedgerTotals, withPostexReceipts } from "./bank-recon";

let seq = 0;
const line = (p: Partial<StatementLine> & { date: string }): StatementLine => ({
  id: `L${++seq}`, seq, account: "hbl", description: "", ref: "", debit: 0, credit: 0, balance: null, category: "", note: "", ...p,
});
const gv = (p: Partial<GtechTxn> & { id: string; date: string; amount: number }): GtechTxn => ({
  account: "hbl", side: "in", party: "", party_name: "", gl_code: "", ref: "", ...p,
});
const rec = (p: Partial<ShopRecord> & { id: string; date: string; amount: number }): ShopRecord => ({
  store: "00100010004", store_name: "Atrium Mall", type: "deposit", bank: "", ref: "", ...p,
});
const entry = (p: Partial<BookEntry> & { id: string; date: string; amount: number }): BookEntry => ({
  seq: 1, account: "hbl", mode: "in", type: "cash_deposit", dept: "atrium", gl_code: "01020030010001", gl_name: "Trade Debtors", ref: "", note: "",
  by: "f@x", by_name: "F", at: "", void: false, ...p,
});

describe("parseStatement", () => {
  it("reads a header row, day/month dates and debit/credit columns", () => {
    const r = parseStatement("Date,Narration,Debit,Credit,Balance\n02/11/2026,CASH DEPOSIT 4471,,12462,1562000\n03/11/2026,KE bill,\"4,200\",,1557800\n,,,,");
    expect(r.rows).toEqual([
      { date: "2026-11-02", description: "CASH DEPOSIT 4471", ref: "", debit: 0, credit: 12462, balance: 1562000, comment: "" },
      { date: "2026-11-03", description: "KE bill", ref: "", debit: 4200, credit: 0, balance: 1557800, comment: "" },
    ]);
  });
  it("splits one amount column by its DR/CR marker", () => {
    const r = parseStatement("Txn Date\tDescription\tAmount\tDr/Cr\n2026-11-05\tIBFT\t500\tCR\n2026-11-05\tCharges\t50\tDR");
    expect(r.rows.map((x) => [x.credit, x.debit])).toEqual([[500, 0], [0, 50]]);
  });
  it("leaves out rows with no date or no amount and counts them", () => {
    expect(parseStatement("Date,Description,Debit,Credit\nOpening,,,\n2026-11-01,x,0,0").skipped).toBe(2);
  });
  it("rejects impossible dates instead of guessing", () => {
    expect(toIsoDate("31/02/2026")).toBe("");
    expect(toIsoDate("05-Nov-2026")).toBe("2026-11-05");
  });
});

describe("categorise", () => {
  it("uses the side of the line", () => {
    expect(categorise("CASH DEPOSIT", 100)).toBe("Shop deposit");
    expect(categorise("SALARY NOV", 0)).toBe("Salaries");
    expect(categorise("something", 0)).toBe("Unclassified");
  });
});

describe("matchGtech", () => {
  it("matches same date and amount first, then a date mismatch, then an amount mismatch, one to one", () => {
    const a = line({ date: "2026-11-02", credit: 1000 });
    const b = line({ date: "2026-11-02", credit: 1000 });
    const c = line({ date: "2026-11-03", credit: 5000 });
    const d = line({ date: "2026-11-04", credit: 9900 });
    const { pair, extra } = matchGtech([a, b, c, d], [
      gv({ id: "V1", date: "2026-11-02", amount: 1000 }),
      gv({ id: "V2", date: "2026-11-04", amount: 1000 }), // b: 2 days apart
      gv({ id: "V3", date: "2026-11-03", amount: 5000, side: "out" }), // wrong side: not c's
      gv({ id: "V4", date: "2026-11-04", amount: 10000 }), // d: 1% off on the same day
      gv({ id: "V5", date: "2026-11-03", amount: 777 }), // nothing on the statement
      gv({ id: "V6", date: "2026-12-30", amount: 777 }), // outside the statement's dates: not "extra"
    ]);
    expect(pair.get(a.id)).toMatchObject({ status: "matched", g: { id: "V1" } });
    expect(pair.get(b.id)).toMatchObject({ status: "date_mismatch", g: { id: "V2" } });
    expect(pair.get(c.id)).toBeUndefined();
    expect(pair.get(d.id)).toMatchObject({ status: "amount_mismatch", g: { id: "V4" } });
    expect(extra.map((x) => x.id).sort()).toEqual(["V3", "V5"]);
  });
  it("never pairs across banks", () => {
    const { pair } = matchGtech([line({ date: "2026-11-02", credit: 10, account: "hmb" })], [gv({ id: "V", date: "2026-11-02", amount: 10 })]);
    expect(pair.size).toBe(0);
  });
});

describe("matchShop", () => {
  it("matches a cash deposit by amount within 5 days after the shop date, preferring the slip number", () => {
    const used = new Set<string>();
    const l = line({ date: "2026-11-05", credit: 4684, description: "CDM 74688235" });
    const m = matchShop(l, [rec({ id: "A", date: "2026-11-04", amount: 4684 }), rec({ id: "B", date: "2026-11-03", amount: 4684, ref: "74688235" })], used);
    expect(m?.records.map((r) => r.id)).toEqual(["B"]);
    expect(used.has("B")).toBe(true);
  });
  it("does not use a record a second time", () => {
    const used = new Set(["A"]);
    expect(matchShop(line({ date: "2026-11-05", credit: 100 }), [rec({ id: "A", date: "2026-11-05", amount: 100 })], used)).toBeNull();
  });
  it("matches two deposits of one shop banked as one", () => {
    const m = matchShop(line({ date: "2026-11-02", credit: 41200 }), [rec({ id: "A", date: "2026-11-01", amount: 38704 }), rec({ id: "B", date: "2026-11-02", amount: 2496 })], new Set());
    expect(m?.how).toBe("2 shop deposits banked together");
  });
  it("matches a card settlement less the acquirer's fee", () => {
    const m = matchShop(line({ date: "2026-11-03", credit: 9750 }), [rec({ id: "S", type: "card_settlement", date: "2026-11-02", amount: 10000 })], new Set());
    expect(m).toMatchObject({ fee: 250, records: [{ id: "S" }] });
  });
  it("respects the bank the shop named", () => {
    expect(matchShop(line({ date: "2026-11-02", credit: 100, account: "hmb" }), [rec({ id: "A", date: "2026-11-02", amount: 100, bank: "hbl" })], new Set())).toBeNull();
  });
});

describe("reconcile", () => {
  it("counts every highlight and the unmatched shop records inside the statement dates", () => {
    const l1 = line({ date: "2026-11-02", credit: 1000 });
    const l2 = line({ date: "2026-11-03", debit: 300 });
    const r = reconcile([l1, l2], [gv({ id: "V1", date: "2026-11-02", amount: 1000, party: "0060001" })], [
      rec({ id: "A", date: "2026-11-02", amount: 1000 }),
      rec({ id: "B", date: "2026-11-03", amount: 55 }),
      rec({ id: "C", date: "2026-10-01", amount: 55 }),
    ], []);
    expect(r.counts).toMatchObject({ matched: 1, missing_in_gtech: 1, extra_in_gtech: 0, unmatched_deposits: 1 });
    expect(r.unmatched_shop.map((x) => x.id)).toEqual(["B"]);
    expect(r.lines[0].party_store_conflict).toBe(false);
  });
  it("flags a GTech customer that is a different shop from the deposit found", () => {
    const l1 = line({ date: "2026-11-02", credit: 1000 });
    const r = reconcile([l1], [gv({ id: "V1", date: "2026-11-02", amount: 1000, party: "0060015" })], [rec({ id: "A", date: "2026-11-02", amount: 1000 })], []);
    expect(r.lines[0].party_store_conflict).toBe(true);
  });
});

describe("cashFlow", () => {
  it("takes the opening from the running balance and classifies outflows by the book's GL, then the note", () => {
    const lines = [
      line({ date: "2026-10-31", credit: 100, balance: 1100 }),
      line({ date: "2026-11-02", credit: 500, balance: 1600, category: "Shop deposit" }),
      line({ date: "2026-11-03", debit: 200, balance: 1400 }),
      line({ date: "2026-11-04", debit: 50, balance: 1350, note: "Office tea" }),
    ];
    const book = entry({ id: "BB-1", date: "2026-11-03", amount: 200, mode: "out", type: "others", gl_code: "0300", gl_name: "Rent" });
    const recon = reconcile(lines, [], [], [book]);
    const map = new Map<string, LineMatch>(recon.lines.map((x) => [x.line.id, x]));
    const cf = cashFlow(lines, map, "hbl", "2026-11-01", "2026-11-30", {});
    expect(cf).toMatchObject({ opening: 1100, total_in: 500, total_out: 250, closing: 1350, statement_closing: 1350, difference: 0 });
    expect(cf.outflows.map((o) => o.label)).toEqual(["0300 Rent", "Office tea"]);
  });
  it("carries the book opening forward when the statement has no balance, and leaves it blank otherwise", () => {
    const lines = [line({ date: "2026-11-02", credit: 10 }), line({ date: "2026-11-05", credit: 20 })];
    const cf = cashFlow(lines, new Map(), "hbl", "2026-11-03", "2026-11-30", { hbl: { date: "2026-11-01", amount: 1000 } });
    expect(cf).toMatchObject({ opening: 1010, closing: 1030, statement_closing: null });
    expect(cashFlow(lines, new Map(), "hbl", "2026-11-03", "2026-11-30", {}).opening).toBeNull();
  });
});

describe("the way a line went", () => {
  it("reads Deposit as money in, though it starts with a D", () => {
    const r = parseStatement("Date,Narration,Amount,Type\n2026-11-05,Cash,500,Deposit\n2026-11-05,Transfer,70,Direct Credit\n2026-11-06,Cheque,50,Withdrawal\n2026-11-06,Fee,5,D\n2026-11-07,Fee,-6,");
    expect(r.rows.map((x) => [x.credit, x.debit])).toEqual([[500, 0], [70, 0], [0, 50], [0, 5], [0, 6]]);
    expect(parseStatement("Date,Narration,Amount,Transaction Type\n2026-11-05,Rent,500,Debit").rows[0]).toMatchObject({ debit: 500, credit: 0 });
  });
  it.each<[string, number, boolean]>([
    ["CR", 5, false], ["Cr.", 5, false], ["C", 5, false], ["Cash Deposit", 5, false], ["Receipt", 5, false], ["IN", 5, false],
    ["DR", 5, true], ["Dr.", 5, true], ["Debit", 5, true], ["Direct Debit", 5, true], ["Payment", 5, true], ["OUT", 5, true],
    ["IBFT", 5, false], ["IBFT", -5, true], ["", -5, true], ["", 5, false],
  ])("%s %d", (type, amount, out) => expect(isMoneyOut(type, amount)).toBe(out));
});

describe("a bank with no movement, and a bank with no statement", () => {
  const lines = [
    line({ date: "2026-11-02", credit: 500, balance: 1500 }),
    line({ date: "2026-10-20", account: "hmb", credit: 5, balance: 700 }),
  ];
  const openings = { hbl: { date: "2026-11-01", amount: 1000 }, postex: { date: "2026-11-01", amount: 30 }, dex: { date: "2026-11-01", amount: 4 } };
  it("carries the quiet banks forward, so the all-banks totals are not blank", () => {
    const cf = cashFlow(lines, new Map(), "all", "2026-11-01", "2026-11-30", openings);
    expect(cf).toMatchObject({ opening: 1734, closing: 2234, statement_closing: 2234, difference: 0 });
    // a bank nobody knows a balance for still leaves the total blank: it is not zero
    expect(cashFlow(lines, new Map(), "all", "2026-11-01", "2026-11-30", { ...openings, dex: undefined })).toMatchObject({ opening: null, closing: null, statement_closing: null });
  });
  it("is labelled not reconciled wherever no statement covers the dates", () => {
    const at = (side: "statement" | "book" | "gtech", b: "hbl" | "hmb" | "dex") => sideLabel(side, b, "2026-11-01", "2026-11-30", lines);
    expect(at("statement", "hbl")).toBe("bank statement");
    expect(at("statement", "dex")).toBe("not reconciled: no statement");
    expect(at("statement", "hmb")).toBe("not reconciled: no statement line in these dates (the last one is 2026-10-20)");
    expect(at("book", "hbl")).toMatch(/^not reconciled: no statement/);
    expect(at("gtech", "hbl")).toMatch(/^not reconciled: no statement/);
  });
});

describe("balanceBreaks", () => {
  it("finds a balance that does not follow the line before", () => {
    const b = balanceBreaks([line({ date: "2026-11-01", credit: 10, balance: 110 }), line({ date: "2026-11-02", debit: 5, balance: 100 })]);
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ expected: 105, found: 100 });
  });
});

describe("bank book", () => {
  const gl = [{ code: "01020030010001", name: "Trade Debtors" }];
  it("checks an entry: mode follows the type, no future dates, not before the opening", () => {
    const base = { account: "hbl", date: "2026-11-05", mode: "in", type: "cash_deposit", dept: "atrium", gl_code: "01020030010001", amount: "1,000" };
    expect(checkEntry(base, {}, gl, "2026-12-01")).toMatchObject({ entry: { amount: 1000, gl_name: "Trade Debtors" } });
    expect(checkEntry({ ...base, mode: "out" }, {}, gl, "2026-12-01")).toHaveProperty("error");
    expect(checkEntry({ ...base, type: "constructor" }, {}, gl, "2026-12-01")).toHaveProperty("error");
    expect(checkEntry({ ...base, dept: "constructor" }, {}, gl, "2026-12-01")).toHaveProperty("error");
    expect(checkEntry({ ...base, date: "2026-12-02" }, {}, gl, "2026-12-01")).toHaveProperty("error");
    expect(checkEntry(base, { hbl: { date: "2026-11-06", amount: 1 } }, gl, "2026-12-01")).toHaveProperty("error");
    expect(checkEntry({ ...base, gl_code: "01020110020002" }, {}, [], "2026-12-01")).toHaveProperty("error");
  });
  it("spots a double tap and keeps void entries out of the balance", () => {
    const e = [entry({ id: "BB-1", date: "2026-11-02", amount: 100 }), entry({ id: "BB-2", date: "2026-11-02", amount: 50, mode: "out", void: true })];
    expect(duplicateOf({ account: "hbl", date: "2026-11-02", mode: "in", amount: 100, dept: "atrium", ref: "" }, e)?.id).toBe("BB-1");
    expect(bookBalances(e, { hbl: { date: "2026-11-01", amount: 1000 } })[0]).toMatchObject({ in: 100, out: 0, balance: 1100 });
  });
});

describe("withPostexReceipts", () => {
  const v = (id: string, date: string, amount: number, extra: Partial<GtechTxn> = {}): GtechTxn => ({ id, account: "postex", date, side: "in", amount, party: "0010017", party_name: "PostEx", gl_code: "01020030010001", ref: "PostEx", ...extra });
  it("swaps GTech's late PostEx vouchers for PostEx's receipts from the complete date on, keeping the rest", () => {
    const gt = [v("BBR-1", "2026-10-20", 500), v("BBR-2", "2026-12-02", 876692), v("BBP-1", "2026-12-10", 45500, { side: "out", party: "S-1", party_name: "Supplier" }), v("HBL-1", "2026-12-02", 9, { account: "hbl" })];
    const out = withPostexReceipts(gt, { since: "2026-10-22", receipts: [
      { cpr: "CPR-A", date: "2026-12-01", cod: 876692, charges: 66282 },
      { cpr: "CPR-B", date: "2026-12-18", cod: 106713, charges: 11013 },
    ] });
    expect(out.map((g) => g.id).sort()).toEqual(["BBP-1", "BBR-1", "HBL-1", "PX-CPR-A", "PX-CPR-B", "PXC-CPR-A", "PXC-CPR-B"]);
    expect(out.find((g) => g.id === "PX-CPR-B")).toMatchObject({ side: "in", amount: 106713, party_name: "PostEx", date: "2026-12-18" });
    expect(out.find((g) => g.id === "PXC-CPR-A")).toMatchObject({ side: "out", amount: 66282 });
  });
});

describe("withLedgerTotals", () => {
  const g = (id: string, date: string, side: "in" | "out", amount: number): GtechTxn => ({ id, account: "postex", date, side, amount, party: "", party_name: id, gl_code: "", ref: "" });
  it("adds the ledger's unread payments as one line and takes the ledger opening", () => {
    const gt = [g("BBR-1", "2026-11-04", "in", 383790), g("BBP-1", "2026-11-05", "out", 51500), g("BBP-0", "2026-10-30", "out", 9)];
    const sides = { postex: "gtech" } as Record<string, "gtech">;
    const r = withLedgerTotals(gt, ["postex"], sides as never, [{ account: "postex", opening: 525937, debit: 383790, credit: 151500 }], "2026-11-01", "2026-11-30", {});
    expect(r.opening.postex).toMatchObject({ date: "2026-11-01", amount: 525937 });
    expect(r.gtech.find((x) => x.id === "GL-OUT-postex")).toMatchObject({ side: "out", amount: 100000, date: "2026-11-30" });
    expect(r.gtech.some((x) => x.id === "GL-IN-postex")).toBe(false);
    expect(r.adjusted).toEqual(["postex"]);
  });
  it("adds no ledger line for a bank with its own source, but fills a missing opening", () => {
    const r = withLedgerTotals([], ["hbl", "dex"], { hbl: "book", dex: "statement" } as never, [{ account: "hbl", opening: 1, debit: 5, credit: 5 }, { account: "dex", opening: 0, debit: 0, credit: 0 }], "2026-11-01", "2026-11-30", { hbl: { date: "2026-11-01", amount: 1397009 } });
    expect(r.adjusted).toEqual([]);
    expect(r.opening.hbl?.amount).toBe(1397009);
    expect(r.opening.dex).toMatchObject({ date: "2026-11-01", amount: 0 });
  });
});
