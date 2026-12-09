import { CARD_ROWS, FRESH_MS_1_MIN, REC_ROWS, SERVE_STALE, WINDOW_DAYS_400 } from "@/lib/constants";
import type { Bucket, CardPack, ProductionCardLine, RawRecord } from "@/lib/types";
import { gtechBatch } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";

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

async function build(): Promise<CardPack> {
  const sets = await gtechBatch(`${CARD_ROWS};\n${REC_ROWS}`, 240_000);
  const [cardRows, recRows] = sets;

  const pool = new Map<string, Bucket[]>();
  for (const row of (recRows || []) as RawRecord[]) {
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

  for (const row of (cardRows || []) as RawRecord[]) {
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
    window: WINDOW_DAYS_400,
    cards,
    totals: { cards: seen.size, required, received, open_cards: openCards.size, remaining },
  };
}

export async function getProductionCards(): Promise<CardPack> {
  return cached("feed:production-cards", FRESH_MS_1_MIN / 1000, build, SERVE_STALE);
}
