import { gtechBatch, gtechRows } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";

const FRESH_MS = 60_000;
const SHOWS = ["stock", "all", "neg"] as const;

export const FABRIC_STOCK_SHOWS = SHOWS;
export const FABRIC_STOCK_SHOW_LABEL: Record<(typeof SHOWS)[number], string> = {
  stock: "With stock",
  all: "All, including used up",
  neg: "Below zero",
};

// GTech view FabricAllocateBalance is the ledger GTech's own Fabric Stock Report reads:
// RecQty in, AllocQty out, BalQty left. Not tblGRNFabricDtl.AvailableQty, which GTech
// does not maintain (most of that fabric has been issued but the column still equals the
// received quantity). Same query as the old tools/refresh_fabric_stock.ps1, run live.
const LEDGER = `
SELECT ISNULL(f.Location,'') AS loc, ISNULL(f.Article,'') AS art, ISNULL(f.ArticleName,'') AS art_name,
       ISNULL(f.Color,'') AS color, ISNULL(f.ColorName,'') AS color_name, ISNULL(f.Grade,'') AS grade,
       ISNULL(f.RefNo,'') AS ref, ISNULL(f.ProductionCardNo,'') AS card,
       CAST(ISNULL(f.RecQty,0) AS float) AS rec, CAST(ISNULL(f.AllocQty,0) AS float) AS alloc,
       g.GRNDate AS grn_date, ISNULL(g.LotNo,'') AS lot, ISNULL(s.Name,'') AS supplier,
       i.EntryDate AS iss_date, al.EntryDate AS alloc_date
FROM FabricAllocateBalance f
LEFT JOIN tblGRNFabricMst g ON g.GRNNo = f.RefNo
LEFT JOIN tblSupplier s ON s.Code = g.Supplier
LEFT JOIN tblFabricIssueGeneralMst i ON i.EntryNo = f.RefNo
LEFT JOIN tblAllocateFabricMst al ON al.EntryNo = f.RefNo`;

const ARTICLES = `
SELECT Code, ISNULL(Name,'') AS nm, ISNULL(Type,'') AS typ, ISNULL(Construction,'') AS cons,
       ISNULL(GSM,'') AS gsm, ISNULL(FinishWidth,'') AS fw, ISNULL(Width,'') AS w, ISNULL(Uom,'') AS uom
FROM tblArticleFile`;

const GRN_POS = `SELECT DISTINCT GRNNo, ISNULL(PoNo,'') AS po FROM tblGRNFabricDtl`;

// Which article the fabric went into, and which unit is making it: a production-card
// allocation names the card, the card names the design, the cutting issue names the CMT unit.
const CARDS = `
SELECT p.EntryNo AS card, MIN(p.EntryDate) AS card_date, MIN(ISNULL(p.DesignNo,'')) AS design,
       MIN(ISNULL(p.CategoryName,'')) AS cat, MIN(ISNULL(cs.Name,'')) AS cut_unit,
       MIN(ISNULL(ws.Name,'')) AS wop_unit, MIN(ISNULL(p.UnitName,'')) AS card_unit
FROM ProductionCard p
LEFT JOIN tblIssueCuttingMst ct ON ct.ProductionCardNo = p.EntryNo
LEFT JOIN tblSupplier cs ON cs.Code = ct.Supplier
LEFT JOIN (SELECT d.ProdCardNo, MIN(m.Supplier) AS sup FROM tblPurOrdDyeingDtl d JOIN tblPurOrdDyeingMst m ON m.PoNo = d.PoNo GROUP BY d.ProdCardNo) w ON w.ProdCardNo = p.EntryNo
LEFT JOIN tblSupplier ws ON ws.Code = w.sup
GROUP BY p.EntryNo`;

const LOCATIONS = `SELECT LocationCode, BranchName FROM LocationBI`;

