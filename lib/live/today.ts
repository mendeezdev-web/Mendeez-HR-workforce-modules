// The reads behind Today, the home page. Every one is a feed another page already uses. A feed that fails or takes too long
// comes back as null, and the page says which one is missing while the rest shows.
import { OUTLET_DEMAND_FALLBACK_KEY, TODAY_WAIT_MS } from "@/lib/constants";
import type { CheckLine, TodayBoard, TodayInput } from "@/lib/types";
import { monthUsable } from "@/lib/cron/promote-month";
import { getOnlineHours } from "@/lib/live/ecom-report-snapshot";
import { fallbackFor } from "@/lib/live/fallback-state";
import { getOnlineMonth } from "@/lib/live/online-days";
import { getOutletCash } from "@/lib/live/outlet-cash";
import { loadDemandBook } from "@/lib/live/outlet-demand";
import { getOutletTransfers } from "@/lib/live/outlet-transfers";
import { getRetailOps } from "@/lib/live/retail-ops";
import { getRetailPeriod } from "@/lib/live/retail-period";
import { getBillHours, getShopDays } from "@/lib/live/retail-reports";
import { readWeekdayWeights } from "@/lib/live/retail-sale";
import { getRetailToday } from "@/lib/live/retail-today";
import { readTargetsConfig } from "@/lib/live/targets-config";
import { dueByFor } from "@/lib/photo-walk/defs";
import { addDays, monthStart, pktToday } from "@/lib/services/dates";
import { shopChecklist } from "@/lib/shop-checklist";
import { buildToday } from "@/lib/today-board";

/** The value, or null when the read fails or is not in within the page's time limit (it carries on behind the page). */
export function soon<T>(read: Promise<T>, ms = TODAY_WAIT_MS): Promise<T | null> {
  return Promise.race([
    read.catch((e: unknown) => {
      console.warn("[today]", e instanceof Error ? e.message.slice(0, 160) : "a read failed");
      return null;
    }),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

type TargetsDoc = { months?: Record<string, { approved?: boolean; set_by?: unknown; ecom?: { target?: unknown }; retail?: { stores?: { code?: unknown; target?: unknown }[] } }> };

/** The month's targets from the targets document, only when someone approved or set them. A proposal is not a target. */
export function monthTargets(doc: TargetsDoc | null, month: string): TodayInput["targets"] {
  if (!doc) return { state: "unread" };
  const row = doc.months?.[month];
  if (!row || !monthUsable(row)) return { state: "none" };
  const shops: Record<string, number> = {};
  for (const store of row.retail?.stores || []) if (Number(store?.target) > 0) shops[String(store.code || "")] = Number(store.target);
  return { state: "ok", shops, online: Number(row.ecom?.target) || 0 };
}

/** Today for all shops and online, or for `codes` only (a shop login, a regional manager): then online is left out. */
export async function getTodayBoard(codes?: string[]): Promise<TodayBoard> {
  const today = pktToday();
  const head = !codes;
  const [retail, month, targets, weights, online, onlineHours, bills, days] = await Promise.all([
    soon(getRetailToday()),
    soon(getRetailPeriod("mtd")),
    soon(readTargetsConfig()),
    soon(readWeekdayWeights()),
    head ? soon(getOnlineMonth()) : null,
    head ? soon(getOnlineHours()) : null,
    soon(getBillHours(today)),
    // from the last day of the month before, so the 1st still has a yesterday
    soon(getShopDays(addDays(monthStart(today, 0), -1), today)),
  ]);
  const clock = new Date(Date.now() + 5 * 3600 * 1000);
  return buildToday({
    today,
    now: clock.getUTCHours() + clock.getUTCMinutes() / 60,
    codes: codes ?? null,
    retail,
    month,
    targets: monthTargets(targets as TargetsDoc | null, today.slice(0, 7)),
    weights,
    online,
    onlineHours,
    bills,
    days,
  });
}

/** One shop's checklist. The caller checks that this person may see the shop's records, not only its sales. */
export async function getShopChecklist(code: string): Promise<CheckLine[]> {
  const today = pktToday();
  const [cash, ops, demands, transfers] = await Promise.all([
    soon(getOutletCash(code)),
    soon(getRetailOps(today, today, true)),
    // the book comes back empty with a note when it could not be read: empty would look like "none sent"
    soon(loadDemandBook().then((book) => (fallbackFor(OUTLET_DEMAND_FALLBACK_KEY) ? null : book.rows.filter((row) => row.store_code === code)))),
    // the same for the list in the air: without its time stamp it was not read
    soon(getOutletTransfers(code, { dir: "in" }).then((data) => (data.error || !data.airSaved ? null : data.air))),
  ]);
  return shopChecklist({
    code,
    today,
    hm: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(11, 16),
    cash: !cash || cash.error ? null : { feedTo: cash.feedTo, days: cash.allDays, open: cash.openDays, dsrDays: cash.alert?.dsr.days ?? 0, needsFirstCount: cash.needsGolive },
    tasks: ops?.shops.find((shop) => shop.code === code)?.days.find((day) => day.date === today)?.checks ?? null,
    walkBy: dueByFor(today),
    demands,
    transfers,
  });
}
