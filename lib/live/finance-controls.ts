// Loads everything the finance control cards need and builds them. Shared by the Control cards and Today screens.
// Each source is read on its own: one that fails turns its card grey instead of failing the page.
import { controlCards, unsettledCardDays, type ControlCard, type ControlInputs } from "@/lib/finance/controls";
import type { FinanceControls } from "@/lib/finance/controls-config";
import { giftkarteRows } from "@/lib/finance/giftkarte";
import { addDays, pktToday } from "@/lib/finance/periods";
import { getCashRecon, type CashRecon } from "@/lib/live/finance-cash-recon";
import { readFinanceControls } from "@/lib/live/finance-controls-config";
import { getGiftkarte } from "@/lib/live/finance-giftkarte";
import { getShopCash, type ShopCashFeed } from "@/lib/live/shop-cash-feed";
import { getTargetProgress, type TargetProgress } from "@/lib/live/target-progress";
import { getWarehouseAir } from "@/lib/live/warehouse-air";
import { listGiftkarteSettlements } from "@/lib/records/giftkarte";

const settle = <T,>(p: Promise<T>) => p.then((v) => v, () => null);

export type FinanceControlState = {
  cards: ControlCard[];
  controls: FinanceControls;
  source: "saved" | "defaults";
  /** The sources the cards were built from, for screens that show them too. Null when a source failed. */
  cash: CashRecon | null;
  shopCash: ShopCashFeed | null;
  targets: TargetProgress | null;
};

export async function loadFinanceControls(): Promise<FinanceControlState> {
  const today = pktToday();
  const yesterday = addDays(today, -1);
  const [{ controls, source }, cash, shopCash, air, targets, gk, settlements] = await Promise.all([
    readFinanceControls(),
    settle(getCashRecon()),
    settle(getShopCash()),
    settle(getWarehouseAir({})),
    settle(getTargetProgress()),
    settle(getGiftkarte()),
    settle(listGiftkarteSettlements()),
  ]);
  const gift = gk && settlements ? giftkarteRows(gk.months, settlements.map((s) => s.doc), today, controls.giftkarte) : null;
  const closed = gift?.rows.filter((r) => r.age >= 0 && r.open > 0) ?? [];
  const inputs: ControlInputs = {
    cash: cash?.totals ?? null,
    cardDays: shopCash ? unsettledCardDays(shopCash.shops, `${yesterday.slice(0, 7)}-01`, yesterday) : null,
    transfers: air && !air.error ? { count: air.count, pieces: air.pieces, oldest: air.oldest } : null,
    targets: targets ?? null,
    giftkarte: gift
      ? {
          outstanding: gift.outstanding,
          recorded: gift.recorded,
          openMonths: closed.length,
          worst: closed.some((r) => r.level === "red") ? "red" : closed.some((r) => r.level === "amber") ? "amber" : closed.length ? "open" : "none",
        }
      : null,
  };
  return { cards: controlCards(inputs, controls), controls, source, cash, shopCash, targets };
}
