// Reads the first worksheet of an old binary Excel file (.xls, Excel 97-2003, "BIFF8"), with no library: the file is a
// small file system (OLE2) holding a "Workbook" stream of records. Only cell values are read. Date-formatted numbers
// come out as YYYY-MM-DD, like the .xlsx reader. Row i of the result is Excel row i + 1 (blank rows are kept).
import { BUILTIN_DATE } from "@/lib/constants";
import { isDateCode, serialToIso, SheetError } from "./sheet-file";

const END = 0xfffffffe;
const bad = () => new SheetError("This .xls file could not be read. Open it in Excel, save it as Excel Workbook (.xlsx), and upload that.");

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The "Workbook" stream out of the OLE2 container. */
function workbookStream(file: Uint8Array): Uint8Array {
  const v = view(file);
  const size = 1 << v.getUint16(0x1e, true);
  const miniSize = 1 << v.getUint16(0x20, true);
  if (size !== 512 && size !== 4096) throw bad();
  const sector = (n: number) => file.subarray((n + 1) * size, (n + 2) * size);
  const limit = Math.ceil(file.length / size);

  // the sectors that hold the allocation table: 109 listed in the header, the rest in a chain
  const fatAt: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = v.getUint32(0x4c + i * 4, true);
    if (s < limit) fatAt.push(s);
  }
  for (let next = v.getUint32(0x44, true), n = 0; next < limit && n < limit; n++) {
    const d = view(sector(next));
    for (let i = 0; i < size / 4 - 1; i++) {
      const s = d.getUint32(i * 4, true);
      if (s < limit) fatAt.push(s);
    }
    next = d.getUint32(size - 4, true);
  }
  const table = (bytes: Uint8Array) => {
    const d = view(bytes);
    return Array.from({ length: bytes.length >>> 2 }, (_, i) => d.getUint32(i * 4, true));
  };
  const fat = table(join(fatAt.map(sector)));

  const chain = (start: number, links: number[], read: (n: number) => Uint8Array) => {
    const parts: Uint8Array[] = [];
    for (let s = start; s < END; s = links[s]) {
      if (parts.length > links.length) throw bad(); // a loop
      parts.push(read(s));
    }
    return join(parts);
  };

  const dir = chain(v.getUint32(0x30, true), fat, sector);
  let root: { start: number; size: number } | null = null;
  let book: { start: number; size: number } | null = null;
  for (let at = 0; at + 128 <= dir.length; at += 128) {
    const d = view(dir.subarray(at, at + 128));
    const nameLen = Math.max(0, d.getUint16(64, true) - 2);
    const name = new TextDecoder("utf-16le").decode(dir.subarray(at, at + Math.min(nameLen, 62)));
    const entry = { start: d.getUint32(116, true), size: d.getUint32(120, true) };
    if (d.getUint8(66) === 5) root = entry;
    else if (name === "Workbook") book = entry;
  }
  if (!root || !book) throw bad();

  if (book.size >= v.getUint32(0x38, true)) return chain(book.start, fat, sector).subarray(0, book.size);
  const mini = chain(root.start, fat, sector);
  const miniFat = table(chain(v.getUint32(0x3c, true), fat, sector));
  return chain(book.start, miniFat, (n) => mini.subarray(n * miniSize, (n + 1) * miniSize)).subarray(0, book.size);
}

type Rec = { id: number; at: number; data: Uint8Array };

function record(stream: Uint8Array, at: number): Rec | null {
  if (at + 4 > stream.length) return null;
  const v = view(stream);
  const len = v.getUint16(at + 2, true);
  return { id: v.getUint16(at, true), at, data: stream.subarray(at + 4, at + 4 + len) };
}

const after = (r: Rec) => r.at + 4 + r.data.length;

const chars = (b: Uint8Array, wide: boolean) => (wide ? new TextDecoder("utf-16le").decode(b) : String.fromCharCode(...b));

/** A string with its 2-byte length and flags byte (LABEL, STRING, FORMAT records). */
function shortString(d: Uint8Array, at: number): string {
  const n = view(d).getUint16(at, true);
  const wide = !!(d[at + 2] & 1);
  return chars(d.subarray(at + 3, at + 3 + n * (wide ? 2 : 1)), wide);
}

