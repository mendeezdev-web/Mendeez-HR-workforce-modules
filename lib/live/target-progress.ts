import { gtechBatch } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { readAppConfig } from "@/lib/live/app-config";
import { sqlText } from "@/lib/services/sql";
import { activeMonth, pakistanNow } from "@/lib/cron/promote-month";
import { listRosterMonths } from "@/lib/records/roster";
import { latestSavedBefore } from "@/lib/roster-placement";
import { placeRoster, type RosterShop } from "@/lib/roster-placement";

/**
 * Live target progress - the port of finance-dashboard/tools/refresh_targets.ps1.
 *
 * The `targets` document (app_config) is AUTHORED CONFIG (the month Ata sets, the store roster, the bands). Everything
 * numeric is computed here from SalesBI on the request instead of shipped as target_progress.json.
 *
 * Conventions carried over verbatim:
 *  - NET basis: commission and achievement use net sales (returns deduct), bills/units stay sale-only.
 *  - Gift-card redemptions are not retail sales (Description LIKE 'Sales From GiftKarte%').
 *  - FULL DAYS ONLY: the window stops at today 00:00 and elapsed counts completed days, so a
 *    half-finished day never sags the pace. On the 1st of a month elapsed is 0 and everything
 *    reads 0 rather than inventing a pace from half a morning.
 *  - Returns attach to whoever RANG the return, so a person over RET_FLAG_PCT of gross is flagged
 *    for ASM/finance to eyeball before payout.
 */

const FRESH_MS = 60_000;
const RET_FLAG_PCT = 5.0;

type Month = {
  status?: string;
  label?: string;
  retail?: { total?: number; stores?: { code: string; name: string; target?: number; staff?: { code: string; name?: string; t100?: number }[] }[] };
  ecom?: { target?: number };
};

type Config = {
  months?: Record<string, Month>;
  commission?: { bands?: { min_achievement_pct: number; rate_pct: number }[]; big_bill_bonuses?: { min_bill: number; bonus: number }[] };
};

export type StoreStaff = {
  code: string;
  name: string;
  target: number;
  mtd_here: number;
  mtd_total: number;
  proj_total: number;
  achievement: number;
  rate_pct: number;
  commission_mtd: number;
  bonus_mtd: number;
  big_bills: number;
  payout_mtd: number;
  returns_mtd: number;
  returns_pct: number;
  review_flag: boolean;
  proj_achievement: number;
  proj_rate: number;
  proj_commission: number;
  proj_bonus: number;
  proj_payout: number;
};

export type TargetProgress = {
  generated: string;
  month: string;
  month_label: string;
  days_in_month: number;
  days_elapsed: number;
  pct_month_elapsed: number;
  basis: { from: string; to: string; full_days: number; includes_today: boolean; note: string };
  retail_target: number;
  retail_mtd: number;
  retail_proj: number;
  ecom: { target: number; mtd: number; proj: number; orders_mtd: number; achievement_pct: number | null; basis: string; caveat: string };
  commission: { comm_mtd: number; bonus_mtd: number; payout_mtd: number; payout_proj: number; review_flags: number; review_flag_pct: number };
  stores: {
    code: string;
    name: string;
    target: number;
    mtd: number;
    bills: number;
    units: number;
    proj: number;
    staff: StoreStaff[];
    extras: { code: string; mtd_here: number }[];
  }[];
  note: string;
  active_month: string;
  is_current_month: boolean;
  stale_target_warning?: string;
};

type Raw = Record<string, unknown>;

function text(value: unknown, max = 200) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function int(value: unknown) {
  return Math.round(num(value));
}

function one(value: unknown) {
  return Math.round(num(value) * 10) / 10;
}


/** Karachi clock, anchored to UTC so the stamp is right on any machine (a future stamp reads as fresh forever). */
function pktNow() {
  return new Date(Date.now() + 5 * 3600 * 1000);
}

function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

async function config(): Promise<Config> {
  return (await readAppConfig<Config>("targets")) ?? {};
}

