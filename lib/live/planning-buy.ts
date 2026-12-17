import { FRESH_MS_1_MIN, RANKS } from "@/lib/constants";
import type { PlanningBuyPack, PlanningBuySize, RawRecord } from "@/lib/types";
import { getStockPicture } from "@/lib/live/stock-picture-feed";
import { readAppConfig } from "@/lib/live/app-config";
import { splitSizes } from "@/lib/buy-order";

let cache: PlanningBuyPack | null = null;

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

function split(curve: { size: string; share: number }[], total: number): PlanningBuySize[] {
  return splitSizes(curve, total);
}

async function load(): Promise<PlanningBuyPack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS_1_MIN) return cache;
  try {
    const data = (await getStockPicture()) as unknown as RawRecord;
    const summary = data.summary && typeof data.summary === "object" ? data.summary as RawRecord : {};
    const policy = data.cover_policy && typeof data.cover_policy === "object" ? data.cover_policy as RawRecord : {};
    const sMap = data.supplier_map && typeof data.supplier_map === "object" ? data.supplier_map as RawRecord : {};
    const primary = (sMap.primary_by_cat && typeof sMap.primary_by_cat === "object" ? sMap.primary_by_cat : {}) as Record<string, string>;
    const makers = Array.isArray(sMap.suppliers) ? sMap.suppliers as RawRecord[] : [];
    const leadKeys = Object.keys(((await readAppConfig<RawRecord>("buy_policy"))?.lead_time_weeks as Record<string, number> | undefined) || {}).filter((k) => k !== "default");
    const rows = (Array.isArray(data.categories) ? data.categories as RawRecord[] : [])
      .filter((row) => num(row.units) >= 50 || num(row.on_order) > 0)
      .map((row) => {
        const curve = (Array.isArray(row.curve) ? row.curve as RawRecord[] : []).map((item) => ({ size: text(item.size, 16) || "All", share: Number(item.share) || 0 }));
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
          curve,
          costEach: Number(row.cost_each) > 0 ? Math.round(Number(row.cost_each)) : 0,
          moq: num(row.moq),
          supplierChoices: (() => {
            const cat = text(row.cat, 40);
            const list: string[] = [];
            const add = (name: string) => {
              const n = text(name, 80);
              if (n && n !== "?" && !list.includes(n)) list.push(n);
            };
            add(primary[cat]);
            makers
              .filter((m) => text(m.supplier, 80) !== "?" && (Array.isArray(m.categories) ? m.categories as RawRecord[] : []).some((c) => text(c.cat, 40) === cat))
              .sort((a, b) => {
                const got = (m: RawRecord) => num(((m.categories as RawRecord[]).find((c) => text(c.cat, 40) === cat) || {}).received);
                return got(b) - got(a);
              })
              .forEach((m) => add(String(m.supplier)));
            names.forEach(add);
            leadKeys.forEach(add);
            return list;
          })(),
        };
      });
    const rank = { BUY: 0, HOLD: 1, OVER: 2 } as Record<string, number>;
    rows.sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || a.urgency - b.urgency || a.category.localeCompare(b.category));
    const map = data.supplier_map && typeof data.supplier_map === "object" ? data.supplier_map as RawRecord : {};
    const baskets = (Array.isArray(map.suppliers) ? map.suppliers as RawRecord[] : [])
      .filter((row) => text(row.supplier, 60) && text(row.supplier, 60) !== "?" && (num(row.received_window) >= 200 || num(row.on_order) > 0 || num(row.buy_lines) > 0))
      .map((row) => {
        const cats = (Array.isArray(row.categories) ? row.categories as RawRecord[] : []);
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
    const unknown = (Array.isArray(map.suppliers) ? map.suppliers as RawRecord[] : []).find((row) => text(row.supplier, 4) === "?");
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
      unnamed: num(unknown && (unknown as RawRecord).received_window),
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

/** One category as the Buy tab shows it, for the order builder. Null when it is not on the list. */
export async function getBuyRow(category: string) {
  const pack = await load();
  return pack?.rows.find((row) => row.category === category) || null;
}