/** The shared strings: one table that runs on into CONTINUE records, where a cut string restates its width. */
function sharedStrings(parts: Uint8Array[]): string[] {
  let part = 0;
  let at = 8;
  const left = () => parts[part].length - at;
  const step = () => {
    while (part < parts.length && left() <= 0) {
      at -= parts[part].length;
      part++;
    }
    if (part >= parts.length) throw bad();
  };
  const byte = () => {
    step();
    return parts[part][at++];
  };
  const word = () => byte() | (byte() << 8);
  const dword = () => (word() | (word() << 16)) >>> 0;
  const skip = (n: number) => {
    for (let k = 0; k < n; k++) byte();
  };

  const count = view(parts[0]).getUint32(4, true);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    let n = word();
    const flags = byte();
    let wide = !!(flags & 1);
    const runs = flags & 8 ? word() : 0;
    const extra = flags & 4 ? dword() : 0;
    let text = "";
    while (n > 0) {
      if (left() <= 0) {
        step();
        wide = !!(byte() & 1);
      }
      const take = Math.min(n, Math.floor(left() / (wide ? 2 : 1)));
      if (take <= 0) throw bad();
      const bytes = take * (wide ? 2 : 1);
      text += chars(parts[part].subarray(at, at + bytes), wide);
      at += bytes;
      n -= take;
    }
    skip(runs * 4 + extra);
    out.push(text);
  }
  return out;
}

/** An "RK" number: 30 bits, either an integer or the top of a double, optionally divided by 100. */
function rk(value: number): number {
  let n: number;
  if (value & 2) n = value >> 2;
  else {
    const d = new DataView(new ArrayBuffer(8));
    d.setUint32(4, (value & 0xfffffffc) >>> 0, true);
    n = d.getFloat64(0, true);
  }
  return value & 1 ? n / 100 : n;
}

export function readXls(file: Uint8Array): string[][] {
  try {
    return read(file);
  } catch (e) {
    throw e instanceof SheetError ? e : bad();
  }
}

function read(file: Uint8Array): string[][] {
  const stream = workbookStream(file);
  const formats = new Map<number, string>();
  const xfFormat: number[] = [];
  let strings: string[] = [];
  let date1904 = false;
  let sheetAt = -1;

  // the workbook's own records, up to its end
  for (let r = record(stream, 0); r && r.id !== 0x0a; r = record(stream, after(r))) {
    const v = view(r.data);
    if (r.id === 0x2f) throw new SheetError("This .xls file is protected with a password. Remove the password and upload it again.");
    if (r.id === 0x85 && sheetAt < 0 && r.data[5] === 0) sheetAt = v.getUint32(0, true);
    else if (r.id === 0x22) date1904 = v.getUint16(0, true) === 1;
    else if (r.id === 0x41e) formats.set(v.getUint16(0, true), shortString(r.data, 2));
    else if (r.id === 0xe0) xfFormat.push(v.getUint16(2, true));
    else if (r.id === 0xfc) {
      const parts = [r.data];
      for (let c = record(stream, after(r)); c && c.id === 0x3c; c = record(stream, after(c))) parts.push(c.data);
      strings = sharedStrings(parts);
    }
  }
  if (sheetAt < 0) throw bad();

  const rows: string[][] = [];
  const put = (row: number, col: number, text: string) => {
    if (row >= 20_000 || col >= 100) return;
    while (rows.length <= row) rows.push([]);
    const cells = rows[row];
    while (cells.length < col) cells.push("");
    cells[col] = text;
  };
  const number = (row: number, col: number, xf: number, n: number) => {
    const id = xfFormat[xf] ?? 0;
    const date = BUILTIN_DATE.has(id) || isDateCode(formats.get(id) || "");
    put(row, col, (date && serialToIso(n, date1904)) || String(Math.round(n * 1e6) / 1e6));
  };

  let depth = 0;
  let pending: [number, number] | null = null; // a formula whose text result is in the next STRING record
  for (let r = record(stream, sheetAt); r; r = record(stream, after(r))) {
    if (r.id === 0x809) depth++;
    else if (r.id === 0x0a) {
      if (--depth <= 0) break;
      continue;
    }
    if (depth !== 1) continue; // a chart inside the sheet
    const v = view(r.data);
    const cell = () => [v.getUint16(0, true), v.getUint16(2, true), v.getUint16(4, true)] as const;
    if (r.id === 0xfd) {
      const [row, col] = cell();
      put(row, col, strings[v.getUint32(6, true)] ?? "");
    } else if (r.id === 0x203) {
      number(...cell(), v.getFloat64(6, true));
    } else if (r.id === 0x27e) {
      number(...cell(), rk(v.getInt32(6, true)));
    } else if (r.id === 0xbd) {
      const row = v.getUint16(0, true);
      const first = v.getUint16(2, true);
      for (let i = 0; 4 + i * 6 + 6 <= r.data.length - 2; i++) number(row, first + i, v.getUint16(4 + i * 6, true), rk(v.getInt32(6 + i * 6, true)));
    } else if (r.id === 0x204) {
      const [row, col] = cell();
      put(row, col, shortString(r.data, 6));
    } else if (r.id === 0x6) {
      const [row, col, xf] = cell();
      if (v.getUint16(12, true) !== 0xffff) number(row, col, xf, v.getFloat64(6, true));
      else if (r.data[6] === 0) pending = [row, col];
    } else if (r.id === 0x207 && pending) {
      put(...pending, shortString(r.data, 0));
      pending = null;
    }
  }
  return rows;
}
