// Reads both halves of the tie-out: this app's live feeds for the 12 checks, and the old dashboard's saved files for the
// day-by-day comparison. Also reads and writes the stored comparisons. Server-only. The old repository is only ever read.
import { cache as perRequest } from "react";
import { OLD_DASHBOARD_READ_KEY, TIEOUT_LINES_TABLE, TIEOUT_PAGE_DAYS } from "@/lib/constants";
import type { OldNewSide, TieReport, TieoutLine, TieoutLineNew } from "@/lib/types";
import { DbError, dbInsertIgnore, dbSelect } from "@/lib/api/db";
import { newAll, newOnline, newShops, oldAll, oldOnline, oldShops, type Group, type OldEcomSummary, type OldFinanceDaily, type OldRetailDaily } from "@/lib/finance/old-new";
import { addDays, pktToday } from "@/lib/finance/periods";
import { runChecks, type TieInputs } from "@/lib/finance/tie-out";
import { getCommissionV2 } from "@/lib/live/commission-feed";
import { getGiftkarte } from "@/lib/live/finance-giftkarte";
import { getFinanceSales } from "@/lib/live/finance-sales";
import { getFinanceToday } from "@/lib/live/finance-today";
import { oldJson } from "@/lib/live/old-dashboard";
import { getDailySalesFeed } from "@/lib/live/planning-reports-feed";
import { getRetailDaily } from "@/lib/live/retail-daily";
import { getShopCash } from "@/lib/live/shop-cash-feed";
import { getTargetProgress } from "@/lib/live/target-progress";

const settle = <T,>(p: Promise<T>) => p.then((v) => v as T | null, () => null);

/** The feeds of the 12 checks, exactly as their own screens read them. One that fails is null and skips its checks. */
export async function loadTieInputs(): Promise<TieInputs> {
  const [today, planning, retail, till, targets, commission, salesDay, salesMonth, gift] = await Promise.all([
    settle(getFinanceToday()),
    settle(getDailySalesFeed()),
    settle(getRetailDaily()),
    settle(getShopCash()),
    settle(getTargetProgress()),
    settle(getCommissionV2()),
    settle(getFinanceSales("yesterday")),
    // on the 1st the month up to yesterday is the whole of last month
    settle(getFinanceSales(pktToday().endsWith("-01") ? "lm" : "mtd")),
    settle(getGiftkarte()),
  ]);
  return { today, planning, retail, till, targets, commission, salesDay, salesMonth, gift };
}

/** The 12 checks for a page. The strip and the detail on one page share one read. */
export const loadTieReport: () => Promise<TieReport> = perRequest(async () => runChecks(await loadTieInputs(), pktToday()));

/** The key that reads the old dashboard: its own read-only one, or until there is one the key the import screens use. */
const oldReadKey = () => (process.env[OLD_DASHBOARD_READ_KEY]?.trim() ? OLD_DASHBOARD_READ_KEY : "GITHUB_PAT");

/** What is still missing before the old dashboard's files can be read; empty when it is set up. */
export function oldReadMissing(): string[] {
  return [oldReadKey(), "GITHUB_REPO"].filter((k) => !process.env[k]?.trim());
}

async function oldSide<T>(file: string, shape: (j: T) => OldNewSide): Promise<{ side: OldNewSide; json: T | null }> {
  try {
    const json = await oldJson<T>(`data/${file}`, oldReadKey());
    return json ? { side: shape(json), json } : { side: { why: `${file} is not there, or the key cannot open the repository.` }, json: null };
  } catch (e) {
    return { side: { why: e instanceof Error ? e.message : `${file} could not be read.` }, json: null };
  }
}

/** Both sides of the daily comparison: the old dashboard's files, and the feeds this app shows today. */
export async function loadOldNew(now: TieInputs): Promise<{ sides: Record<Group, { old: OldNewSide; now: OldNewSide }>; names: Record<string, string> }> {
  const [shops, online, all] = await Promise.all([
    oldSide<OldRetailDaily>("retail_daily.json", oldShops),
    oldSide<OldEcomSummary>("ecom_summary.json", oldOnline),
    oldSide<OldFinanceDaily>("finance_daily.json", oldAll),
  ]);
  const unread: OldNewSide = { why: "GTech did not answer." };
  return {
    sides: {
      shops: { old: shops.side, now: now.retail ? newShops(now.retail) : unread },
      online: { old: online.side, now: now.today ? newOnline(now.today) : unread },
      all: { old: all.side, now: now.today ? newAll(now.today) : unread },
    },
    names: shops.json?.loc_names ?? {},
  };
}

/** True when supabase/migrations/0031_tie_out.sql has not been run yet. */
export const tieoutMissing = (e: unknown) => e instanceof DbError && /\(404\)|PGRST20[025]|42P01|does not exist/.test(e.message);

const WITH_REASONS = "select=*,reasons:app_tieout_reasons(id,reason,by_name,by_email,at)";

/** Stored comparisons with their reasons, oldest reason first. Throws when they cannot be read. */
export async function readTieoutLines(filter: string): Promise<TieoutLine[]> {
  const rows = await dbSelect<TieoutLine>(TIEOUT_LINES_TABLE, `${WITH_REASONS}&${filter}&order=id`);
  return rows.map((l) => ({ ...l, reasons: [...l.reasons].sort((a, b) => a.id - b.id) }));
}

export const recentTieoutLines = () => readTieoutLines(`day=gte.${addDays(pktToday(), -TIEOUT_PAGE_DAYS)}`);

/** Adds what a comparison found. A finding that is already stored is left alone, so running twice adds nothing. */
export const storeTieoutLines = (lines: TieoutLineNew[]) => dbInsertIgnore<{ id: number }>(TIEOUT_LINES_TABLE, lines, "line_key");
