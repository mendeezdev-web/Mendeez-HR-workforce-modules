/**
 * What the schedule rebuilds, in three tiers (docs/SPEED_PLAN.md, step 3). Called by app/api/cron/build-feeds.
 *
 * Each job is a feed getter exactly as a page calls it, so the same cache keys are filled and saved. Jobs run one after
 * another: one connection of the GTech pool at a time, so the rest stay free for the pages. A feed already built within the tier's
 * `minAgeMinutes` (by a page, the refresh button or another server) is skipped.
 *
 * To add a feed: add its getter here, in the tier that matches how fast its numbers change.
 */

import { keepGoogleSheetRows } from "@/lib/live/channel-daily";
import { PERIODS, PERIOD_KEYS, SHOPS } from "@/lib/constants";
import type { FeedTier, Job } from "@/lib/types";
import { getBillSales } from "@/lib/api/bill-sales";
import { getGlMonth, getGlForMonth, glConfigured } from "@/lib/api/gl";
import { closedMonths, fyOf } from "@/lib/finance/fiscal";
import { purgeOldActivity } from "@/lib/services/retention";
import { getAddonReports } from "@/lib/live/addon-reports-feed";
import { getAuditStart } from "@/lib/live/audit";
import { getCatSales } from "@/lib/live/cat-sales-feed";
import { getContributionMargin } from "@/lib/live/contribution-margin";
import { getShots } from "@/lib/live/creative";
import { loadMetaTree, loadNewArrivals, loadShopifyImages } from "@/lib/live/creative-feed-sources";
import { getDiscountLive } from "@/lib/live/discount-feed";
import { getBookingGap } from "@/lib/live/finance-booking-gap";
import { getCashRecon } from "@/lib/live/finance-cash-recon";
import { getGiftkarte } from "@/lib/live/finance-giftkarte";
import { getGtechStockSummary } from "@/lib/live/gtech-demand";
import { getNewCustomers } from "@/lib/live/new-customers";
import { customerWindow, getRetailCustomers, readCustomerPeriod } from "@/lib/live/retail-customers";
import { discountWindow, getRetailDiscount, readDiscountPeriod } from "@/lib/live/retail-discount";
import { getOnlineMonth } from "@/lib/live/online-days";
import { getBillHours, getRetailReport, readReportQuery } from "@/lib/live/retail-reports";
import { getRetailStock, readStockQuery } from "@/lib/live/retail-stock";
import { getSelfAuditIndex } from "@/lib/live/self-audit-feed";
import { getShopCash } from "@/lib/live/shop-cash-feed";
import { getShopLedger } from "@/lib/live/shop-ledger";
import { addDays, monthStart, pktToday } from "@/lib/services/dates";
import { getWarehouseMerges } from "@/lib/live/warehouse-merges";
import { getCommissionLedger, getCommissionV2 } from "@/lib/live/commission-feed";
import { courierShipments } from "@/lib/live/courier-recon";
import { getShopifyPayments } from "@/lib/live/shopify-payments";
import { getBoard } from "@/lib/live/ecom-board";
import { getCustomers } from "@/lib/live/customers";
import { gtechBankTxns, gtechLedgerTotals } from "@/lib/live/bank-recon";
import { loadCampaigns } from "@/lib/live/ecom-campaigns";
import { getEcomSnapshot, getOnlineHours } from "@/lib/live/ecom-report-snapshot";
import { loadReturns } from "@/lib/live/ecom-returns";
import { getSiteHealth } from "@/lib/live/site-health-snapshot";
import { getFinanceInventory } from "@/lib/live/finance-inventory";
import { getFinanceSales } from "@/lib/live/finance-sales";
import { getOpenSales } from "@/lib/live/open-sales";
import { getFinanceToday } from "@/lib/live/finance-today";
import { getOutlet } from "@/lib/live/outlet";
import { getOutletInventoryFeed } from "@/lib/live/outlet-inventory-feed";
import { getOutletReportFeed } from "@/lib/live/outlet-report-feed";
import { getPlanning } from "@/lib/live/planning";
import { getPlanningLists } from "@/lib/live/planning-lists-feed";
import { getMoveFeed } from "@/lib/live/planning-move-feed";
import { getPlanningPlan } from "@/lib/live/planning-plan-feed";
import { getSellThroughFeed } from "@/lib/live/planning-reports-feed";
import { getPoAccuracyFeed } from "@/lib/live/po-accuracy-feed";
import { policyChecks } from "@/lib/live/policies";
import { getProduction } from "@/lib/live/production";
import { getOpenOrdersFeed } from "@/lib/live/open-orders";
import { getProductionCards } from "@/lib/live/production-cards";
import { getFabricStock } from "@/lib/live/production-fabric-stock";
import { getProductionOrders } from "@/lib/live/production-orders";
import { getTrimsStock } from "@/lib/live/production-trims-stock";
import { getPurchaseOrderPack } from "@/lib/live/purchase-orders";
import { getRetailDaily } from "@/lib/live/retail-daily";
import { getRetailMonth } from "@/lib/live/retail-month";
import { getRetailMoves } from "@/lib/live/retail-moves";
import { getRetailPeople } from "@/lib/live/retail-people-feed";
import { getRetailCompare, getRetailPeriod } from "@/lib/live/retail-period";
import { getRedTables } from "@/lib/live/red-november-tables";
import { getRetailSale } from "@/lib/live/retail-sale";
import { getRetailShelf } from "@/lib/live/retail-shelf";
import { getRetailToday } from "@/lib/live/retail-today";
import { getStiClosed } from "@/lib/live/sti-closed-feed";
import { getStockExplorer } from "@/lib/live/stock-explorer-feed";
import { getStockLookup } from "@/lib/live/stock-lookup-feed";
import { getStockPicture } from "@/lib/live/stock-picture-feed";
import { readTerritories } from "@/lib/live/targets-config";
import { getTargetProgress } from "@/lib/live/target-progress";
import { getTransportFeed } from "@/lib/live/transport-moves-feed";
import { getWarehouse } from "@/lib/live/warehouse";
import { getAirRows } from "@/lib/live/warehouse-air";