async function rosterFor(month: string): Promise<Record<string, RosterShop> | null> {
  try {
    const months = await listRosterMonths();
    // A month with no saved roster uses the latest earlier saved month, the same rule the roster page shows.
    const key = months[month]?.shops ? month : latestSavedBefore(months, month);
    return key ? ((months[key]?.shops as Record<string, RosterShop> | undefined) ?? null) : null;
  } catch (e) {
    // The board still shows sales with the targets document's staff when the roster cannot be read.
    console.warn("[target-progress] roster read failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

export async function getTargetProgress(): Promise<TargetProgress> {
  return cached("feed:target-progress", FRESH_MS / 1000, build, SERVE_STALE);
}

export async function build(): Promise<TargetProgress> {
  const tgt = await config();
  const months = tgt.months || {};
  const activeKey = activeMonth(months, pakistanNow(new Date()).month);
  if (!activeKey) throw new Error("No active month in the targets setting");
  const mo = months[activeKey];
  const stores = placeRoster(mo.retail?.stores || [], await rosterFor(activeKey));
  const storeCodes = stores.map((s) => s.code).filter(Boolean);

  const bands = [...(tgt.commission?.bands || [])].sort((a, b) => num(b.min_achievement_pct) - num(a.min_achievement_pct));
  const commitRate = (achPct: number) => {
    for (const band of bands) if (achPct >= num(band.min_achievement_pct)) return num(band.rate_pct);
    return 0;
  };
  const slabs = [...(tgt.commission?.big_bill_bonuses || [])].sort((a, b) => num(b.min_bill) - num(a.min_bill));
  const billBonus = (amt: number) => {
    for (const slab of slabs) if (amt >= num(slab.min_bill)) return num(slab.bonus);
    return 0;
  };

  const year = Number(activeKey.slice(0, 4));
  const month = Number(activeKey.slice(5, 7));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month, 1));
  const now = pktNow();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  const elapsed = today >= monthEnd ? daysInMonth : today <= monthStart ? 0 : today.getUTCDate() - 1;
  const dataEnd = today < monthEnd ? today : monthEnd;
  const fmtS = isoDate(monthStart);
  const fmtE = isoDate(dataEnd);
  const inList = storeCodes.length ? `(${storeCodes.map(sqlText).join(",")})` : "('')";
  const exGift = " AND s.BillNo NOT IN (SELECT BillNo FROM tblPosMst WHERE Description LIKE 'Sales From GiftKarte%')";

  const storeSql = `
SELECT s.Location AS loc, CAST(SUM(s.NetSale) AS float) AS net,
  COUNT(DISTINCT CASE WHEN s.NetSale > 0 THEN s.BillNo END) AS bills,
  CAST(SUM(CASE WHEN s.Qty > 0 THEN s.Qty ELSE 0 END) AS float) AS units
FROM SalesBI s
WHERE s.BillDate >= '${fmtS}' AND s.BillDate < '${fmtE}'${exGift}
  AND s.Location IN ${inList}
GROUP BY s.Location`;

  const staffSql = `
SELECT LTRIM(RTRIM(s.SalesPerson)) AS code, s.Location AS loc, CAST(SUM(s.NetSale) AS float) AS net,
  COUNT(DISTINCT CASE WHEN s.NetSale > 0 THEN s.BillNo END) AS bills,
  CAST(SUM(CASE WHEN s.Qty > 0 THEN s.Qty ELSE 0 END) AS float) AS units
FROM SalesBI s
WHERE s.BillDate >= '${fmtS}' AND s.BillDate < '${fmtE}'${exGift}
  AND s.Location IN ${inList}
  AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson)) <> ''
GROUP BY LTRIM(RTRIM(s.SalesPerson)), s.Location`;

  const billSql = `
SELECT s.BillNo AS bill_no, CONVERT(char(10),s.BillDate,126) AS bdate, s.Location AS loc,
  LTRIM(RTRIM(s.SalesPerson)) AS code, sm.Name AS name, CAST(SUM(s.NetSale) AS float) AS bill_net
FROM SalesBI s
LEFT JOIN tblSalesman sm ON LTRIM(RTRIM(s.SalesPerson)) = LTRIM(RTRIM(sm.Code))
WHERE s.BillDate >= '${fmtS}' AND s.BillDate < '${fmtE}'${exGift}
  AND s.Location IN ${inList}
  AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson)) <> ''
GROUP BY s.BillNo, CONVERT(char(10),s.BillDate,126), s.Location, LTRIM(RTRIM(s.SalesPerson)), sm.Name`;

  const ecomSql = `
SELECT CAST(SUM(ISNULL(ItemNetSale,0)) AS float) AS revenue, COUNT(DISTINCT order_id) AS orders_
FROM tbl_oe_orders WHERE BookingDate >= '${fmtS}' AND BookingDate < '${fmtE}'`;

  const sets = await gtechBatch(`${storeSql};\n${staffSql};\n${billSql};\n${ecomSql}`, 200_000);
  const storeRows = (sets[0] || []) as Raw[];
  const staffRows = (sets[1] || []) as Raw[];
  const billRows = (sets[2] || []) as Raw[];
  const ecomRow = ((sets[3] || []) as Raw[])[0] || {};

  const storeMtd = new Map<string, { net: number; bills: number; units: number }>();
  for (const row of storeRows) {
    storeMtd.set(text(row.loc, 40), { net: num(row.net), bills: int(row.bills), units: num(row.units) });
  }

  const staffTotal = new Map<string, number>();
  const staffByLoc = new Map<string, { net: number; bills: number; units: number }>();
  for (const row of staffRows) {
    const code = text(row.code, 40);
    const loc = text(row.loc, 40);
    staffTotal.set(code, (staffTotal.get(code) || 0) + num(row.net));
    staffByLoc.set(`${code}|${loc}`, { net: num(row.net), bills: int(row.bills), units: num(row.units) });
  }

  const bonusByCode = new Map<string, number>();
  const bigBillsByCode = new Map<string, number>();
  const netByCode = new Map<string, number>();
  const nameByCode = new Map<string, string>();
  const grossByCode = new Map<string, number>();
  const retByCode = new Map<string, number>();
  for (const row of billRows) {
    const code = text(row.code, 40);
    const amt = num(row.bill_net);
    const bonus = billBonus(amt);
    const net = (netByCode.get(code) || 0) + amt;
    netByCode.set(code, net);
    if (bonus > 0) {
      bonusByCode.set(code, (bonusByCode.get(code) || 0) + bonus);
      bigBillsByCode.set(code, (bigBillsByCode.get(code) || 0) + 1);
    }
    if (amt > 0) grossByCode.set(code, (grossByCode.get(code) || 0) + amt);
    else retByCode.set(code, (retByCode.get(code) || 0) - amt);
    const gtechName = text(row.name, 80);
    if (gtechName && !nameByCode.has(code)) nameByCode.set(code, gtechName);
  }

  const retPct = (code: string) => {
    const gross = grossByCode.get(code) || 0;
    const ret = retByCode.get(code) || 0;
    return gross > 0 ? one((ret / gross) * 100) : 0;
  };

  const proj = (mtd: number) => (elapsed <= 0 ? 0 : Math.round((mtd / elapsed) * daysInMonth));

  const outStores: TargetProgress["stores"] = [];
  for (const store of stores) {
    const mtd = storeMtd.get(store.code) || { net: 0, bills: 0, units: 0 };
    const outStaff: StoreStaff[] = [];
    for (const person of store.staff || []) {
      const here = person.code ? staffByLoc.get(`${person.code}|${store.code}`)?.net || 0 : 0;
      const total = person.code ? staffTotal.get(person.code) || 0 : 0;
      const projTotal = proj(total);
      const targetAmt = num(person.t100);
      const ach = targetAmt > 0 ? (total / targetAmt) * 100 : 0;
      const projAch = targetAmt > 0 ? (projTotal / targetAmt) * 100 : 0;
      const rate = commitRate(ach);
      const projRate = commitRate(projAch);
      const commission = (rate / 100) * total;
      const projCommission = (projRate / 100) * projTotal;
      const bonus = person.code ? bonusByCode.get(person.code) || 0 : 0;
      const bigBills = person.code ? bigBillsByCode.get(person.code) || 0 : 0;
      const projBonus = elapsed > 0 ? (bonus / elapsed) * daysInMonth : 0;
      const returns = person.code ? retByCode.get(person.code) || 0 : 0;
      const returnsPct = person.code ? retPct(person.code) : 0;
      const displayName = person.name || (person.code ? nameByCode.get(person.code) : "") || person.code;
      outStaff.push({
        code: person.code,
        name: displayName,
        target: Math.round(targetAmt),
        mtd_here: Math.round(here),
        mtd_total: Math.round(total),
        proj_total: Math.round(projTotal),
        achievement: one(ach),
        rate_pct: rate,
        commission_mtd: Math.round(commission),
        bonus_mtd: Math.round(bonus),
        big_bills: bigBills,
        payout_mtd: Math.round(commission + bonus),
        returns_mtd: Math.round(returns),
        returns_pct: returnsPct,
        review_flag: returnsPct > RET_FLAG_PCT,
        proj_achievement: one(projAch),
        proj_rate: projRate,
        proj_commission: Math.round(projCommission),
        proj_bonus: Math.round(projBonus),
        proj_payout: Math.round(projCommission + projBonus),
      });
    }
    const roster = new Set((store.staff || []).map((p) => p.code));
    const extras = staffRows
      .filter((row) => text(row.loc, 40) === store.code && !roster.has(text(row.code, 40)))
      .map((row) => ({ code: text(row.code, 40), mtd_here: Math.round(num(row.net)) }));
    outStores.push({
      code: store.code,
      name: store.name,
      target: num(store.target),
      mtd: Math.round(mtd.net),
      bills: mtd.bills,
      units: Math.round(mtd.units),
      proj: proj(mtd.net),
      staff: outStaff,
      extras,
    });
  }

  let netMtd = 0;
  let netProj = 0;
  let commMtd = 0;
  let bonusMtd = 0;
  let payoutProj = 0;
  for (const store of outStores) {
    netMtd += store.mtd;
    netProj += store.proj;
    for (const person of store.staff) {
      commMtd += person.commission_mtd;
      bonusMtd += person.bonus_mtd;
      payoutProj += person.proj_payout;
    }
  }
  let reviewFlags = 0;
  for (const code of grossByCode.keys()) if (retPct(code) > RET_FLAG_PCT) reviewFlags += 1;

  const ecomTarget = num(mo.ecom?.target);
  const ecomMtd = Math.round(num(ecomRow.revenue));
  const ecomOrders = int(ecomRow.orders_);
  const ecomProj = elapsed > 0 ? Math.round((ecomMtd / elapsed) * daysInMonth) : 0;
  const ecomAch = ecomTarget > 0 ? Math.round((ecomMtd / ecomTarget) * 1000) / 10 : null;

  const stamp = pktNow();
  const generated = `${isoDate(stamp)} ${stamp.toISOString().slice(11, 16)}`;
  const currentMonth = isoDate(stamp).slice(0, 7);

  const result: TargetProgress = {
    generated,
    month: activeKey,
    month_label: text(mo.label, 30),
    days_in_month: daysInMonth,
    days_elapsed: elapsed,
    pct_month_elapsed: one((elapsed / daysInMonth) * 100),
    basis: {
      from: fmtS,
      to: elapsed <= 0 ? fmtS : isoDate(new Date(dataEnd.getTime() - 86400000)),
      full_days: elapsed,
      includes_today: false,
      note: "All sales, pace, projections and commission on this tab cover full days only - through end of yesterday.",
    },
    retail_target: num(mo.retail?.total),
    retail_mtd: netMtd,
    retail_proj: netProj,
    ecom: {
      target: ecomTarget,
      mtd: ecomMtd,
      proj: ecomProj,
      orders_mtd: ecomOrders,
      achievement_pct: ecomAch,
      basis: "NET of discount (tbl_oe_orders ItemNetSale), orders PLACED, completed days only - today excluded like retail.",
      caveat:
        "Returns and cancellations are NOT deducted: no delivery outcome is recorded per order and most orders are COD, so this is booked-and-paid-net-of-discount, not collected cash.",
    },
    commission: {
      comm_mtd: commMtd,
      bonus_mtd: bonusMtd,
      payout_mtd: commMtd + bonusMtd,
      payout_proj: payoutProj,
      review_flags: reviewFlags,
      review_flag_pct: RET_FLAG_PCT,
    },
    stores: outStores,
    note:
      "MTD actuals for the active target month, per store + per salesperson, from SalesBI. Sales are NET of returns: each person's net = their sale bills minus return bills rung under their code; commission rate + achievement band are computed on this net. returns_pct above the flag means ASM/finance eyeball it before payout. proj = linear projection over FULL days through end of yesterday - today is excluded entirely. mtd_here = staff net rung AT this store; mtd_total = that person across all stores.",
    active_month: activeKey,
    is_current_month: activeKey === currentMonth,
  };
  if (!result.is_current_month) {
    result.stale_target_warning = `Targets shown are for ${activeKey}, but it is now ${currentMonth}. Nobody has set targets for ${currentMonth}, so achievement and commission below are ${activeKey}'s - not this month's.`;
  }
  return result;
}
