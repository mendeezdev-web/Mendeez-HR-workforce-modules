import { describe, expect, it } from "vitest";
import { PETTY_SHEET_COLUMNS } from "@/lib/constants";
import { readXlsx } from "@/lib/finance/sheet-file";
import { pettyPdf } from "@/lib/petty-pdf";
import { checkPettyDraft, checkPettyRows, duplicateProblems, parsePettyRead, pettyChanges, pettyTotals, sheetAmount, sheetDate, sheetPhotos } from "@/lib/petty-sheet";
import { xlsxBytes } from "@/lib/services/xlsx";
import type { PettyDraftLine, PettySheet } from "@/lib/types";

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
    expect(res.problems).toHaveLength(4);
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

  const typed = (over: Partial<PettyDraftLine> = {}): PettyDraftLine => ({ date: "2026-12-01", branch: "Ocean Mall", category: "Repair", description: "AC service", voucher: "V-1", amount: "1500", requested_by: "Test Person", remarks: "", photos: [], ...over });

  it("checks typed entries without skipping any, and keeps their photos", () => {
    const res = checkPettyDraft([typed({ photos: ["p", "p"] }), typed({ voucher: "V-2", photos: ["p", "q"] })], "2026-12-23");
    expect(res.ok).toBe(true);
    expect(sheetPhotos(res.lines)).toEqual([{ id: "p", entries: [1, 2] }, { id: "q", entries: [2] }]);
    const bad = checkPettyDraft([typed(), typed({ amount: "", voucher: "", description: "Total fuel" }), typed()], "2026-12-23");
    expect(bad.lines).toHaveLength(3);
    expect(bad.problems).toContain("Entry 2: Amount is empty.");
    expect(bad.problems.at(-1)).toBe("Entry 3: Voucher / Bill Number V-1 of Ocean Mall is already on entry 1.");
    expect(checkPettyDraft([], "2026-12-23").ok).toBe(false);
  });

  it("needs only the amount, typed or in Excel, and never calls entries without a voucher duplicates", () => {
    const bare = typed({ date: "", branch: "", category: "", description: "", voucher: "", requested_by: "" });
    const res = checkPettyDraft([bare, bare], "2026-12-23");
    expect(res).toMatchObject({ ok: true, total: 3000 });
    const excel = checkPettyRows([head, ["", "", "", "", "", "", "500"], ["", "", "", "", "Total", "", "500"]], "2026-12-23");
    expect(excel).toMatchObject({ ok: true, total: 500 });
    const sent = { ...sheet("approved", [good]), lines: res.lines };
    expect(duplicateProblems(res.lines, [sent])).toEqual([]);
    expect(pettyTotals([sent]).branches[0].branch).toBe("Not given");
    expect(checkPettyDraft([{ ...bare, date: "2027-01-01" }], "2026-12-23").problems).toEqual(["Entry 1: Date is in the future."]);
  });

  it("follows entries without a voucher through an edit", () => {
    const lines = (...d: PettyDraftLine[]) => checkPettyDraft(d, "2026-12-23").lines;
    const [tea, fuel, fuel2] = [typed({ voucher: "", description: "Tea", amount: "100" }), typed({ voucher: "", description: "Fuel", amount: "200" }), typed({ voucher: "", description: "Fuel", amount: "300" })];
    expect(pettyChanges(lines(tea, fuel, fuel2), lines(fuel, { ...fuel2, amount: "350" }))).toEqual([
      'Fuel: Amount (PKR) changed from "300" to "350"',
      "Removed Tea: Rs 100",
    ]);
    expect(pettyChanges(lines(tea, tea), lines(tea))).toEqual(["Removed Tea: Rs 100"]);
  });

  it("says what an edit changed", () => {
    const lines = (...d: PettyDraftLine[]) => checkPettyDraft(d, "2026-12-23").lines;
    const before = lines(typed(), typed({ voucher: "V-2" }));
    expect(pettyChanges(before, before)).toEqual([]);
    expect(pettyChanges(before, lines(typed({ amount: "1600", photos: ["p"] }), typed({ voucher: "V-3" })))).toEqual([
      'V-1 of Ocean Mall: Amount (PKR) changed from "1500" to "1600"',
      "V-1 of Ocean Mall: photos changed (0 before, 1 now)",
      "Added V-3 of Ocean Mall: AC service, Rs 1500",
      "Removed V-2 of Ocean Mall: AC service, Rs 1500",
    ]);
  });

  it("takes one or many entries from the photo reader and leaves out what it could not read", () => {
    const read = parsePettyRead('```json\n{"entries":[{"date":"2026-12-01","description":"Tea","amount":250,"voucher":null},{"date":"soon","description":"Fuel","amount":"-4"},{}]}\n```');
    expect(read).toHaveLength(2);
    expect(read[0]).toMatchObject({ date: "2026-12-01", description: "Tea", amount: "250", voucher: "" });
    expect(read[1]).toMatchObject({ date: "", amount: "" });
    expect(parsePettyRead("sorry")).toEqual([]);
  });

  it("makes a PDF with text the built-in font lacks, and counts photos that did not load", async () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const drawn: string[] = [];
    const lines = checkPettyDraft([typed({ photos: ["p"] }), typed({ voucher: "V-2", description: "\u0686\u0627\u0626\u06d2" })], "2026-12-23").lines;
    const { doc, missing } = await pettyPdf({ sheets: [{ ...sheet("waiting", [good]), lines, total: 3000 }], month: "", photo: async () => null, textImage: (t) => (drawn.push(t), { data: png, height: 5 }) });
    expect(new Set(drawn)).toEqual(new Set(["\u0686\u0627\u0626\u06d2"]));
    expect(missing).toBe(1);
    expect(doc.output().startsWith("%PDF")).toBe(true);
  });
});