const job = (name: string, run: () => Promise<unknown>): Job => ({ name, run });

/** The default window a page opens with (no dates picked). Null when there is none to read. */
function customerDefault() {
  const w = customerWindow(readCustomerPeriod(undefined));
  return "from" in w && w.from && w.end ? { from: w.from, end: w.end } : null;
}

function discountDefault() {
  const w = discountWindow(readDiscountPeriod(undefined));
  return "from" in w && w.from && w.end ? { from: w.from, end: w.end } : null;
}

/** The sale board regional managers open: the shops of every territory together (salesViewScope in lib/access-scope.ts). */
async function regionalSale() {
  const covered = new Set(Object.values((await readTerritories()) || {}).flatMap((area) => area?.shops || []));
  const codes = SHOPS.map((s) => s.code).filter((code) => covered.has(code));
  return codes.length ? getRetailSale(codes) : null;
}

export const TIERS: Record<FeedTier, { minAgeMinutes: number; jobs: () => Job[] }> = {
  // Sales of the day: shop boards, retail, finance today. Schedule every 5 minutes in shop hours.
  today: {
    minAgeMinutes: 4,
    // The feeds the Retail page reads come first (the sale board, the period figures, the comparison), so after a deploy
    // the page the shops open is warm before the rest of the tier is.
    jobs: () => [
      job("retail-sale", () => getRetailSale()),
      job("retail-sale-regional", regionalSale),
      ...PERIODS.map((p) => job(`retail-period:${p}`, () => getRetailPeriod(p))),
      job("retail-compare", getRetailCompare),
      job("retail-today", getRetailToday),
      job("bill-hours", () => getBillHours(pktToday())),
      job("online-month", getOnlineMonth),
      job("online-hours", getOnlineHours),
      job("retail-daily", getRetailDaily),
      job("retail-month", getRetailMonth),
      job("target-progress", getTargetProgress),
      job("finance-today", getFinanceToday),
      ...SHOPS.map((s) => job(`outlet:${s.code}`, () => getOutlet(s.code))),
      ...SHOPS.map((s) => job(`outlet-report:${s.code}`, () => getOutletReportFeed(s.code))),
      job("shop-cash", getShopCash),
      job("gl-month", async () => (glConfigured() ? getGlMonth() : null)),
      job("gl-bill-sales", async () => (glConfigured() ? getBillSales() : null)),
    ],
  },
  // Stock and movement. Schedule every 15-30 minutes.
  stock: {
    minAgeMinutes: 12,
    jobs: () => [
      job("warehouse", getWarehouse),
      job("warehouse-air", getAirRows),
      job("stock-lookup", getStockLookup),
      job("stock-picture", getStockPicture),
      job("stock-explorer", getStockExplorer),
      job("transport-moves", getTransportFeed),
      job("sti-closed", getStiClosed),
      job("outlet-inventory", getOutletInventoryFeed),
      job("retail-moves", getRetailMoves),
      job("retail-shelf", () => getRetailShelf()),
      job("red-november-tables", getRedTables),
      job("policy-checks", policyChecks),
      job("warehouse-merges", () => getWarehouseMerges({})),
      job("retail-stock", () => getRetailStock(readStockQuery({}))),
      job("retail-reports", () => getRetailReport(readReportQuery({}))),
      job("retail-customers", async () => {
        const w = customerDefault();
        return w ? getRetailCustomers(w.from, w.end) : null;
      }),
      job("retail-discount", async () => {
        const w = discountDefault();
        return w ? getRetailDiscount(w.from, w.end) : null;
      }),
      job("finance-cash-recon", getCashRecon),
      job("finance-booking-gap", getBookingGap),
      job("audit-start", getAuditStart),
      job("self-audit", getSelfAuditIndex),
      job("gtech-stock-summary", getGtechStockSummary),
      // slow to build cold (~80 s); the page itself refreshes them every few minutes once it is warm
      job("ecom-board", getBoard),
      job("courier-shipments", courierShipments),
      job("shopify-payments", getShopifyPayments),
      // the E-com report: Shopify snapshot, returns (PostEx, Shopify journeys, GTech), Meta campaigns and site health
      job("ecom-report-snapshot", getEcomSnapshot),
      job("ecom-report-returns", loadReturns),
      job("ecom-report-campaigns", loadCampaigns),
      job("ecom-report-site-health", getSiteHealth),
      // Finance > Bank statements opens on this month to date: the GTech bank vouchers and the GL bank totals (25-30 s)
      job("bank-recon", async () => {
        const today = pktToday();
        const from = monthStart(today, 0);
        return Promise.all([gtechBankTxns(from, today), glConfigured() ? gtechLedgerTotals(from, today) : null]);
      }),
    ],
  },
  // Planning, production, purchasing, finance periods. Schedule hourly.
  slow: {
    minAgeMinutes: 50,
    jobs: () => [
      job("planning", getPlanning),
      // housekeeping: activity logs older than ACTIVITY_RETENTION_DAYS (default 90) are deleted
      job("activity-retention", purgeOldActivity),
      // the closed months of this financial year, so the P&L month picker and year view open at once (each read is ~20 s, saved a day)
      ...(glConfigured() ? closedMonths(fyOf(pktToday().slice(0, 7)), pktToday().slice(0, 7)).slice(-6).map((m) => job(`gl-history:${m}`, () => getGlForMonth(m))) : []),
      job("planning-lists", getPlanningLists),
      job("planning-reports", getSellThroughFeed),
      job("planning-move", getMoveFeed),
      job("planning-plan", getPlanningPlan),
      job("production", getProduction),
      job("production-cards", getProductionCards),
      job("open-orders", getOpenOrdersFeed),
      job("production-orders", getProductionOrders),
      job("fabric-stock", () => getFabricStock({})),
      job("trims-stock", () => getTrimsStock({})),
      job("purchase-orders", getPurchaseOrderPack),
      job("po-accuracy", getPoAccuracyFeed),
      job("customers", getCustomers),
      job("retail-people", getRetailPeople),
      job("commission", getCommissionV2),
      job("commission-ledger", getCommissionLedger),
      job("finance-inventory", getFinanceInventory),
      ...PERIOD_KEYS.map((k) => job(`finance-sales:${k}`, () => getFinanceSales(k))),
      job("finance-open-sales", getOpenSales),
      job("finance-giftkarte", getGiftkarte),
      job("contribution-margin", getContributionMargin),
      // the daily Google Ads sheet holds 30 days: its rows are kept here so older days stay known
      job("google-ads-sheet", keepGoogleSheetRows),
      job("addon-reports", getAddonReports),
      job("cat-sales", getCatSales),
      job("discount", getDiscountLive),
      job("creative-shots", getShots),
      job("creative-meta-tree", loadMetaTree),
      job("creative-new-arrivals", loadNewArrivals),
      job("creative-shopify-images", loadShopifyImages),
      job("new-customers", getNewCustomers),
      job("shop-ledger", () => {
        const to = addDays(pktToday(), -1);
        return getShopLedger(addDays(to, -6), to);
      }),
    ],
  },
};

export function isTier(value: string | null): value is FeedTier {
  return value === "today" || value === "stock" || value === "slow";
}
