import { describe, expect, it } from "vitest";
import { readStatement } from "@/components/aed-statement-upload";
import { AED_STATEMENT_EXAMPLE_CSV } from "@/lib/constants";
import { vendorSummary } from "@/lib/live/aed-vendors";
import type { AedRow, AedVendor } from "@/lib/types";

const HEAD = "Date,Description,Tracking ID,Card #,Debit,Credit\r\n";

describe("AED vendor statement upload", () => {
  it("refuses the example file as it was downloaded, and after Excel has saved it again", () => {
    expect(readStatement(AED_STATEMENT_EXAMPLE_CSV)).toEqual({ error: expect.stringContaining("only the example lines") });
    const excel = HEAD + "1-Dec-26,EXAMPLE top-up received,TOPUP-0001,0,,5000\r\n2-Dec-26,EXAMPLE Facebook ads,TRX-0001,0,350,\r\n";
    expect(readStatement(excel)).toEqual({ error: expect.stringContaining("only the example lines") });
  });

  it("names the line when real figures were typed in but the example description was left", () => {
    const read = readStatement(HEAD + "15-Dec-26,Meta ads,TRX-9,1913,75.5,\r\n16-Dec-26,EXAMPLE Facebook ads,TRX-10,1913,920,\r\n");
    expect(read).toEqual({ error: expect.stringContaining('line 3 ("EXAMPLE Facebook ads")') });
  });

  it("reads real lines and leaves out an example line that was not removed", () => {
    const read = readStatement(HEAD + "1-Dec-26,EXAMPLE top-up received,TOPUP-0001,0,,5000\r\n15-Dec-26,Meta ads,TRX-9,1913,75.5,\r\n");
    expect(read).toMatchObject({ refused: 0, debit: 75.5, credit: 0, lines: [{ d: "2026-12-15", desc: "Meta ads", card4: "1913" }] });
  });
});

describe("rupee values of a vendor's ledger", () => {
  const vendor: AedVendor = { id: "V", name: "V", commission_pct: 0, card4: "1913", opening_aed: 0, note: "", by: "x", at: "" };
  const row = (id: string, d: string, kind: "credit" | "debit", aed: number, desc: string, pkr: number | null = null): AedRow =>
    ({ id, vendor: "V", d, kind, aed, desc, pkr, ref: "", card4: "", src: "statement", note: "", by: "x", at: id });
  const sum = (rows: AedRow[]) => vendorSummary({ vendors: [vendor], rows, rates: [] }, vendor, "", "", "2026-12-30");

  it("takes the rate from a statement top-up's own words", () => {
    const s = sum([row("1", "2026-11-02", "credit", 6535.95, "Top-up received - Nov topup 1 (PKR 500,000 @ 76.5)"), row("2", "2026-11-03", "debit", 100, "Facebook ads")]);
    expect(s.rate).toEqual({ rate: 76.5, d: "2026-11-02" });
    expect(s.credits.pkr_paid).toBe(500000);
    expect(s.platforms[0].pkr).toBe(7650);
  });

  it("uses typed rupees before the words, and ignores words that do not match the dirhams", () => {
    expect(sum([row("1", "2026-11-02", "credit", 1000, "Top-up (PKR 76,500 @ 76.5)", 77000)]).rate?.rate).toBe(77);
    expect(sum([row("1", "2026-11-02", "credit", 1000, "Top-up (PKR 500,000 @ 76.5)")]).rate).toBeNull();
  });
});
