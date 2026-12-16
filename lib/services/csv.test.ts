import { describe, expect, it } from "vitest";
import { csvCell, csvRow, csvResponse } from "@/lib/services/csv";

describe("csvCell: spreadsheet formula injection", () => {
  it.each([
    ['=HYPERLINK("http://evil")', `"'=HYPERLINK(""http://evil"")"`],
    ["+1+1", "'+1+1"],
    ["-2 pieces", "'-2 pieces"],
    ["@SUM(A1)", "'@SUM(A1)"],
    ["\tcmd", "'\tcmd"],
  ])("neutralises a leading formula character: %j", (input, expected) => {
    expect(csvCell(input)).toBe(expected);
  });

  it("leaves numbers alone, so a negative amount stays a number", () => {
    expect(csvCell(-500)).toBe("-500");
    expect(csvCell(1234.5)).toBe("1234.5");
  });

  it("leaves numeric text alone, so a decimal returned as a string stays a number", () => {
    expect(csvCell("-500.00")).toBe("-500.00");
    expect(csvCell("+12")).toBe("+12");
    expect(csvCell("-1.5e3")).toBe("-1.5e3");
  });

  it("still neutralises text that only looks numeric at the start", () => {
    expect(csvCell("-1+1")).toBe("'-1+1");
    expect(csvCell("-500 pieces")).toBe("'-500 pieces");
  });
});

describe("csvCell: quoting", () => {
  it("quotes text containing commas, quotes or line breaks", () => {
    expect(csvCell("Ahmed, Khan")).toBe('"Ahmed, Khan"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
  });

  it("writes empty for null, undefined and non-finite numbers", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(NaN)).toBe("");
  });

  it("writes plain text unchanged", () => {
    expect(csvCell("plain")).toBe("plain");
  });
});

describe("csvRow and csvResponse", () => {
  it("joins cells with commas", () => {
    expect(csvRow(["a", 1, "=b"])).toBe("a,1,'=b");
  });

  it("returns a UTF-8 CSV download with a byte-order mark and no caching", async () => {
    const res = csvResponse([["h"], ["v"]], "report 2026/01.csv");
    expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="report-2026-01.csv"');
    // Read the raw bytes: Response.text() strips the BOM, which is exactly what Excel needs to see.
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes.slice(3))).toBe("h\r\nv\r\n");
  });
});
