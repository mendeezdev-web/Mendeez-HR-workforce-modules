import { getRecentTransfers as getTransferFeed } from "@/lib/live/planning-lists-feed";

const FRESH_MS = 60_000;

type Row = { date: string; issue: string; from: string; to: string; category: string; design: string; barcode: string; pieces: number };
type Pack = { at: number; refreshed: string; rows: Row[] };
export type TransfersPack = {
  error: "";
  refreshed: string;
  q: string;
  rows: Row[];
  pieces: number;
  from: string;
  to: string;
};
export type TransfersFail = { error: string };
let cache: Pack | null = null;

function text(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!raw || raw.includes("@")) return "";
  return raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

async function load(): Promise<Pack> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  const feed = await getTransferFeed();
  const rows = feed.rows.map((row) => ({
    date: text(row.issue_date, 10),
    issue: text(row.issue_no, 20),
    from: text(row.from_name, 40),
    to: text(row.to_name, 40),
    category: text(row.category, 40),
    design: text(row.design_no, 40),
    barcode: text(row.barcode, 20),
    pieces: num(row.qty),
  }));
  cache = { at: Date.now(), refreshed: text(feed.generated, 20), rows };
  return cache;
}

export function transferHref(next: { q?: string }) {
  const params = new URLSearchParams();
  params.set("view", "transfers");
  if (next.q) params.set("q", next.q);
  return `/planning?${params.toString()}`;
}

export async function getRecentTransfers(raw: { q?: string }): Promise<TransfersPack | TransfersFail> {
  let pack: Pack;
  try {
    pack = await load();
  } catch {
    return { error: "The transfer list could not be read." };
  }
  const q = text(raw.q, 40).toLowerCase();
  const rows = q ? pack.rows.filter((row) => `${row.design} ${row.category} ${row.from} ${row.to} ${row.issue} ${row.barcode}`.toLowerCase().includes(q)) : pack.rows;
  const pieces = rows.reduce((sum, row) => sum + row.pieces, 0);
  const dates = rows.map((row) => row.date).filter(Boolean).sort();
  return { error: "", refreshed: pack.refreshed, q, rows, pieces, from: dates[0] || "", to: dates[dates.length - 1] || "" };
}
