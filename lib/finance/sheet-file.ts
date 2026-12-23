// Reads a spreadsheet file into rows of text, in the browser (and in tests under Node): .xlsx, .csv / .txt, and the
// ".xls" exports that are really an HTML table (several bank portals save those). A true Excel 97-2003 .xls (binary)
// cannot be read here: the person is asked to save it as .xlsx or CSV.
//
// No library: an .xlsx is a zip of XML files. The zip is walked by hand and each part inflated with the platform's
// DecompressionStream("deflate-raw"). Dates kept as Excel serial numbers in date-formatted cells come out as
// YYYY-MM-DD, so the statement and courier parsers see the same text a CSV export would give them.
import { BUILTIN_DATE, ENT } from "@/lib/constants";
import { parseDelimited } from "./bank-recon";

export class SheetError extends Error {}

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") throw new SheetError("This browser cannot open Excel files. Save the file as CSV and upload that.");
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The files inside a zip, by name. Only stored (0) and deflated (8) entries; anything else is skipped. */
export async function unzip(bytes: Uint8Array, want: (name: string) => boolean): Promise<Map<string, Uint8Array>> {
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new SheetError("The file is not a readable .xlsx (no zip directory). Save it again as .xlsx or CSV.");
  const count = u16(bytes, eocd + 10);
  let p = u32(bytes, eocd + 16);
  const out = new Map<string, Uint8Array>();
  const dec = new TextDecoder();
  for (let n = 0; n < count && p + 46 <= bytes.length; n++) {
    if (u32(bytes, p) !== 0x02014b50) break;
    const method = u16(bytes, p + 10);
    const size = u32(bytes, p + 20);
    const nameLen = u16(bytes, p + 28), extraLen = u16(bytes, p + 30), commentLen = u16(bytes, p + 32);
    const local = u32(bytes, p + 42);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name) || u32(bytes, local) !== 0x04034b50) continue;
    const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
    const raw = bytes.subarray(start, start + size);
    if (method === 0) out.set(name, raw);
    else if (method === 8) out.set(name, await inflateRaw(raw));
  }
  return out;
}

export const unescapeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") { const c = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(c) ? String.fromCodePoint(c) : m; }
    return ENT[e.toLowerCase()] ?? m;
  });
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? "";
const texts = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unescapeXml(m[1])).join("");

export function sharedStrings(xml: string): string[] {
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
}

/** For each cell style index: does it show a date? */
export function dateStyles(xml: string): boolean[] {
  const custom = new Map<number, string>();
  for (const m of xml.matchAll(/<numFmt\b[^>]*>/g)) custom.set(Number(attr(m[0], "numFmtId")), unescapeXml(attr(m[0], "formatCode")));
  const xfs = xml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? "";
  return [...xfs.matchAll(/<xf\b[^>]*>/g)].map((m) => {
    const id = Number(attr(m[0], "numFmtId"));
    if (BUILTIN_DATE.has(id)) return true;
    const code = custom.get(id);
    if (!code) return false;
    return isDateCode(code);
  });
}

/** An Excel serial day to YYYY-MM-DD (1900 system unless date1904). */
export function serialToIso(serial: number, date1904 = false): string {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2_958_465) return "";
  const ms = Math.round((Math.floor(serial) + (date1904 ? 1462 : 0) - 25569) * 86_400_000);
  return new Date(ms).toISOString().slice(0, 10);
}

