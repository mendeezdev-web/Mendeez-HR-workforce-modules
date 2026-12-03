import { gtechBatch } from "@/lib/api/gtech";

/**
 * Live equivalent of the production-card half of finance-dashboard/tools/refresh_open_orders.ps1.
 *
 * Own production runs on a production card (PC-) per design with colours, a dyeing /
 * processing order (WOP-) that sends it to a CMT unit, and the garments come back under
 * the CND receipt series with no supplier and no PO link. GTech never closes a card
 * (RecQty stays 0), so "still out" = required minus receipts of the same design + colour
 * dated on or after the card, oldest card first (FIFO).
 *
 * Receipts carry no card number, so a design also bought from a supplier can be credited
 * to a card by mistake - the weekly confirmation on the dashboard corrects that.
 */

const WINDOW_DAYS = 400;
const FRESH_MS = 60_000;

export type ProductionCardLine = {
  kind: "production";
  po_no: string;
  po_date: string;
  age_days: number;
  supplier: string;
  design_no: string;
  design_desc: string;
  category: string;
  cobrand: string;
  colour: string;
  colname: string;
  pcs: number;
  received: number;
  remaining: number;
  first_receipt: string;
  last_receipt: string;
  wop_no: string;
  wop_date: string;
};

export type CardPack = {
  generated: string;
  window: number;
  cards: ProductionCardLine[];
  totals: { cards: number; required: number; received: number; open_cards: number; remaining: number };
};

type Raw = Record<string, unknown>;

const CARD_ROWS = `
SELECT c.EntryNo card_no, CAST(c.EntryDate AS date) card_date, DATEDIFF(DAY, c.EntryDate, CAST(GETDATE() AS DATE)) age_days,
       c.DesignNo design_no, c.Color col, ISNULL(c.ColorName,'') colname, ISNULL(c.CategoryName,'') category, ISNULL(c.CoBrandName,'') cobrand,
       CAST(ISNULL(c.Total,0) AS int) req, ISNULL(w.PoNo,'') wop_no, w.PODate wop_date, ISNULL(s.Name, ISNULL(w.Supplier,'')) supplier,
       ISNULL(md.DesignDesc,'') design_desc, ISNULL(md.PrimeCost,0) prime
FROM ProductionCard c
LEFT JOIN (SELECT d.ProdCardNo, MIN(m.PoNo) PoNo, MIN(m.PODate) PODate, MIN(m.Supplier) Supplier FROM tblPurOrdDyeingDtl d JOIN tblPurOrdDyeingMst m ON m.PoNo = d.PoNo GROUP BY d.ProdCardNo) w ON w.ProdCardNo = c.EntryNo
LEFT JOIN tblSupplier s ON s.Code = w.Supplier
LEFT JOIN (SELECT DesignNo, MAX(DesignDesc) DesignDesc, MAX(PrimeCost) PrimeCost FROM MasterData GROUP BY DesignNo) md ON md.DesignNo = c.DesignNo
WHERE c.EntryDate >= DATEADD(DAY,-${WINDOW_DAYS},CAST(GETDATE() AS DATE)) AND ISNULL(c.Total,0) > 0
ORDER BY c.EntryDate, c.EntryNo`;

const REC_ROWS = `
SELECT rd.DesignNo design_no, rd.Color col, CAST(rm.RecDate AS date) d, SUM(rd.Qty) qty
FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
WHERE rm.ReceiveType = 'Receive' AND rm.RecDate >= DATEADD(DAY,-${WINDOW_DAYS},CAST(GETDATE() AS DATE))
GROUP BY rd.DesignNo, rd.Color, CAST(rm.RecDate AS date)
ORDER BY CAST(rm.RecDate AS date)`;

function text(value: unknown, max = 200) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function dateStr(value: unknown) {
  if (value === null || value === undefined || value === "") return "";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime()) || value.getUTCFullYear() < 1901) return "";
    return value.toISOString().slice(0, 10);
  }
  const raw = String(value);
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10);
}

function pktStamp() {
  const iso = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

/**
 * Matching key: design + colour, folded and trimmed.
 *
 * Two GTech habits break a naive key. DesignNo is padded - ProductionCard carries
 * ' BT-0003-021' with a leading space while tblReceiveFinishDtl carries 'BT-0003-021' -
 * and the column collation is CI_AS, so SQL would have matched them but a plain JS
 * (or PowerShell hashtable) key does not. The legacy refresh script keyed on the raw
 * padded value, which is why five BT-0003-021 cards sat at zero receipts there while
 * 1,266 pieces had in fact come back.
 */
function key(design: string, colour: string) {
  return `${design}|${colour}`.toUpperCase();
}

type Bucket = { d: string; qty: number };
type Pack = { at: number; data: CardPack };
let cache: Pack | null = null;

async function build(): Promise<CardPack> {
  const sets = await gtechBatch(`${CARD_ROWS};\n${REC_ROWS}`, 240_000);
  const [cardRows, recRows] = sets;

  const pool = new Map<string, Bucket[]>();
  for (const row of (recRows || []) as Raw[]) {
    const id = key(text(row.design_no, 40), text(row.col, 40));
    const bucket: Bucket = { d: dateStr(row.d), qty: num(row.qty) };
    const list = pool.get(id);
    if (list) list.push(bucket);
    else pool.set(id, [bucket]);
  }

  const cards: ProductionCardLine[] = [];
  const seen = new Set<string>();
  const openCards = new Set<string>();
  let required = 0;
  let received = 0;
  let remaining = 0;

  for (const row of (cardRows || []) as Raw[]) {
    const cardNo = text(row.card_no, 30);
    const designNo = text(row.design_no, 40);
    const col = text(row.col, 40);
    const cardDate = dateStr(row.card_date);
    let need = num(row.req);
    let got = 0;
    let firstReceipt = "";
    let lastReceipt = "";

    const buckets = pool.get(key(designNo, col));
    if (buckets) {
      for (const bucket of buckets) {
        if (need <= 0) break;
        if (bucket.d < cardDate) continue;
        const take = Math.min(need, bucket.qty);
        if (take > 0) {
          need -= take;
          got += take;
          bucket.qty -= take;
          if (!firstReceipt) firstReceipt = bucket.d;
          lastReceipt = bucket.d;
        }
      }
    }

    required += num(row.req);
    received += got;
    seen.add(cardNo);

    if (need <= 0) continue;
    remaining += need;
    openCards.add(cardNo);

    cards.push({
      kind: "production",
      po_no: cardNo,
      po_date: cardDate,
      age_days: num(row.age_days),
      supplier: text(row.supplier, 120),
      design_no: designNo,
      design_desc: text(row.design_desc, 200),
      category: text(row.category, 80),
      cobrand: text(row.cobrand, 80),
      colour: text(row.colname, 60).replace(/-+$/, "").trim(),
      colname: text(row.colname, 60),
      pcs: num(row.req),
      received: got,
      remaining: need,
      first_receipt: firstReceipt,
      last_receipt: lastReceipt,
      wop_no: text(row.wop_no, 30),
      wop_date: dateStr(row.wop_date),
    });
  }

  return {
    generated: pktStamp(),
    window: WINDOW_DAYS,
    cards,
    totals: { cards: seen.size, required, received, open_cards: openCards.size, remaining },
  };
}

export async function getProductionCards(): Promise<CardPack> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache.data;
  const data = await build();
  cache = { at: Date.now(), data };
  return data;
}
