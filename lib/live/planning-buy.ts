import { getStockPicture } from "@/lib/live/stock-picture-feed";

const FRESH_MS = 60_000;
const RANKS = ["", "BUY", "HOLD", "OVER"] as const;

export const BUY_RANKS = RANKS;
export const BUY_RANK_LABEL: Record<(typeof RANKS)[number], string> = {
  "": "All",
  BUY: "Buy",
  HOLD: "Hold",
  OVER: "Over policy",
};

type Raw = Record<string, unknown>;
type Size = { size: string; pieces: number };
type Row = {
  category: string;
  cls: string;
  status: string;
  urgency: number;
  cover: number | null;
  season: string;
  lead: number;
  policy: number;
  perMonth: number;
  recent: number;
  year: number;
  seasonSales: number;
  online: number;
  pieces: number;
  central: number;
  shops: number;
  ecom: number;
  onOrder: number;
  orders: number;
  making: number;
  lost: number;
  unsold: number;
  toOrder: number;
  suppliers: string;
  sizes: Size[];
};
type Basket = { name: string; lead: number; received: number; onOrder: number; making: number; unanswered: number; makes: string; lines: string };
type Pack = { at: number; generated: string; buy: number; hold: number; over: number; onOrder: number; onOrderMonths: number | null; making: number; old: number; policy: string; rows: Row[]; baskets: Basket[]; unnamed: number };
let cache: Pack | null = null;

function text(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.includes("@") ? "" : raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function dec(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : 0;
}

function split(curve: { size: string; share: number }[], total: number): Size[] {
  const source = curve.length ? curve : [{ size: "All", share: 100 }];
  const sizes = source.map((item) => ({ size: item.size, pieces: Math.floor(total * item.share / 100) }));
  const sum = sizes.reduce((totalPieces, item) => totalPieces + item.pieces, 0);
  if (sizes.length && total > sum) sizes[0].pieces += total - sum;
  return sizes.filter((item) => item.pieces > 0);
}

async function load(): Promise<Pack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  try {
    const data = (await getStockPicture()) as unknown as Raw;
    const summary = data.summary && typeof data.summary === "object" ? data.summary as Raw : {};
    const policy = data.cover_policy && typeof data.cover_policy === "object" ? data.cover_policy as Raw : {};
    const rows = (Array.isArray(data.categories) ? data.categories as Raw[] : [])
      .filter((row) => num(row.units) >= 50 || num(row.on_order) > 0)
      .map((row) => {
        const curve = (Array.isArray(row.curve) ? row.curve as Raw[] : []).map((item) => ({ size: text(item.size, 16) || "All", share: Number(item.share) || 0 }));
        const toOrder = num(row.to_order);
        const names = (Array.isArray(row.suppliers) ? row.suppliers : []).map((item) => text(item, 40).split(" (")[0]).filter(Boolean);
        const winter = text(row.cls, 20) === "winter";
        return {
          category: text(row.cat, 40),
          cls: text(row.cls, 20),
          status: text(row.status, 12),
          urgency: Number(row.urgency) || 0,
          cover: winter ? null : Number.isFinite(Number(row.cover_now)) ? dec(row.cover_now) : null,
          season: winter ? (num(row.units) + num(row.on_order) < num(row.season_sales) ? "Short of a season" : "A season is covered") : "",
          lead: dec(row.lead_mo),
          policy: dec(row.policy_months),
          perMonth: num(row.per_mo),
          recent: num(row.per_mo_30),
          year: num(row.per_mo_12m),
          seasonSales: num(row.season_sales),
          online: num(row.per_mo_ecom),
          pieces: num(row.units),
          central: num(row.central),
          shops: num(row.shops),
          ecom: num(row.ecom),
          onOrder: num(row.on_order),
          orders: num(row.on_order_pos),
          making: num(row.in_production),
          lost: num(row.lost_units_last_month),
          unsold: num(row.dead_units),
          toOrder,
          suppliers: names.slice(0, 3).join(", "),
          sizes: split(curve, toOrder),
        };
      });
    const rank = { BUY: 0, HOLD: 1, OVER: 2 } as Record<string, number>;
    rows.sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || a.urgency - b.urgency || a.category.localeCompare(b.category));
    const map = data.supplier_map && typeof data.supplier_map === "object" ? data.supplier_map as Raw : {};
    const baskets = (Array.isArray(map.suppliers) ? map.suppliers as Raw[] : [])
      .filter((row) => text(row.supplier, 60) && text(row.supplier, 60) !== "?" && (num(row.received_window) >= 200 || num(row.on_order) > 0 || num(row.buy_lines) > 0))
      .map((row) => {
        const cats = (Array.isArray(row.categories) ? row.categories as Raw[] : []);
        const makes = cats.slice(0, 6).map((item) => `${text(item.cat, 30)}${item.primary ? "*" : ""}`).filter(Boolean);
        const lines = cats.filter((item) => item.primary && text(item.status, 12) === "BUY" && num(item.to_order) > 0).map((item) => `${text(item.cat, 30)} ${num(item.to_order)}`);
        return {
          name: text(row.supplier, 60).split(" (")[0],
          lead: dec(row.lead_weeks),
          received: num(row.received_window),
          onOrder: num(row.on_order),
          making: num(row.in_production),
          unanswered: num(row.on_order_unanswered),
          makes: makes.join(", ") + (cats.length > 6 ? ` +${cats.length - 6}` : ""),
          lines: lines.join(" · "),
        };
      })
      .sort((a, b) => b.received - a.received || a.name.localeCompare(b.name));
    const unknown = (Array.isArray(map.suppliers) ? map.suppliers as Raw[] : []).find((row) => text(row.supplier, 4) === "?");
    cache = {
      at: Date.now(),
      generated: text(data.generated, 20),
      buy: num(summary.buy),
      hold: num(summary.hold),
      over: num(summary.over),
      onOrder: num(summary.on_order_units),
      onOrderMonths: Number.isFinite(Number(summary.on_order_months)) ? dec(summary.on_order_months) : null,
      making: num(summary.in_production_units),
      old: num(summary.on_order_unconfirmed_old_units),
      policy: `fashion ${num(policy.fashion)}, basics ${num(policy.basics)}, accessories ${num(policy.accessories)}`,
      rows,
      baskets,
      unnamed: num(unknown && (unknown as Raw).received_window),
    };
    return cache;
  } catch {
    return null;
  }
}

export function buyHref(next: { rank?: string; cat?: string; q?: string }) {
  const params = new URLSearchParams();
  params.set("view", "buy");
  if (next.rank) params.set("rank", next.rank);
  if (next.cat) params.set("cat", next.cat);
  if (next.q) params.set("q", next.q);
  return `/planning?${params.toString()}`;
}

export async function getBuyList(raw: { rank?: string; cat?: string; q?: string }) {
  const pack = await load();
  if (!pack) return { error: "The buy list could not be read." };
  const rank = (RANKS as readonly string[]).includes(raw.rank || "") ? String(raw.rank || "") : "";
  const q = text(raw.q, 40).toLowerCase();
  const rows = pack.rows.filter((row) => (!rank || row.status === rank) && (!q || row.category.toLowerCase().includes(q)));
  const picked = pack.rows.find((row) => row.category === raw.cat) || null;
  const orderPieces = pack.rows.filter((row) => row.status === "BUY").reduce((sum, row) => sum + row.toOrder, 0);
  return { error: "", ...pack, rank, q, picked, orderPieces, rows };
}