const colIndex = (ref: string) => {
  const letters = ref.match(/^[A-Z]+/i)?.[0].toUpperCase() ?? "";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

/** Does this number-format code show a date? */
export function isDateCode(code: string): boolean {
  const bare = code.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").replace(/\\./g, "");
  return /[dy]/i.test(bare) || /m{3,}/i.test(bare) || /(^|[^h:])m+[/\-. ]/i.test(bare);
}

/** One worksheet's XML to rows of text. Empty rows are dropped, unless `keepBlank` (then row i is Excel row i + 1). */
export function sheetRows(xml: string, strings: string[], isDate: boolean[], date1904 = false, keepBlank = false): string[][] {
  const rows: string[][] = [];
  for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const body = rm[2] ?? "";
    const row: string[] = [];
    let next = 0;
    for (const cm of body.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = cm[1];
      const inner = cm[2] ?? "";
      const r = attr(a, "r");
      const at = r ? colIndex(r) : next;
      next = at + 1;
      const t = attr(a, "t");
      const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let out = "";
      if (t === "s") out = strings[Number(v)] ?? "";
      else if (t === "inlineStr") out = texts(inner);
      else if (t === "str" || t === "e") out = v == null ? "" : unescapeXml(v);
      else if (t === "b") out = v === "1" ? "TRUE" : v === "0" ? "FALSE" : "";
      else if (t === "d") out = (v ?? "").slice(0, 10);
      else if (v != null) {
        const num = Number(v);
        const s = attr(a, "s");
        out = s && isDate[Number(s)] && Number.isFinite(num) ? serialToIso(num, date1904) || v : v;
      }
      while (row.length < at) row.push("");
      row[at] = out;
    }
    if (keepBlank) {
      const at = Number(attr(rm[1], "r")) - 1;
      // a row number far past the data would only pad memory: ignore it
      while (at >= 0 && at < 20_000 && rows.length < at) rows.push([]);
      rows.push(row);
    } else if (row.some((x) => x.trim() !== "")) rows.push(row);
  }
  return rows;
}

/** The first worksheet of an .xlsx as rows of text. */
export async function readXlsx(bytes: Uint8Array, keepBlank = false): Promise<string[][]> {
  const files = await unzip(bytes, (n) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/i.test(n));
  const dec = new TextDecoder();
  const text = (n: string) => { const f = files.get(n); return f ? dec.decode(f) : ""; };
  const wb = text("xl/workbook.xml");
  if (!wb) throw new SheetError("The file is not an Excel workbook. Save it as .xlsx or CSV.");
  const first = wb.match(/<sheet\b[^>]*>/)?.[0] ?? "";
  const rid = attr(first, "r:id");
  const rel = [...text("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => attr(r, "Id") === rid);
  let target = rel ? attr(rel, "Target").replace(/^\/?xl\//, "").replace(/^\//, "") : "";
  if (target && !files.has("xl/" + target)) target = "";
  const sheetName = target ? "xl/" + target : [...files.keys()].filter((n) => /^xl\/worksheets\//i.test(n)).sort()[0];
  if (!sheetName) throw new SheetError("The workbook has no worksheet.");
  const date1904 = /date1904="(1|true)"/.test(wb);
  return sheetRows(text(sheetName), sharedStrings(text("xl/sharedStrings.xml")), dateStyles(text("xl/styles.xml")), date1904, keepBlank);
}

/** An HTML table (the ".xls" many portals export) to rows of text. */
export function htmlTableRows(html: string): string[][] {
  const rows: string[][] = [];
  for (const tr of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...tr[1].matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)<\/t[dh]>/gi)].flatMap((m) => {
      const span = Math.min(50, Math.max(1, Number(attr(m[1], "colspan")) || 1));
      const v = unescapeXml(m[2].replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
      return [v, ...Array(span - 1).fill("")];
    });
    if (cells.some((x) => x !== "")) rows.push(cells);
  }
  return rows;
}

/** Any supported file to rows of text. */
export async function readSheet(bytes: Uint8Array, name: string): Promise<string[][]> {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readXlsx(bytes);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new SheetError(`${name} is an old Excel 97-2003 file (.xls). Open it in Excel, save it as .xlsx (or CSV), and upload that.`);
  }
  let text = new TextDecoder("utf-8").decode(bytes);
  if (text.includes("�")) text = new TextDecoder("windows-1252").decode(bytes);
  text = text.replace(/^﻿/, "");
  if (/<table\b/i.test(text.slice(0, 200_000))) return htmlTableRows(text);
  return parseDelimited(text);
}

/** Rows back to CSV text (every cell quoted), for a form field the server parses again. */
export const toCsv = (rows: (string | number | null | undefined)[][]) =>
  rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
