import { ARTICLES, FRESH_MS_1_MIN, GRN_POS, LEDGER, LOCATIONS, PRODUCTION_FABRIC_STOCK_CARDS, PRODUCTION_FABRIC_STOCK_SHOWS, SERVE_STALE } from "@/lib/constants";
import type { Made, ProductionFabricStockItem, ProductionFabricStockPack, ProductionFabricStockPlace, ProductionFabricStockRow, RawRecord } from "@/lib/types";
import { gtechBatch, gtechRows } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";

function text(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.includes("@") ? "" : raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function amount(value: number) {
  return value.toLocaleString("en-PK", { maximumFractionDigits: 2 });
}

/** GTech hands back datetime columns as Date; the stored wall-clock value is what we want. */
function day(value: unknown): string {
  if (!value) return "";
  if (value instanceof Date) {
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, "0");
    const d = String(value.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

function pktNow() {
  return new Date(Date.now() + 5 * 3600 * 1000);
}

function pktStamp(date: Date) {
  return date.toISOString().slice(0, 16).replace("T", " ");
}

function load(): Promise<ProductionFabricStockPack> {
  return cached("feed:production-fabric-stock", FRESH_MS_1_MIN / 1000, build, SERVE_STALE);
}

async function build(): Promise<ProductionFabricStockPack> {

  // tblColor and MasterData.DesignDesc are cosmetic fallbacks in the old script and were
  // wrapped in try/catch there; a missing one must never fail the page.
  const [sets, colourRows, designRows] = await Promise.all([
    gtechBatch(`${LEDGER};\n${ARTICLES};\n${GRN_POS};\n${PRODUCTION_FABRIC_STOCK_CARDS};\n${LOCATIONS}`, 180_000),
    gtechRows("SELECT Code, Name FROM tblColor", 30_000).catch(() => [] as RawRecord[]),
    gtechRows("SELECT DesignNo, MIN(ISNULL(DesignDesc,'')) AS nm FROM MasterData GROUP BY DesignNo", 60_000).catch(() => [] as RawRecord[]),
  ]);
  const [ledger, articles, grnPos, cards, locations] = sets;

  const colorName = new Map<string, string>();
  for (const row of colourRows) colorName.set(text(row.Code, 20), text(row.Name, 60));
  const designName = new Map<string, string>();
  for (const row of designRows) designName.set(text(row.DesignNo, 40), text(row.nm, 80));

  const poByGrn = new Map<string, string[]>();
  for (const row of grnPos as RawRecord[]) {
    const grn = text(row.GRNNo, 30);
    const po = text(row.po, 40);
    if (!grn) continue;
    const list = poByGrn.get(grn) || [];
    if (po && !list.includes(po)) list.push(po);
    poByGrn.set(grn, list);
  }

  const art = new Map<string, RawRecord>();
  for (const row of articles as RawRecord[]) art.set(text(row.Code, 40), row);

  type CardInfo = { design: string; category: string; unit: string; card_date: string };
  const cardInfo = new Map<string, CardInfo>();
  for (const row of cards as RawRecord[]) {
    const unit = text(row.cut_unit, 80) || text(row.wop_unit, 80) || text(row.card_unit, 80);
    cardInfo.set(text(row.card, 30), { design: text(row.design, 40), category: text(row.cat, 40), unit, card_date: day(row.card_date) });
  }

  const placeName = new Map<string, string>();
  for (const row of locations as RawRecord[]) placeName.set(text(row.LocationCode, 20), text(row.BranchName, 60));

  const items = new Map<string, ProductionFabricStockItem>();
  for (const row of ledger as RawRecord[]) {
    const loc = text(row.loc, 20);
    const article = text(row.art, 40);
    const colour = text(row.colour, 40);
    const grade = text(row.grade, 20);
    const key = `${loc}|${article}|${colour}|${grade}`;
    let item = items.get(key);
    if (!item) {
      const meta = art.get(article);
      const colourLabel = text(row.color_name, 40) || colorName.get(text(row.color, 20)) || "";
      item = {
        location: loc,
        article,
        name: text(row.art_name, 80) || (meta ? text(meta.nm, 80) : ""),
        type: meta ? text(meta.typ, 40) : "",
        gsm: meta ? text(meta.gsm, 20) : "",
        width: meta ? text(meta.fw, 20) || text(meta.w, 20) : "",
        uom: meta ? text(meta.uom, 20) : "",
        colour: colourLabel,
        grade,
        received: 0,
        out: 0,
        last_receipt: "",
        last_out: "",
        receipts: [],
        cards: [],
        lots: [],
        suppliers: [],
        pos: [],
        use: new Map(),
      };
      items.set(key, item);
    }

    const rec = num(row.rec);
    const alloc = num(row.alloc);
    item.received += rec;
    item.out += alloc;

    if (rec > 0) {
      const when = day(row.grn_date);
      if (when > item.last_receipt) item.last_receipt = when;
      const grn = text(row.ref, 30);
      const po = (poByGrn.get(grn) || []).join(", ");
      item.receipts.push({ grn, date: when, qty: rec, lot: text(row.lot, 40), supplier: text(row.supplier, 60), po });
      const lot = text(row.lot, 40);
      if (lot && !item.lots.includes(lot)) item.lots.push(lot);
      const supplier = text(row.supplier, 60);
      if (supplier && !item.suppliers.includes(supplier)) item.suppliers.push(supplier);
      for (const value of poByGrn.get(grn) || []) if (!item.pos.includes(value)) item.pos.push(value);
    }

    if (alloc > 0) {
      const when = day(row.iss_date) || day(row.alloc_date);
      if (when > item.last_out) item.last_out = when;
      const card = text(row.card, 30);
      if (card && !item.cards.includes(card)) item.cards.push(card);
      if (card) {
        const use = item.use.get(card) || { qty: 0, date: "" };
        use.qty += alloc;
        if (when > use.date) use.date = when;
        item.use.set(card, use);
      }
    }
  }

  const rows: ProductionFabricStockRow[] = [];
  for (const item of items.values()) {
    const received = num(item.received);
    const issued = num(item.out);
    const onHand = num(received - issued);
    const made: Made[] = [];
    let linked = 0;
    for (const [card, use] of item.use) {
      const info = cardInfo.get(card);
      const qty = num(use.qty);
      linked += qty;
      made.push({
        card,
        date: use.date || info?.card_date || "",
        qty,
        design: info?.design || "",
        article: info?.design ? designName.get(info.design) || "" : "",
        category: info?.category || "",
        unit: info?.unit || "",
      });
    }
    made.sort((a, b) => b.date.localeCompare(a.date));
    const receipts = item.receipts.slice().sort((a, b) => b.date.localeCompare(a.date));
    const suppliers = item.suppliers.slice();
    const name = item.name || item.article;
    const hay = `${item.article} ${item.name} ${item.type} ${item.colour} ${item.grade} ${item.lots.join(" ")} ${suppliers.join(" ")} ${item.pos.join(" ")} ${receipts.map((r) => r.grn).join(" ")}`.toLowerCase();
    rows.push({
      id: `${item.location}|${item.article}|${item.colour}|${item.grade}`,
      article: item.article,
      name,
      type: item.type,
      gsm: item.gsm,
      width: item.width,
      colour: item.colour,
      grade: item.grade,
      unit: item.uom,
      onHand,
      received,
      issued,
      lastIn: item.last_receipt,
      lastOut: item.last_out,
      negative: onHand < -0.004,
      suppliers: suppliers.slice(0, 2).join(", ") + (suppliers.length > 2 ? ` +${suppliers.length - 2}` : ""),
      unlinked: num(Math.max(0, issued - linked)),
      receipts,
      made,
      hay,
      location: item.location,
    });
  }
  rows.sort((a, b) => a.location.localeCompare(b.location) || b.onHand - a.onHand || a.name.localeCompare(b.name));

  const now = pktNow();
  const dormantBefore = new Date(now.getTime() - 365 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const byLocation = new Map<string, ProductionFabricStockRow[]>();
  for (const row of rows) {
    const list = byLocation.get(row.location) || [];
    list.push(row);
    byLocation.set(row.location, list);
  }
  const places: ProductionFabricStockPlace[] = [];
  for (const [code, list] of byLocation) {
    const last = list.reduce((best, row) => (row.lastIn > best ? row.lastIn : best), "");
    const byUnit = new Map<string, number>();
    for (const row of list) {
      if (row.onHand <= 0) continue;
      const unit = row.unit || "?";
      byUnit.set(unit, num((byUnit.get(unit) || 0) + row.onHand));
    }
    places.push({
      code,
      name: placeName.get(code) || (code === "00100020003" ? "Old fabric store" : `Location ${code}`),
      stock: list.filter((row) => row.onHand > 0.004).length,
      negative: list.filter((row) => row.negative).length,
      last,
      dormant: Boolean(last) && last < dormantBefore,
      units: [...byUnit.entries()].map(([unit, qty]) => `${amount(qty)} ${unit === "?" ? "unit not set" : unit}`).join(" · "),
    });
  }
  places.sort((a, b) => a.code.localeCompare(b.code));

  return { at: Date.now(), generated: pktStamp(now), places, rows };
}

export function fabricStockHref(next: { loc?: string; show?: string; q?: string; line?: string }) {
  const params = new URLSearchParams();
  params.set("view", "fabricstock");
  if (next.loc) params.set("loc", next.loc);
  if (next.show && next.show !== "stock") params.set("show", next.show);
  if (next.q) params.set("q", next.q);
  if (next.line) params.set("line", next.line);
  return `/production?${params.toString()}`;
}

export async function getFabricStock(raw: { loc?: string; show?: string; q?: string; line?: string }) {
  let pack: ProductionFabricStockPack | null = null;
  let error = "";
  try {
    pack = await load();
  } catch (e) {
    error = e instanceof Error && e.message === "missing-db-env" ? "The database login is not set." : "GTech did not answer for fabric stock.";
  }
  const places = pack?.places || [];
  const loc = places.some((place) => place.code === raw.loc) ? String(raw.loc) : places[0]?.code || "";
  const show = (PRODUCTION_FABRIC_STOCK_SHOWS as readonly string[]).includes(raw.show || "") ? (raw.show as (typeof PRODUCTION_FABRIC_STOCK_SHOWS)[number]) : "stock";
  const q = text(raw.q, 60).toLowerCase();
  const place = places.find((item) => item.code === loc);
  const rows = (pack?.rows || [])
    .filter((row) => row.location === loc)
    .filter((row) => {
      if (show === "stock" && row.onHand <= 0.004) return false;
      if (show === "neg" && !row.negative) return false;
      return !q || row.hay.includes(q);
    });
  return {
    error: pack ? "" : error,
    generated: pack?.generated || "",
    loc,
    show,
    q,
    line: text(raw.line, 140),
    place,
    places,
    rows,
  };
}
