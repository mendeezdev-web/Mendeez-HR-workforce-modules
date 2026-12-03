import { getProductionOrders } from "./production-orders";
import { getProductionCards } from "./production-cards";

const FRESH_MS = 60_000;

type Vendor = { supplier: string; pieces: number; receipts: number };
type Card = { card: string; date: string; unit: string; design: string; article: string; colour: string; required: number; received: number; left: number; last: string };

type Pack = { at: number; generated: string; cardsAt: string; month: string; delivered: number; receipts: number; own: number; lastMonth: number; vendors: Vendor[]; cards: Card[] };
let cache: Pack | null = null;

function text(value: unknown, max = 80) {
  const raw = String(value ?? "").replace(/\s+/g, " ").trim();
  return raw.includes("@") ? "" : raw.slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

async function load(): Promise<Pack | null> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache;
  const orders = await getProductionOrders();
  const cardPack = await getProductionCards();
  const vendors = orders.delivered_this_month_by_supplier.map((row) => ({
    supplier: text(row.supplier, 80) || "No vendor",
    pieces: num(row.qty),
    receipts: num(row.receipts),
  })).filter((row) => row.pieces > 0 || row.receipts > 0);
  const cards = cardPack.cards
    .filter((row) => num(row.remaining) > 0)
    .map((row) => ({
      card: text(row.po_no, 30),
      date: text(row.po_date, 10),
      unit: text(row.supplier, 80),
      design: text(row.design_no, 40),
      article: text(row.design_desc, 80),
      colour: text(row.colname || row.colour, 40),
      required: num(row.pcs),
      received: num(row.received),
      left: num(row.remaining),
      last: text(row.last_receipt, 10),
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.card.localeCompare(b.card));
  cache = {
    at: Date.now(),
    generated: text(orders.generated, 16),
    cardsAt: text(cardPack.generated, 16),
    month: text(orders.month, 7),
    delivered: num(orders.summary.delivered_this_month),
    receipts: num(orders.summary.delivered_this_month_receipts),
    own: num(orders.summary.delivered_this_month_production),
    lastMonth: num(orders.summary.delivered_last_month),
    vendors,
    cards,
  };
  return cache;
}

export async function getProductionSummary() {
  const empty = { generated: "", cardsAt: "", month: "", error: "", delivered: 0, receipts: 0, own: 0, lastMonth: 0, cardCount: 0, cardPieces: 0, vendors: [] as Vendor[], cards: [] as Card[] };
  let pack: Pack | null = null;
  try {
    pack = await load();
  } catch {
    pack = null;
  }
  if (!pack) return { ...empty, error: "GTech did not answer for the production summary." };
  return {
    ...empty,
    generated: pack.generated,
    cardsAt: pack.cardsAt,
    month: pack.month,
    delivered: pack.delivered,
    receipts: pack.receipts,
    own: pack.own,
    lastMonth: pack.lastMonth,
    cardCount: pack.cards.length,
    cardPieces: pack.cards.reduce((sum, row) => sum + row.left, 0),
    vendors: pack.vendors,
    cards: pack.cards,
  };
}
