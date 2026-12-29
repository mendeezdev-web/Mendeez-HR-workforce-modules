import { describe, expect, it } from "vitest";
import { GOOGLE_SHEET_LINK, newestDay, parseGoogleSheet } from "@/lib/marketing/google-script-feed";

const HEAD = "Date,Spend,Orders,Revenue,Clicks,Impressions";

describe("the daily Google Ads sheet", () => {
  it("reads the day rows", () => {
    const rows = parseGoogleSheet(`\uFEFF${HEAD}\r\n2026-12-01,1500.5,3,12000,40,900\r\n"2026-12-02",0,0,0,0,0\r\n`);
    expect(rows).toEqual({ "2026-12-01": { spend: 1500.5, orders: 3, revenue: 12000 }, "2026-12-02": { spend: 0, orders: 0, revenue: 0 } });
    expect(newestDay(rows)).toBe("2026-12-02");
  });
  it("leaves out a day with a blank, wrong or negative figure instead of counting it as zero", () => {
    expect(Object.keys(parseGoogleSheet(`${HEAD}\n2026-12-01,,3,1\n2026-12-02,x,3,1\n2026-12-03,-5,3,1\n2026-12-04,5,3,1\nTotal,5,3,1`))).toEqual(["2026-12-04"]);
  });
  it("refuses a page that is not the sheet, and an empty sheet", () => {
    expect(() => parseGoogleSheet("<!doctype html><html>")).toThrow(/does not start with/);
    expect(() => parseGoogleSheet(HEAD)).toThrow(/no day rows/);
  });
  it("accepts only a published Google Sheets link", () => {
    expect(GOOGLE_SHEET_LINK.test("https://docs.google.com/spreadsheets/d/e/2PACX-abc_1/pub?gid=0&single=true&output=csv")).toBe(true);
    expect(GOOGLE_SHEET_LINK.test("https://example.com/spreadsheets/d/e/x/pub?output=csv")).toBe(false);
  });
});
