// Reads the dollar-card sheet (the Google Sheets CSV) and turns it into plain rows: {d:'YYYY-MM-DD', desc, dr} for a
// charge and {d, cr, pkr} for a top-up. Pure functions with no Node imports, so the BROWSER runs this before anything
// is sent: the card number, the tracking id and the name a top-up was bought from never leave the computer.
// Port of finance-dashboard/lib/cardsheet.js.

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

export type ChargeRow = { d: string; desc: string; dr: number };
export type TopupRow = { d: string; cr: number; pkr: number | null };
export type SheetResult = {
  ok: boolean;
  rows: (ChargeRow | TopupRow)[];
  balance: number | null;
  problems: string[];
  stats: { rows: number; charges: number; topups: number; first: string | null; last: string | null; date_carried_forward: number; charged_usd: number; topped_usd: number };
};

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let r: string[] = [];
  let c = "";
  let q = false;
  const t = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"') {
        if (t[i + 1] === '"') { c += '"'; i++; } else q = false;
      } else c += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { r.push(c); c = ""; }
    else if (ch === "\n") { r.push(c); rows.push(r); r = []; c = ""; }
    else if (ch !== "\r") c += ch;
  }
  if (c !== "" || r.length) { r.push(c); rows.push(r); }
  return rows;
}

// "21 Oct, 2024", "19-Mar-26", "9-August-26", "2026-03-19" -> "2026-03-19"; else null.
// All-number dates such as 3/4/2026 are refused on purpose: day-first and month-first cannot be told apart.
export function parseDate(s: string | undefined): string | null {
  const t = String(s || "").trim();
  if (!t) return null;
  let y: number, mo: number, d: number;
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else {
    m = t.match(/^(\d{1,2})[\s\-\/.]+([A-Za-z]{3,9})[\s,\-\/.]+(\d{2,4})$/);
    if (!m) return null;
    d = +m[1];
    mo = MONTHS[m[2].slice(0, 3).toLowerCase()];
    y = +m[3];
  }
  if (y < 100) y += 2000;
  if (!mo || mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2015 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1) return null; // 31 Feb and friends
  return dt.toISOString().slice(0, 10);
}

// "$1,234.50" -> 1234.5 ; "-$0.01" -> -0.01 ; "" -> null ; text -> null
export function parseMoney(s: string | undefined): number | null {
  const t = String(s == null ? "" : s).trim();
  if (!t) return null;
  const neg = /^\(.*\)$/.test(t) || /^-/.test(t.replace(/[$\s]/g, ""));
  const n = Number(t.replace(/[^0-9.]/g, ""));
  if (!/[0-9]/.test(t) || !Number.isFinite(n)) return null;
  return neg ? -n : n;
}

const norm = (h: string) => String(h || "").toLowerCase().replace(/[^a-z#]/g, "");

export function readCardSheet(text: string): SheetResult {
  const all = parseCsv(text);
  const problems: string[] = [];
  let hi = -1;
  for (let i = 0; i < Math.min(all.length, 15); i++) {
    const hs = all[i].map(norm);
    if (hs.includes("date") && hs.includes("description") && (hs.includes("dr") || hs.includes("debit"))) { hi = i; break; }
  }
  const empty: SheetResult["stats"] = { rows: 0, charges: 0, topups: 0, first: null, last: null, date_carried_forward: 0, charged_usd: 0, topped_usd: 0 };
  if (hi < 0) return { ok: false, rows: [], balance: null, problems: ["This does not look like the card sheet: no row with the headings Date, Description and Dr. was found."], stats: empty };

  const H = all[hi].map(norm);
  const col = (...names: string[]) => {
    for (const n of names) { const k = H.indexOf(n); if (k >= 0) return k; }
    return -1;
  };
  const ix = { date: col("date"), desc: col("description"), dr: col("dr", "debit"), cr: col("cr", "credit"), bal: col("balance"), pkr: col("pkrreceived", "pkr") };
  if (ix.cr < 0) problems.push("No Cr. column was found, so top-ups cannot be read.");
  if (ix.pkr < 0) problems.push('No "PKR Received" column was found, so the rupee cost of charges cannot be worked out.');

  let rows: (ChargeRow | TopupRow)[] = [];
  let lastDate: string | null = null;
  let balance: number | null = null;
  let skippedNoDate = 0;
  let badAmount = 0;
  let carried = 0;
  const badDates: string[] = [];
  const limit = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10); // a date after tomorrow is a typing mistake

  for (let i = hi + 1; i < all.length; i++) {
    const r = all[i];
    const dr = parseMoney(r[ix.dr]);
    const cr = ix.cr >= 0 ? parseMoney(r[ix.cr]) : null;
    const has = (dr && dr !== 0) || (cr && cr !== 0);
    let d: string | null = parseDate(r[ix.date]);
    if (d && d > limit) d = null;
    if (!has) continue; // blank and formula-only rows
    if ((dr && dr < 0) || (cr && cr < 0) || (dr && cr)) { badAmount++; continue; }
    if (!d) {
      if (String(r[ix.date] || "").trim() || !lastDate) {
        skippedNoDate++;
        if (badDates.length < 3) badDates.push(String(r[ix.date] || "(blank)").trim().slice(0, 20));
        continue;
      }
      d = lastDate;
      carried++;
    }
    lastDate = d;
    const b = ix.bal >= 0 ? parseMoney(r[ix.bal]) : null;
    if (b !== null) balance = b;
    if (dr) rows.push({ d, desc: String(r[ix.desc] || "").slice(0, 80), dr });
    else {
      const pkr = ix.pkr >= 0 ? parseMoney(r[ix.pkr]) : null;
      rows.push({ d, cr: cr ?? 0, pkr: pkr && pkr > 0 ? pkr : null }); // no description on purpose
    }
  }
  if (skippedNoDate) problems.push(`${skippedNoDate} row(s) with an amount had a date that could not be read or lies in the future, and were left out: ${badDates.join(", ")}. Correct the date in the sheet and upload again.`);
  if (badAmount) problems.push(`${badAmount} row(s) had a negative amount or both a charge and a top-up and were left out.`);

  // the sheet is kept oldest first; if it is not, sort it (the rupee cost uses "the last top-up before")
  let outOfOrder = 0;
  for (let i = 1; i < rows.length; i++) if (rows[i].d < rows[i - 1].d) outOfOrder++;
  if (outOfOrder > rows.length * 0.02) problems.push(`${outOfOrder} rows are out of date order; the file is sorted before it is sent.`);
  if (outOfOrder) rows = rows.map((x, k) => ({ x, k })).sort((a, b) => (a.x.d < b.x.d ? -1 : a.x.d > b.x.d ? 1 : a.k - b.k)).map((o) => o.x);

  const charges = rows.filter((x): x is ChargeRow => "dr" in x);
  const tops = rows.filter((x): x is TopupRow => "cr" in x);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    ok: rows.length > 0,
    rows,
    balance,
    problems: rows.length ? problems : problems.concat(["No charge or top-up was found in the file."]),
    stats: {
      rows: rows.length,
      charges: charges.length,
      topups: tops.length,
      first: rows.length ? rows[0].d : null,
      last: rows.length ? rows[rows.length - 1].d : null,
      date_carried_forward: carried,
      charged_usd: r2(charges.reduce((a, x) => a + x.dr, 0)),
      topped_usd: r2(tops.reduce((a, x) => a + x.cr, 0)),
    },
  };
}
