// Reads an upload for the HR files in the browser: a .csv as it is, or an Excel .xlsx (bug doc tab 86: people choose the
// Excel file itself). An .xlsx is a zip of XML parts; its FIRST sheet is turned into CSV text, so the same CSV readers
// (readEntryCsv, readPayrollCsv) check it with the same rules. Date cells become 2025-01-07. No library: the zip is
// opened with the browser's own DecompressionStream, the XML with DOMParser. Browser-only.

export type SheetText = { ok: true; text: string; sheet?: string } | { ok: false; problem: string };

export const SHEET_ACCEPT = ".csv,.xlsx,.xlsm,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const u16 = (b: DataView, at: number) => b.getUint16(at, true);
const u32 = (b: DataView, at: number) => b.getUint32(at, true);

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The named parts of a zip, as text. Parts not asked for are not unpacked. */
async function unzip(buf: ArrayBuffer, wanted: (name: string) => boolean): Promise<Map<string, string>> {
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  let end = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66_000); i--) {
    if (u32(view, i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error("not-zip");
  const count = u16(view, end + 10);
  let at = u32(view, end + 16);
  const names = new TextDecoder();
  const out = new Map<string, string>();
  for (let n = 0; n < count; n++) {
    if (u32(view, at) !== 0x02014b50) throw new Error("not-zip");
    const method = u16(view, at + 10);
    const size = u32(view, at + 20);
    const nameLen = u16(view, at + 28);
    const skip = nameLen + u16(view, at + 30) + u16(view, at + 32);
    const local = u32(view, at + 42);
    const name = names.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    at += 46 + skip;
    if (!wanted(name)) continue;
    const start = local + 30 + u16(view, local + 26) + u16(view, local + 28);
    const raw = bytes.subarray(start, start + size);
    const data = method === 0 ? raw : method === 8 ? await inflate(raw) : null;
    if (!data) throw new Error("zip-method");
    out.set(name, new TextDecoder().decode(data));
  }
  return out;
}

const xml = (text: string) => new DOMParser().parseFromString(text, "application/xml");
const all = (node: Document | Element, tag: string) => [...node.getElementsByTagNameNS("*", tag)];

/** Built-in Excel date formats, and a custom one whose code has d, m or y outside quotes and brackets. */
function dateStyles(styles: string | undefined): Set<number> {
  const dates = new Set<number>();
  if (!styles) return dates;
  const doc = xml(styles);
  const custom = new Map<number, string>();
  for (const f of all(doc, "numFmt")) custom.set(Number(f.getAttribute("numFmtId")), f.getAttribute("formatCode") || "");
  const isDate = (id: number) => {
    if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47)) return true;
    const code = (custom.get(id) || "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
    return /[dmy]/i.test(code);
  };
  const xfs = all(doc, "cellXfs")[0];
  if (!xfs) return dates;
  all(xfs, "xf").forEach((xf, i) => {
    if (isDate(Number(xf.getAttribute("numFmtId") || 0))) dates.add(i);
  });
  return dates;
}

/** Column letters of a cell reference: "C12" -> 2. */
function colOf(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, "").toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function serialDate(v: number): string {
  if (!Number.isFinite(v) || v < 1) return String(v);
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v * 86_400_000));
  return d.toISOString().slice(0, 10);
}

const csvCell = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** The first sheet of an .xlsx, as rows of cell text. */
export async function readXlsx(buf: ArrayBuffer): Promise<{ rows: string[][]; sheet: string }> {
  const parts = await unzip(buf, (n) => n === "xl/workbook.xml" || n === "xl/_rels/workbook.xml.rels" || n === "xl/sharedStrings.xml" || n === "xl/styles.xml" || n.startsWith("xl/worksheets/sheet"));
  const book = parts.get("xl/workbook.xml");
  if (!book) throw new Error("not-xlsx");
  const first = all(xml(book), "sheet")[0];
  const sheetName = first?.getAttribute("name") || "Sheet1";
  const rid = first ? first.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || first.getAttribute("r:id") : null;
  let path = "xl/worksheets/sheet1.xml";
  const rels = parts.get("xl/_rels/workbook.xml.rels");
  if (rid && rels) {
    const rel = all(xml(rels), "Relationship").find((r) => r.getAttribute("Id") === rid);
    const target = rel?.getAttribute("Target") || "";
    if (target) path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
  }
  const sheet = parts.get(path) || [...parts.entries()].find(([n]) => n.startsWith("xl/worksheets/sheet"))?.[1];
  if (!sheet) throw new Error("not-xlsx");

  const shared = all(xml(parts.get("xl/sharedStrings.xml") || "<sst/>"), "si").map((si) => all(si, "t").map((t) => t.textContent || "").join(""));
  const dates = dateStyles(parts.get("xl/styles.xml"));
  const rows: string[][] = [];
  for (const row of all(xml(sheet), "row")) {
    const index = Number(row.getAttribute("r") || rows.length + 1) - 1;
    const cells: string[] = [];
    for (const c of all(row, "c")) {
      const ref = c.getAttribute("r");
      const col = ref ? colOf(ref) : cells.length;
      const type = c.getAttribute("t") || "n";
      const v = all(c, "v")[0]?.textContent ?? "";
      let text = "";
      if (type === "s") text = shared[Number(v)] ?? "";
      else if (type === "inlineStr") text = all(c, "t").map((t) => t.textContent || "").join("");
      else if (type === "str") text = v;
      else if (type === "b") text = v === "1" ? "TRUE" : "FALSE";
      else if (type === "e") text = "";
      else text = v !== "" && dates.has(Number(c.getAttribute("s") || 0)) ? serialDate(Number(v)) : v;
      while (cells.length < col) cells.push("");
      cells[col] = text;
    }
    while (rows.length < index) rows.push([]);
    rows[index] = cells;
  }
  return { rows, sheet: sheetName };
}

/** The upload as CSV text: a .csv as it is, an .xlsx's first sheet converted. */
export async function readSheetFile(f: File): Promise<SheetText> {
  if (/\.csv$/i.test(f.name)) return { ok: true, text: await f.text() };
  if (/\.xls$/i.test(f.name)) return { ok: false, problem: "This is an old Excel file (.xls). In Excel use File > Save as and pick Excel Workbook (.xlsx) or CSV (comma delimited)." };
  if (!/\.xls[xm]$/i.test(f.name)) return { ok: false, problem: "Choose a .csv or an Excel .xlsx file." };
  if (typeof DecompressionStream === "undefined") return { ok: false, problem: "This browser cannot open Excel files. Update it, or in Excel use File > Save as > CSV (comma delimited)." };
  try {
    const { rows, sheet } = await readXlsx(await f.arrayBuffer());
    if (!rows.some((r) => r.some((c) => c.trim()))) return { ok: false, problem: `The first sheet ("${sheet}") is empty. Put the list on the first sheet of the file.` };
    return { ok: true, text: rows.map((r) => r.map(csvCell).join(",")).join("\n"), sheet };
  } catch {
    return { ok: false, problem: "This Excel file could not be read. In Excel use File > Save as > CSV (comma delimited) and choose that file." };
  }
}
