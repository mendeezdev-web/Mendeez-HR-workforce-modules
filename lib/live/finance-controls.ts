// Loads everything the finance control cards need and builds them. Shared by the Control cards and Today screens.
// Each source is read on its own: one that fails turns its card grey instead of failing the page.
import type { ControlInputs, FinanceControlState } from "@/lib/types";
import { controlCards, unsettledCardDays } from "@/lib/finance/controls";
import { giftkarteRows } from "@/lib/finance/giftkarte";
import { addDays, pktToday } from "@/lib/finance/periods";
import { getCashRecon } from "@/lib/live/finance-cash-recon";
import { readFinanceControls } from "@/lib/live/finance-controls-config";
import { getGiftkarte } from "@/lib/live/finance-giftkarte";
import { getShopCash } from "@/lib/live/shop-cash-feed";
import { getTargetProgress } from "@/lib/live/target-progress";
import { getWarehouseAir } from "@/lib/live/warehouse-air";
import { getOpenOrdersFeed, readPoConfirmations } from "@/lib/live/open-orders";
import { readAppConfig } from "@/lib/live/app-config";
import { ordersView } from "@/lib/open-orders";
import { getRetailAudit } from "@/lib/live/retail-audit";
import { SHOPS } from "@/lib/constants";
import { getCashAlerts, getOutletCash, loadOutletCash } from "@/lib/live/outlet-cash";
import { checksLastMonth, getRewardLedger } from "@/lib/live/reward-ledger";
import { alertTotals } from "@/lib/cash-alerts";
import { monthBefore } from "@/lib/commission-close";
import { listCashStores } from "@/lib/records/shop-cash";
import { rewardAudit } from "@/lib/cash-period";
import { monthVoids } from "@/lib/finance/cash-voids";
import { EXCEPTION_DAYS, getExceptions } from "@/lib/live/exceptions";
import { getLiveDigest } from "@/lib/live/pwalk-digest-live";
import { listGiftkarteSettlements } from "@/lib/records/giftkarte";

const settle = <T,>(p: Promise<T>) => p.then((v) => v, () => null);

async function auditRows() {
  const a = await getRetailAudit();
  return a.shops.map((s) => ({ name: s.name, pct: s.compliance, counted: s.onTime + s.late }));
}

async function rewardsOpen(today: string) {
  const [ledger, pack] = await Promise.all([getRewardLedger(today), loadOutletCash()]);
  // on the 1st to the 3rd last month's rewards are checked too
  const from = `${checksLastMonth(today) ? monthBefore(today) : today.slice(0, 7)}-01`;
  let open = 0;
  let flagged = 0;
  for (const shop of SHOPS) {
    const data = await getOutletCash(shop.code, pack);
    if (data.error) throw new Error("cash book unreadable");
    const a = rewardAudit(ledger, shop.code, data.allEntries, from, today);
    open += a.flaggedOpen;
    flagged += a.flagged;
  }
  return { open, flagged };
}

async function voidCounts(today: string) {
  const book = await listCashStores();
  return monthVoids(book.stores, `${today.slice(0, 7)}-01`, SHOPS.map((s) => ({ code: s.code, name: s.name })));
}

async function outlierCounts() {
  const e = await getExceptions();
  return { discount: e.discount.length, returns: e.returns.length, shops: e.shopReturns.length, days: EXCEPTION_DAYS, names: [...new Set([...e.discount.map((x) => x.name), ...e.returns.map((x) => x.name), ...e.shopReturns.map((x) => x.name)])] };
}

async function walkSummary(today: string) {
  const d = (await getLiveDigest(today)).summary;
  return { open: d.open_defects, red: d.red_defects, over7: d.defects_over_7d, notWalked: d.not_walked, visitDue: d.visit_due };
}

async function openOrdersCount(today: string) {
  const [feed, doc, policy] = await Promise.all([
    getOpenOrdersFeed(),
    readPoConfirmations(),
    readAppConfig<{ unconfirmed_order_grace_days?: number; unconfirmed_production_grace_days?: number }>("buy_policy"),
  ]);
  const v = ordersView(feed, doc, Number(policy?.unconfirmed_order_grace_days) || 30, Number(policy?.unconfirmed_production_grace_days) || 120, today);
  return { needAnswer: v.totals.need_answer, pos: v.totals.pos, remaining: v.totals.remaining };
}

export async function loadFinanceControls(): Promise<FinanceControlState> {
  const today = pktToday();
  const yesterday = addDays(today, -1);
  const [{ controls, source }, cash, shopCash, air, targets, gk, settlements, orders, audit, walk, rewards, voids, outliers, cashAlerts] = await Promise.all([
    readFinanceControls(),
    settle(getCashRecon()),
    settle(getShopCash()),
    settle(getWarehouseAir({})),
    settle(getTargetProgress()),
    settle(getGiftkarte()),
    settle(listGiftkarteSettlements()),
    settle(openOrdersCount(today)),
    settle(auditRows()),
    settle(walkSummary(today)),
    settle(rewardsOpen(today)),
    settle(voidCounts(today)),
    settle(outlierCounts()),
    settle(getCashAlerts()),
  ]);
  const totals = cashAlerts ? alertTotals(cashAlerts) : null;
  const gift = gk && settlements ? giftkarteRows(gk.months, settlements.map((s) => s.doc), today, controls.giftkarte) : null;
  const closed = gift?.rows.filter((r) => r.age >= 0 && r.open > 0) ?? [];
  const inputs: ControlInputs = {
    cash: totals?.cash ?? null,
    dsr: totals?.dsr ?? null,
    cardDays: shopCash ? unsettledCardDays(shopCash.shops, `${yesterday.slice(0, 7)}-01`, yesterday) : null,
    transfers: air && !air.error ? { count: air.count, pieces: air.pieces, oldest: air.oldest } : null,
    targets: targets ?? null,
    orders: orders ?? null,
    audit: audit ?? null,
    walk: walk ?? null,
    rewards: rewards ?? null,
    voids: voids ?? null,
    outliers: outliers ?? null,
    giftkarte: gift
      ? {
          outstanding: gift.outstanding,
          recorded: gift.recorded,
          openMonths: closed.length,
          worst: closed.some((r) => r.level === "red") ? "red" : closed.some((r) => r.level === "amber") ? "amber" : closed.length ? "open" : "none",
        }
      : null,
  };
  return { cards: controlCards(inputs, controls), controls, source, cash, cashAlerts, shopCash, targets };
}
