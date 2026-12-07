// Gathers the projection engine's inputs from the live feeds and app_config. Server-only. Any feed that cannot be read
// becomes null (the engine handles that: no stock check, no current-month figure), except the retail feed, which the
// projection cannot run without.
import { readAppConfig } from "@/lib/live/app-config";
import { getEcomDaily } from "@/lib/live/ecom-report-snapshot";
import { getOutletInventoryFeed } from "@/lib/live/outlet-inventory-feed";
import { getRetailDailyWindow } from "@/lib/live/retail-daily";
import { getTargetProgress } from "@/lib/live/target-progress";
import type { ProjectionInput, ProjectionLog, Scenario } from "@/lib/projection/engine";

// From April 2025 to today: the 2025 Eid windows, plus 12 complete months and the 364-day look-back. 660 days covers it.
const RETAIL_DAYS = 660;

const EMPTY_LOG: ProjectionLog = {
  note: "Frozen recommendations, one per month, written on the first run on or after the 15th of the previous month. Never edited by hand.",
  snapshots: {},
};

type TargetsDoc = { store_map?: Record<string, string>; months?: ProjectionInput["targetMonths"] };

export async function gatherProjectionInput(generated: string): Promise<ProjectionInput> {
  // Every input is read at the same time: they are independent, and one after another they added up to over a minute
  // when cold. Each keeps its own fallback; only the retail feed may fail the whole projection.
  const stockP = getOutletInventoryFeed()
    .then((feed): ProjectionInput["stock"] => {
      const items: Record<string, { oh: number; price: number | null; stage: string }[]> = {};
      for (const [code, rows] of Object.entries(feed.items)) {
        items[code] = rows.map((r) => ({ oh: r.oh, price: r.price, stage: r.stage }));
      }
      return { generated: feed.generated, items };
    })
    .catch(() => null);
  const ecomP = getEcomDaily()
    .then((snap): ProjectionInput["ecomDaily"] => (snap ? snap.daily.map((r) => ({ d: r.d, revenue: r.revenue })) : []))
    .catch(() => []);
  const progressP = getTargetProgress()
    .then((tp): ProjectionInput["progress"] => ({ month: tp.month, days_elapsed: tp.days_elapsed, ecom: { mtd: tp.ecom.mtd } }))
    .catch(() => null);

  const [targetsDoc, retail, stock, ecomDaily, progress, scenarioDoc, ecomHistory, logDoc] = await Promise.all([
    readAppConfig<TargetsDoc>("targets"),
    getRetailDailyWindow(RETAIL_DAYS),
    stockP,
    ecomP,
    progressP,
    readAppConfig<{ active?: Scenario[] }>("projection_scenarios"),
    readAppConfig<{ months?: { month: string; booked: number; partial?: string }[] }>("ecom_monthly_history"),
    readAppConfig<ProjectionLog>("projection_log"),
  ]);
  const targets = targetsDoc ?? {};
  const scenarios = scenarioDoc?.active ?? [];
  const log = logDoc ?? EMPTY_LOG;

  return {
    asOf: retail.max_date,
    generated,
    storeMap: targets.store_map ?? {},
    targetMonths: targets.months ?? {},
    shopDay: retail.shop_day.map((r) => ({ d: r.d, loc: r.loc, s: r.s, ret: r.ret, u: r.u, rtu: r.rtu })),
    stock,
    ecomDaily,
    // The monthly booked history from before the GTech daily feed (app_config ecom_monthly_history, imported from the old
    // data file). A partial month is passed through and the engine skips it.
    ecomMonthly: ecomHistory?.months
      ? ecomHistory.months.map((m) => ({ month: m.month, booked: m.booked, partial: !!m.partial }))
      : null,
    progress,
    scenarios,
    log,
  };
}