type Raw = Record<string, unknown>;
type Receipt = { grn: string; date: string; qty: number; lot: string; supplier: string; po: string };
type Made = { article: string; design: string; category: string; unit: string; card: string; date: string; qty: number };
type Row = {
  id: string;
  article: string;
  name: string;
  type: string;
  gsm: string;
  width: string;
  colour: string;
  grade: string;
  unit: string;
  onHand: number;
  received: number;
  issued: number;
  lastIn: string;
  lastOut: string;
  negative: boolean;
  suppliers: string;
  unlinked: number;
  receipts: Receipt[];
  made: Made[];
  hay: string;
  location: string;
};
type Place = { code: string; name: string; stock: number; negative: number; last: string; dormant: boolean; units: string };
type Pack = { at: number; generated: string; places: Place[]; rows: Row[] };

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

type Item = {
  location: string;
  article: string;
  name: string;
  type: string;
  gsm: string;
  width: string;
  uom: string;
  colour: string;
  grade: string;
  received: number;
  out: number;
  last_receipt: string;
  last_out: string;
  receipts: Receipt[];
  cards: string[];
  lots: string[];
  suppliers: string[];
  pos: string[];
  use: Map<string, { qty: number; date: string }>;
};

function load(): Promise<Pack> {
  return cached("feed:production-fabric-stock", FRESH_MS / 1000, build, SERVE_STALE);
}

async function build(): Promise<Pack> {

  // tblColor and MasterData.DesignDesc are cosmetic fallbacks in the old script and were
  // wrapped in try/catch there; a missing one must never fail the page.
  const [sets, colourRows, designRows] = await Promise.all([
    gtechBatch(`${LEDGER};\n${ARTICLES};\n${GRN_POS};\n${CARDS};\n${LOCATIONS}`, 180_000),
    gtechRows("SELECT Code, Name FROM tblColor", 30_000).catch(() => [] as Raw[]),
    gtechRows("SELECT DesignNo, MIN(ISNULL(DesignDesc,'')) AS nm FROM MasterData GROUP BY DesignNo", 60_000).catch(() => [] as Raw[]),
  ]);
  const [ledger, articles, grnPos, cards, locations] = sets;

  const colorName = new Map<string, string>();
  for (const row of colourRows) colorName.set(text(row.Code, 20), text(row.Name, 60));
  const designName = new Map<string, string>();
  for (const row of designRows) designName.set(text(row.DesignNo, 40), text(row.nm, 80));

  const poByGrn = new Map<string, string[]>();
  for (const row of grnPos as Raw[]) {
    const grn = text(row.GRNNo, 30);
    const po = text(row.po, 40);
    if (!grn) continue;
    const list = poByGrn.get(grn) || [];
    if (po && !list.includes(po)) list.push(po);
    poByGrn.set(grn, list);
  }

  const art = new Map<string, Raw>();
  for (const row of articles as Raw[]) art.set(text(row.Code, 40), row);

  type CardInfo = { design: string; category: string; unit: string; card_date: string };
  const cardInfo = new Map<string, CardInfo>();
  for (const row of cards as Raw[]) {
    const unit = text(row.cut_unit, 80) || text(row.wop_unit, 80) || text(row.card_unit, 80);
    cardInfo.set(text(row.card, 30), { design: text(row.design, 40), category: text(row.cat, 40), unit, card_date: day(row.card_date) });
  }

  const placeName = new Map<string, string>();
  for (const row of locations as Raw[]) placeName.set(text(row.LocationCode, 20), text(row.BranchName, 60));

  const items = new Map<string, Item>();
  for (const row of ledger as Raw[]) {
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

  const rows: Row[] = [];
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
  const byLocation = new Map<string, Row[]>();
  for (const row of rows) {
    const list = byLocation.get(row.location) || [];
    list.push(row);
    byLocation.set(row.location, list);
  }
  const places: Place[] = [];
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
  let pack: Pack | null = null;
  let error = "";
  try {
    pack = await load();
  } catch (e) {
    error = e instanceof Error && e.message === "missing-db-env" ? "The database login is not set." : "GTech did not answer for fabric stock.";
  }
  const places = pack?.places || [];
  const loc = places.some((place) => place.code === raw.loc) ? String(raw.loc) : places[0]?.code || "";
  const show = (SHOWS as readonly string[]).includes(raw.show || "") ? (raw.show as (typeof SHOWS)[number]) : "stock";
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
