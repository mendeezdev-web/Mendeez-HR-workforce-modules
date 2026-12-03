import { getStockPicture } from "@/lib/live/stock-picture-feed";

const FRESH_MS = 60_000;
const GROUPS = ["all", "apparel", "accessories"] as const;

export const STOCK_GROUPS = GROUPS;
export const STOCK_GROUP_LABEL: Record<(typeof GROUPS)[number], string> = {
  all: "All",
  apparel: "Apparel",
  accessories: "Accessories",
};

type Raw = Record<string, unknown>;
type Row = {
  category: string;
  group: "apparel" | "accessories" | "perfume";
  designs: number;
  pieces: number;
  central: number;
  shops: number;
  ecom: number;
  onOrder: number;
  making: number;
  fresh: number;
  unsold: number;
};

type Pack = { at: number; generated: string; rows: Row[] };
let cache: Pack | null = null;

function text(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.includes("@") ? "" : raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function groupOf(value: string): Row["group"] {
  if (value === "perfume") return "perfume";
  if (value === "accessories") return "accessories";
  return "apparel";
}

async function load(): Promise<Pack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  try {
    const data = (await getStockPicture()) as unknown as Raw;
    const rows = (Array.isArray(data.categories) ? data.categories as Raw[] : []).map((row) => ({
      category: text(row.cat, 80) || "—",
      group: groupOf(text(row.cls, 20)),
      designs: num(row.designs),
      pieces: num(row.units),
      central: num(row.central),
      shops: num(row.shops),
      ecom: num(row.ecom),
      onOrder: num(row.on_order),
      making: num(row.in_production),
      fresh: num(row.new45),
      unsold: num(row.dead_units),
    })).sort((a, b) => b.pieces - a.pieces || a.category.localeCompare(b.category));
    cache = { at: Date.now(), generated: text(data.generated, 16), rows };
    return cache;
  } catch {
    return null;
  }
}

function sum(rows: Row[], key: keyof Row) {
  return rows.reduce((total, row) => total + (typeof row[key] === "number" ? row[key] : 0), 0);
}

export function stockHref(next: { group?: string; q?: string }) {
  const params = new URLSearchParams();
  params.set("view", "stock");
  if (next.group && next.group !== "all") params.set("group", next.group);
  if (next.q) params.set("q", next.q);
  return `/production?${params.toString()}`;
}

export async function getProductionStock(raw: { group?: string; q?: string }) {
  const group = (GROUPS as readonly string[]).includes(raw.group || "") ? raw.group as (typeof GROUPS)[number] : "all";
  const q = text(raw.q, 80).toLowerCase();
  const empty = { group, q, generated: "", error: "", apparel: 0, apparelCats: 0, accessories: 0, accessoryCats: 0, central: 0, shops: 0, coming: 0, rows: [] as Row[] };
  const pack = await load();
  if (!pack) return { ...empty, error: "The stock picture is not on this server." };
  const accessory = (row: Row) => row.group === "accessories" || row.group === "perfume";
  const apparel = pack.rows.filter((row) => !accessory(row));
  const accessories = pack.rows.filter(accessory);
  const rows = pack.rows.filter((row) => {
    if (group === "apparel" && accessory(row)) return false;
    if (group === "accessories" && !accessory(row)) return false;
    if (!q) return true;
    return row.category.toLowerCase().includes(q);
  });
  return {
    ...empty,
    generated: pack.generated,
    apparel: sum(apparel, "pieces"),
    apparelCats: apparel.length,
    accessories: sum(accessories, "pieces"),
    accessoryCats: accessories.length,
    central: sum(pack.rows, "central"),
    shops: sum(pack.rows, "shops"),
    coming: sum(pack.rows, "onOrder") + sum(pack.rows, "making"),
    rows,
  };
}
