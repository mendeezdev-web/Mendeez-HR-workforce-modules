import { BILL_SALES_PART_DAYS, BILL_SALES_PART_KEEP_MS, FRESH_MS_1_MIN, SERVE_STALE } from "@/lib/constants";
import type { BillPart, BillSales, SalesSlice } from "@/lib/types";
import { glSerial } from "@/lib/api/gl-queue";
import { cached } from "@/lib/services/cache";
import { loadSaved, saveFeed } from "@/lib/services/feed-store";
import { timed } from "@/lib/services/timing";

function pkt() {
  const d = new Date(Date.now() + 5 * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return { from: `${m}/01/${y}`, to: `${m}/${day}/${y}`, stamp: d.toISOString().slice(0, 16).replace("T", " "), y, m, today: d.getUTCDate() };
}

function pick(row: Record<string, unknown>, names: string[]) {
  const keys = Object.keys(row);
  for (const name of names) {
    const hit = keys.find((k) => k.toLowerCase() === name.toLowerCase());
    if (hit && row[hit] != null && row[hit] !== "") return row[hit];
  }
  return undefined;
}

function rowsOf(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) return data.filter((x) => x && typeof x === "object") as Record<string, unknown>[];
  if (data && typeof data === "object") {
    for (const value of Object.values(data)) {
      if (Array.isArray(value)) return value.filter((x) => x && typeof x === "object") as Record<string, unknown>[];
    }
  }
  return [];
}

/** The month up to `today` cut into ranges of `size` days: [1,4], [5,8] ... the last one ends on `today`. */
export function monthParts(today: number, size = BILL_SALES_PART_DAYS): { first: number; last: number; closed: boolean }[] {
  const out: { first: number; last: number; closed: boolean }[] = [];
  for (let first = 1; first <= today; first += size) {
    const last = Math.min(first + size - 1, today);
    out.push({ first, last, closed: last < today });
  }
  return out;
}

/** The API's rows for one range, summed by shop (GiftKarte kept apart). */
export function sumBillRows(rows: Record<string, unknown>[]): BillPart {
  if (!rows.length) return { rows: 0, slices: [] };
  const sample = rows[0];
  const amountName = ["NetSale", "NetAmount", "Amount", "BillAmount", "SalesAmount", "Total"].find((n) => pick(sample, [n]) != null);
  if (!amountName) throw new Error("BillWiseSales did not include a sales amount");
  const by = new Map<string, { amount: number; gift: boolean }>();
  for (const row of rows) {
    const text = String(pick(row, ["Description", "Narration", "Remarks", "BillType"]) || "");
    const gift = /giftkarte/i.test(text);
    const name = String(pick(row, ["LocationName", "BranchName", "Location", "ShopName", "SectorName"]) || (gift ? "GiftKarte" : "Other"));
    const amount = Number(pick(row, [amountName])) || 0;
    const keyName = gift ? "GiftKarte" : name.trim() || "Other";
    const cur = by.get(keyName) || { amount: 0, gift };
    cur.amount += amount;
    by.set(keyName, cur);
  }
  return { rows: rows.length, slices: [...by.entries()].map(([name, v]) => ({ name, amount: v.amount, gift: v.gift })) };
}

/** Several ranges added into one list, biggest shop first. */
export function mergeBillParts(parts: BillPart[]): SalesSlice[] {
  const by = new Map<string, SalesSlice>();
  for (const part of parts) {
    for (const s of part.slices) {
      const cur = by.get(s.name);
      if (cur) cur.amount += s.amount;
      else by.set(s.name, { ...s });
    }
  }
  return [...by.values()].sort((a, b) => b.amount - a.amount);
}

/** This month's bill-wise sales from the GTech API, on the shared feed cache with a saved copy (keyed by month). */
export function getBillSales(): Promise<BillSales> {
  const { from } = pkt();
  return cached(`gl:bill-sales:${from.slice(6)}-${from.slice(0, 2)}`, FRESH_MS_1_MIN / 1000, buildBillSales, SERVE_STALE);
}

// ranges whose days are all over, as last read: this server's copy, backed by the saved one every server shares
const held = new Map<string, { at: number; part: BillPart }>();

// The open range (today's) is asked again every few minutes, so it gives up sooner (it still ran 32-41 s on busy afternoons and hit 45 s once on 19 Dec). A closed range is read rarely and
// in the background, and the early-month ranges are the biggest (median 36 s on 1-4 Dec 2026, a third of the calls past
// 45 s), so they are allowed longer rather than failing the whole month's figure.
const OPEN_PART_TIMEOUT_MS = 75_000;
const CLOSED_PART_TIMEOUT_MS = 90_000;

async function readPart(from: string, to: string, timeoutMs = OPEN_PART_TIMEOUT_MS): Promise<BillPart> {
  const key = process.env.GTECH_API_KEY?.trim();
  const base = (process.env.GTECH_API_BASE || "https://mandeez.gtech-api.com/api/post").replace(/\/$/, "");
  if (!key) throw new Error("missing-gl-key");
  const url = new URL(`${base}/BillWiseSales`);
  url.searchParams.set("api", key);
  url.searchParams.set("DateFrom", from);
  url.searchParams.set("DateTo", to);
  // the label names the date range only: the URL carries the API key and must not reach the log
  return glSerial(() =>
    timed("gl", `BillWiseSales ${from}..${to}`, async () => {
      const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = (await res.text()).trim();
      // a range with no bills yet (early on the 1st, or today before the first sale) comes back as an empty body
      return sumBillRows(text ? rowsOf(JSON.parse(text)) : []);
    }),
  );
}

async function closedPart(saveKey: string, from: string, to: string): Promise<BillPart> {
  const mine = held.get(saveKey);
  if (mine && Date.now() - mine.at < BILL_SALES_PART_KEEP_MS) return mine.part;
  // shared: a closed range is plain history of the past days, so a deploy does not throw it away (the key carries the shape version)
  const saved = await loadSaved(saveKey, { shared: true });
  const part = saved?.value as BillPart | undefined;
  if (saved && part && Array.isArray(part.slices) && Date.now() - saved.at < BILL_SALES_PART_KEEP_MS) {
    held.set(saveKey, { at: saved.at, part });
    return part;
  }
  const fresh = await readPart(from, to, CLOSED_PART_TIMEOUT_MS);
  const at = Date.now();
  held.set(saveKey, { at, part: fresh });
  await saveFeed(saveKey, fresh, at, { shared: true });
  return fresh;
}

async function buildBillSales(): Promise<BillSales> {
  const { from, to, stamp, y, m, today } = pkt();
  const day = (n: number) => `${m}/${String(n).padStart(2, "0")}/${y}`;
  const parts: BillPart[] = [];
  // one range after another: the API cannot take two at once, and each stays well inside its time limit
  for (const p of monthParts(today)) {
    const a = day(p.first);
    const b = day(p.last);
    parts.push(p.closed ? await closedPart(`gl:bill-sales:part:v1:${y}-${m}-${p.first}-${p.last}`, a, b) : await readPart(a, b));
  }
  if (!parts.some((p) => p.rows)) throw new Error("BillWiseSales returned no rows");
  const slices = mergeBillParts(parts);
  return {
    from,
    to,
    generated: stamp,
    total: slices.reduce((s, r) => s + r.amount, 0),
    gift: slices.filter((r) => r.gift).reduce((s, r) => s + r.amount, 0),
    slices: slices.slice(0, 20),
  };
}
