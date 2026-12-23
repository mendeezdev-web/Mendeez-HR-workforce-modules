import { describe, expect, it } from "vitest";
import { PETTY_SHEET_COLUMNS } from "@/lib/constants";
import { readXlsx } from "@/lib/finance/sheet-file";
import { checkPettyRows, duplicateProblems, pettyTotals, sheetAmount, sheetDate } from "@/lib/petty-sheet";
import { xlsxBytes } from "@/lib/services/xlsx";
import type { PettySheet } from "@/lib/types";

const head = PETTY_SHEET_COLUMNS.map((c) => c.label);
const good = ["1", "2026-12-01", "ocean mall", "Repair", "AC service", "V-1", "1,500", "Test Person", ""];
const sheet = (status: PettySheet["status"], rows: string[][]): PettySheet => {
  const c = checkPettyRows([head, ...rows], "2026-12-23");
  return { id: "a", file_name: "a.xlsx", by: "x", by_name: "X", at: "2026-12-02T00:00:00Z", status, lines: c.lines, total: c.total, history: [] };
};

describe("petty cash sheet", () => {
  it("reads dates day first and amounts with separators", () => {
    expect(sheetDate("07-12-2026")).toBe("2026-12-07");
    expect(sheetDate("7 Dec 2026")).toBe("2026-12-07");
    expect(sheetDate("31/02/2026")).toBe("");
    expect(sheetAmount("Rs 1,250.50")).toBe(1250.5);
    expect(sheetAmount("-5")).toBeNaN();
  });

  it("reads a good sheet, skipping blank and total lines", () => {
    const res = checkPettyRows([head, good, [], ["2"], ["", "", "", "", "Total", "", "1500"]], "2026-12-23");
    expect(res.problems).toEqual([]);
    expect(res.lines).toHaveLength(1);
    expect(res.lines[0].branch).toBe("Ocean Mall");
    expect(res.total).toBe(1500);
  });

  it("names the Excel row of each mistake", () => {
    const res = checkPettyRows([head, good, ["1", "2027-01-01", "Ocean Mall", "", "x", "v-1", "abc", "P", ""]], "2026-12-23");
    expect(res.ok).toBe(false);
    expect(res.problems.every((p) => p.startsWith("Row 3:"))).toBe(true);
    expect(res.problems).toHaveLength(5);
  });

  it("refuses a sheet without the template's columns", () => {
    expect(checkPettyRows([head.slice(0, 8), good], "2026-12-23").problems[0]).toContain("Remarks");
    expect(checkPettyRows([["a", "b"]], "2026-12-23").problems[0]).toContain("template");
  });

  it("stops a voucher that is waiting or approved, not one that was rejected", () => {
    const next = checkPettyRows([head, good], "2026-12-23").lines;
    expect(duplicateProblems(next, [sheet("approved", [good])])).toHaveLength(1);
    expect(duplicateProblems(next, [sheet("rejected", [good]), sheet("returned", [good])])).toEqual([]);
  });

  it("totals by status and leaves replaced sheets out", () => {
    const { all, branches } = pettyTotals([sheet("approved", [good]), sheet("waiting", [good]), sheet("replaced", [good])]);
    expect(all).toMatchObject({ requested: 3000, approved: 1500, pending: 1500, rejected: 0 });
    expect(branches).toHaveLength(1);
  });

  it("reads the columns back from its own template", async () => {
    const bytes = xlsxBytes([head], "Petty Cash", PETTY_SHEET_COLUMNS.map((c) => ({ width: c.width })));
    expect((await readXlsx(bytes, true))[0]).toEqual(head);
  });
});
