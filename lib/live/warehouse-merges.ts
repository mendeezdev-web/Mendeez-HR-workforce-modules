import { cached, SERVE_STALE, TTL } from "@/lib/services/cache";
import { getMoveFeed } from "@/lib/live/planning-move-feed";

const KINDS = ["all", "replenish", "destock"] as const;

export const MERGE_KINDS = KINDS;
export const MERGE_KIND_LABEL: Record<(typeof KINDS)[number], string> = {
  all: "All moves",
  replenish: "Fill a short shop",
  destock: "Clear stuck stock",
};

type Raw = Record<string, unknown>;
export type MergeRow = {
  design: string;
  name: string;
  barcode: string;
  category: string;
  fromCode: string;
  from: string;
  fromStock: number;
  fromSold: number;
  warehouse: boolean;
  toCode: string;
  to: string;
  toStock: number;
  toSold: number;
  units: number;
  kind: string;
};

type Pack = { rows: MergeRow[]; refreshed: string };

function text(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.includes("@") ? "" : raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function load(): Promise<Pack | null> {
  try {
    const data = await getMoveFeed();
    const nameOf = (code: string) => text(data.locations[code]?.name, 60) || code;
    const rows = data.transfer_recs.map((row) => {
      const kind = text(row.move_type, 20);
      return {
        design: text(row.design_no, 40),
        name: text(row.design_desc, 80),
        barcode: text(row.barcode, 40),
        category: text(row.category, 40),
        fromCode: text(row.from_loc, 20),
        from: nameOf(text(row.from_loc, 20)),
        fromStock: num(row.from_stock),
        fromSold: num(row.from_units_30d),
        warehouse: row.donor_type === "warehouse",
        toCode: text(row.to_loc, 20),
        to: nameOf(text(row.to_loc, 20)),
        toStock: num(row.to_stock),
        toSold: num(row.to_units_30d),
        units: num(row.transfer_units),
        kind: kind === "replenish" || kind === "destock" ? kind : "",
      };
    });
    return { rows, refreshed: text(data.refreshed_at, 16) };
  } catch {
    return null;
  }
}

function options(rows: MergeRow[], key: "fromCode" | "toCode", label: "from" | "to") {
  const seen = new Map<string, string>();
  for (const row of rows) seen.set(row[key], row[label]);
  return [...seen.entries()].map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export function mergeHref(next: { kind?: string; from?: string; to?: string; q?: string }) {
  const params = new URLSearchParams();
  if (next.kind && next.kind !== "all") params.set("kind", next.kind);
  if (next.from) params.set("from", next.from);
  if (next.to) params.set("to", next.to);
  if (next.q) params.set("q", next.q);
  const text = params.toString();
  return text ? `/warehouse/merges?${text}` : "/warehouse/merges";
}

export async function getWarehouseMerges(raw: { kind?: string; from?: string; to?: string; q?: string }) {
  const kind = (KINDS as readonly string[]).includes(raw.kind || "") ? raw.kind as (typeof KINDS)[number] : "all";
  const q = text(raw.q, 80).toLowerCase();
  const empty = { kind, from: "", to: "", q, refreshed: "", error: "", moves: 0, pieces: 0, fill: 0, clear: 0, froms: [] as { code: string; name: string }[], tos: [] as { code: string; name: string }[], rows: [] as MergeRow[] };
  // load() takes no arguments, so one key covers every filter; a failed read throws inside
  // cached() so the null is never stored and the next request tries again
  const pack = await cached("outlet:warehouse-merges", TTL.stock, async () => {
    const fresh = await load();
    if (!fresh) throw new Error("merge-feed-unavailable");
    return fresh;
  }, SERVE_STALE).catch(() => null);
  if (!pack) return { ...empty, error: "The recommended moves are not on this server." };
  const from = pack.rows.some((row) => row.fromCode === raw.from) ? String(raw.from) : "";
  const to = pack.rows.some((row) => row.toCode === raw.to) ? String(raw.to) : "";
  const rows = pack.rows.filter((row) => {
    if (from && row.fromCode !== from) return false;
    if (to && row.toCode !== to) return false;
    if (kind !== "all" && row.kind !== kind) return false;
    if (!q) return true;
    return `${row.design} ${row.name} ${row.barcode} ${row.category} ${row.from} ${row.to}`.toLowerCase().includes(q);
  }).sort((a, b) => Number(b.kind === "replenish") - Number(a.kind === "replenish") || b.units - a.units || a.design.localeCompare(b.design));
  return {
    ...empty,
    kind,
    from,
    to,
    refreshed: pack.refreshed,
    moves: pack.rows.length,
    pieces: pack.rows.reduce((sum, row) => sum + row.units, 0),
    fill: pack.rows.filter((row) => row.kind === "replenish").length,
    clear: pack.rows.filter((row) => row.kind === "destock").length,
    froms: options(pack.rows, "fromCode", "from"),
    tos: options(pack.rows, "toCode", "to"),
    rows,
  };
}
