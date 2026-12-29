// The daily Google Ads sheet. A read-only script inside the Mendeez Google Ads account rewrites a Google Sheet every
// morning (04:00-05:00 Pakistan time); one tab is published as CSV: date, spend, orders, revenue, clicks, impressions, in
// rupees, for the last 30 days. It stands in for the Google Ads connection. No server imports.
import type { AdDay } from "@/lib/marketing/channel-math";

const HEADER = ["date", "spend", "orders", "revenue"];
export const GOOGLE_SHEET_LINK = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/e\/[\w-]+\/pub\?[^\s]+$/;

/** The day rows of the published sheet. Throws a plain message when it is not the sheet this app knows. */
export function parseGoogleSheet(text: string): Record<string, AdDay> {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  const cells = (l: string) => l.split(",").map((x) => x.trim().replace(/"/g, ""));
  const head = cells((lines.shift() || "").toLowerCase());
  if (HEADER.some((c, i) => head[i] !== c)) throw new Error("the sheet does not start with date, spend, orders, revenue");
  const out: Record<string, AdDay> = {};
  for (const l of lines) {
    const c = cells(l);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c[0] || "")) continue;
    // a blank cell is not a zero: Number("") is 0, so it is refused here
    const v = c.slice(1, 4).map((x) => (x === "" ? NaN : Number(x)));
    if (v.length < 3 || v.some((x) => !Number.isFinite(x) || x < 0)) continue;
    out[c[0]] = { spend: v[0], orders: v[1], revenue: v[2] };
  }
  if (!Object.keys(out).length) throw new Error("the sheet has no day rows");
  return out;
}

export const newestDay = (rows: Record<string, unknown>): string | null => Object.keys(rows).sort().pop() ?? null;
