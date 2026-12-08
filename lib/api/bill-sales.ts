import { SERVE_STALE, cached } from "@/lib/services/cache";

const FRESH_MS = 60_000;

export type SalesSlice = { name: string; amount: number; gift: boolean };

export type BillSales = {
  from: string;
  to: string;
  generated: string;
  total: number;
  gift: number;
  slices: SalesSlice[];
};


function pkt() {
  const d = new Date(Date.now() + 5 * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return { from: `${m}/01/${y}`, to: `${m}/${day}/${y}`, stamp: d.toISOString().slice(0, 16).replace("T", " ") };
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

/** This month's bill-wise sales from the GTech API, on the shared feed cache with a saved copy (keyed by month). */
export function getBillSales(): Promise<BillSales> {
  const { from } = pkt();
  return cached(`gl:bill-sales:${from.slice(6)}-${from.slice(0, 2)}`, FRESH_MS / 1000, buildBillSales, SERVE_STALE);
}

async function buildBillSales(): Promise<BillSales> {
  const key = process.env.GTECH_API_KEY?.trim();
  const base = (process.env.GTECH_API_BASE || "https://mandeez.gtech-api.com/api/post").replace(/\/$/, "");
  if (!key) throw new Error("missing-gl-key");
  const { from, to, stamp } = pkt();
  const url = new URL(`${base}/BillWiseSales`);
  url.searchParams.set("api", key);
  url.searchParams.set("DateFrom", from);
  url.searchParams.set("DateTo", to);
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(45000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const rows = rowsOf(JSON.parse(await res.text()));
  if (!rows.length) throw new Error("BillWiseSales returned no rows");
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
  const slices = [...by.entries()]
    .map(([name, v]) => ({ name, amount: v.amount, gift: v.gift }))
    .sort((a, b) => b.amount - a.amount);
  const data: BillSales = {
    from,
    to,
    generated: stamp,
    total: slices.reduce((s, r) => s + r.amount, 0),
    gift: slices.filter((r) => r.gift).reduce((s, r) => s + r.amount, 0),
    slices: slices.slice(0, 20),
  };
  return data;
}
