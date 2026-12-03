// CSV for the download routes (app/**/export/route.ts and the other route handlers that return a file).
//
// Every cell goes through csvCell. A text cell that starts with = + - @ or a tab or carriage return gets a leading
// apostrophe, so Excel and Google Sheets show it as text instead of running it as a formula. Numbers are written as
// they are, so a negative amount stays a number.

const FORMULA_START = /^[=+\-@\t\r]/;
// Text that is only a number (for example "-500.00", as a driver may return a decimal). It cannot run as a formula, so it
// is written unchanged and Excel reads it as a number.
const NUMBER_TEXT = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

export function csvCell(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let text = String(value);
  if (FORMULA_START.test(text) && !NUMBER_TEXT.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function csvRow(values: unknown[]): string {
  return values.map(csvCell).join(",");
}

/** A CSV download: UTF-8 byte-order mark (so Excel reads Urdu and other non-ASCII text), CRLF line ends, no caching. */
export function csvResponse(rows: unknown[][], filename: string): Response {
  const body = "﻿" + rows.map(csvRow).join("\r\n") + "\r\n";
  const safeName = filename.replace(/[^\w.-]+/g, "-");
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "Cache-Control": "no-store",
    },
  });
}
