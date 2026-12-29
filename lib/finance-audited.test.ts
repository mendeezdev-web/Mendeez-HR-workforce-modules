import { describe, expect, it } from "vitest";
import { auditedChange, auditedFor, auditedMonths, checkAuditedDoc, checkAuditedText, mergeAuditedSheet, planAudited } from "./finance-audited";

const doc = {
  monthly: {
    month: ["2026-05", "2026-04", "bad"],
    net_sales: [27871451, null, 100],
    gross_profit: [15863330, 10576436, 50],
    operating_profit: [3113689, -2345583, 0],
    other_income: [0, 5690, 0],
    financial_cost: [553424, 493316, 0],
    tax: [278715, 198804, 0],
    net: [2281550, -3032013, 0],
  },
};

describe("auditedMonths", () => {
  it("turns parallel lists into one row per month, oldest first, skipping bad months", () => {
    const rows = auditedMonths(doc);
    expect(rows.map((r) => r.month)).toEqual(["2026-04", "2026-05"]);
    const may = auditedFor(rows, "2026-05");
    expect(may?.netSales).toBe(27871451);
    expect(may?.operatingProfit).toBe(3113689);
    expect(may?.net).toBe(2281550);
  });

  it("leaves blank lines null and does not estimate a margin without net sales", () => {
    const april = auditedFor(auditedMonths(doc), "2026-04");
    expect(april?.netSales).toBeNull();
    expect(april?.grossMargin).toBeNull();
    expect(april?.grossProfit).toBe(10576436);
  });

  it("works out gross margin to one decimal place from net sales", () => {
    const may = auditedFor(auditedMonths(doc), "2026-05");
    expect(may?.grossMargin).toBe(56.9); // 15863330 / 27871451 = 56.92%
  });

  it("returns nothing when the document has no monthly block", () => {
    expect(auditedMonths(null)).toEqual([]);
    expect(auditedMonths({ source: "x" })).toEqual([]);
  });

  it("returns null for a month the accounts do not have", () => {
    expect(auditedFor(auditedMonths(doc), "2026-12")).toBeNull();
  });
});

const good = {
  source: "Audited management accounts",
  as_of: "2026-05-31",
  monthly: {
    month: ["2026-04", "2026-05"],
    net_sales: [1, 2],
    gross_profit: [1, 2],
    operating_profit: [1, 2],
    net: [1, 2],
    other_income: [0, null],
  },
};

describe("checkAuditedDoc", () => {
  it("accepts a well-formed file and reports its span", () => {
    const res = checkAuditedDoc(good);
    expect(res).toEqual({ ok: true, months: 2, first: "2026-04", last: "2026-05", source: "Audited management accounts", asOf: "2026-05-31" });
  });

  it("refuses a file whose lists do not match the month list", () => {
    const bad = { ...good, monthly: { ...good.monthly, net: [1] } };
    expect(checkAuditedDoc(bad).ok).toBe(false);
  });

  it("refuses a missing required line", () => {
    const bad = { ...good, monthly: { ...good.monthly, net: undefined } };
    expect(checkAuditedDoc(bad).ok).toBe(false);
  });

  it("refuses a repeated month and a malformed month", () => {
    expect(checkAuditedDoc({ ...good, monthly: { ...good.monthly, month: ["2026-05", "2026-05"] } }).ok).toBe(false);
    expect(checkAuditedDoc({ ...good, monthly: { ...good.monthly, month: ["May 2026", "2026-05"] } }).ok).toBe(false);
    expect(checkAuditedDoc({ ...good, monthly: { ...good.monthly, month: ["2026-13", "2026-05"] } }).ok).toBe(false);
  });
});

describe("checkAuditedText", () => {
  it("refuses text that is not JSON", () => {
    expect(checkAuditedText("not json").ok).toBe(false);
  });

  it("parses a file with a byte-order mark", () => {
    const res = checkAuditedText("\uFEFF" + JSON.stringify(good));
    expect(res.ok).toBe(true);
  });
});

describe("an upload against the stored accounts", () => {
  const stored = {
    note: "kept",
    monthly: { month: ["2026-04", "2026-05"], net_sales: [10, 20], gross_profit: [5, 9], operating_profit: [2, 3], net: [1, 2], admin: [7, 8] },
    balance_sheet: { date: ["2026-05-31"] },
  };
  const head = ["Month", "Net Sales", "Gross profit", "Operating profit", "Net profit", "Sales tax"];

  it("a sheet adds its months, replaces only its own, and leaves every other month as it was", () => {
    const r = planAudited(stored, "Month,Net sales,Gross profit,Operating profit,Net\nJun 2026,\"1,000\",400,(50),-60\n2026-05,21,9,3,2\n", "sheet");
    if (!r.ok) throw new Error(r.error);
    expect(r.plan).toMatchObject({ months: 3, first: "2026-04", last: "2026-06", added: ["2026-06"], changed: ["2026-05"], dropped: [] });
    const rows = auditedMonths(r.doc);
    expect(rows.map((m) => [m.month, m.netSales, m.operatingProfit, m.net])).toEqual([["2026-04", 10, 2, 1], ["2026-05", 21, 3, 2], ["2026-06", 1000, -50, -60]]);
    // a line the sheet does not have stays for the months it did not touch and is blank for the ones it did
    expect(r.doc).toMatchObject({ note: "kept", balance_sheet: { date: ["2026-05-31"] }, monthly: { admin: [7, null, null] } });
  });

  it("refuses a sheet it would have to guess at", () => {
    const bad = (rows: string[][]) => { const r = mergeAuditedSheet(stored, rows); return r.ok ? "" : r.error; };
    expect(bad([["Net sales"], ["1"]])).toMatch(/no column called Month/);
    expect(bad([[...head, "Marketng"], ["2026-06", "1", "1", "1", "1", "", "5"]])).toMatch(/not known: Marketng/);
    expect(bad([["Month", "Net sales"], ["2026-06", "1"]])).toMatch(/no column for: gross profit/);
    expect(bad([head, ["Summer", "1", "1", "1", "1", ""]])).toMatch(/could not be read: "Summer"/);
    expect(bad([head, ["2026-06", "1", "1", "1", "x", ""]])).toMatch(/net: "x" is not a figure/);
    expect(bad([head, ["2026-06", "1", "1", "1", "", ""]])).toMatch(/no figure for: net/);
    expect(bad([head, ["2026-06", "1", "1", "1", "1", ""], ["Jun-26", "1", "1", "1", "1", ""]])).toMatch(/twice/);
    expect(bad([head])).toMatch(/no months/);
  });

  it("names a month the file leaves out, a month it empties, and a block it loses", () => {
    expect(auditedChange(stored, { monthly: { ...stored.monthly, month: ["2026-05", "2026-06"] } }).dropped).toEqual(["2026-04", "the balance sheet"]);
    const emptied = { ...stored, monthly: { ...stored.monthly, net_sales: [null, 20], gross_profit: [null, 9], operating_profit: [null, 3], net: [null, 2] } };
    expect(auditedChange(stored, emptied)).toEqual({ added: [], changed: [], dropped: ["2026-04"] });
    expect(auditedChange(stored, stored)).toEqual({ added: [], changed: [], dropped: [] });
    expect(auditedChange(null, stored)).toEqual({ added: ["2026-04", "2026-05"], changed: [], dropped: [] });
  });
});
