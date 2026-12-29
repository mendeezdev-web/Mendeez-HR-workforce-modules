import { describe, expect, it } from "vitest";
import { fingerprint, fingerprints, importStatementRows } from "@/lib/records/bank";

const row = (o: Partial<{ date: string; credit: number; debit: number; description: string; balance: number | null }> = {}) => ({ date: "2026-12-01", credit: 0, debit: 5000, description: "IBFT to ALI KHAN 123456", balance: null as number | null, ...o });

describe("statement line ids", () => {
  it("keeps the plain id for a first line, so lines kept before stay matched", () => {
    expect(fingerprints([row()])[0]).toBe(fingerprint(row()));
  });
  it("numbers identical lines in one file instead of throwing the second away", () => {
    const ids = fingerprints([row(), row({ description: "IBFT to ALI KHAN 999999" }), row()]);
    expect(new Set(ids).size).toBe(3);
    expect(ids[1].endsWith("-2")).toBe(true);
    expect(ids[2].endsWith("-3")).toBe(true);
  });
  it("gives the same ids when the same file is read again, so a re-import adds nothing", () => {
    const rows = [row(), row(), row({ debit: 700 })];
    expect(fingerprints(rows)).toEqual(fingerprints(rows));
  });
  it("lines with different balances are already different", () => {
    expect(fingerprints([row({ balance: 10 }), row({ balance: 20 })]).every((id) => !id.includes("-"))).toBe(true);
  });
});

describe("a statement longer than one import", () => {
  it("is refused with its size, not cut short", async () => {
    const rows = Array.from({ length: 5001 }, () => ({ ...row(), ref: "", comment: "" }));
    await expect(importStatementRows("hbl", rows, "long.csv", "f@x")).rejects.toThrow(/5,001 lines.*5,000.*Nothing was saved/);
  });
});
