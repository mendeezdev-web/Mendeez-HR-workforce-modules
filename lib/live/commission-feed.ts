import { rewardNeedsNumber } from "@/lib/shop-cash-rules";
import { FRESH_MS_5_MIN, NAME_PLACEHOLDERS, REWARD_NUMBER_FROM, RM_PAY_KEY, SERVE_STALE } from "@/lib/constants";
import type { BountyLedgerRow, CommissionBountyRules, CommissionFeed, CommissionFeedBill, CommissionFeedModel, CommissionFeedPack, CommissionManager, CommissionStaff, Meta, Purchase, RawRecord, RmPayDoc, Seller, TillLedgerRow, V2 } from "@/lib/types";
import { getPool, gtechBatch } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";
import { readAppConfig } from "@/lib/live/app-config";
import { rmTierPcts } from "@/lib/rm-pay";
import { clearFallback, markFallback } from "@/lib/live/fallback-state";
import { getRetailPeople } from "@/lib/live/retail-people-feed";
import { readTargetsConfig } from "@/lib/live/targets-config";
import { listRosterMonths } from "@/lib/records/roster";
import { sqlText } from "@/lib/services/sql";
import { monthUsable, payMonth, pakistanNow } from "@/lib/cron/promote-month";
import { splitTarget } from "@/lib/month-targets";
import { latestSavedBefore } from "@/lib/roster-placement";

/**
 * Commission v2 - the port of finance-dashboard/tools/refresh_commission_v2.ps1, which wrote
 * data/commission_v2.json (+ commission_ledger.json and bills_recent.json).
 *
 * The reward model (effective Sep 2026), carried over unchanged:
 *  - head-office ladder: a flat amount by achievement rung (the targets document's commission_v2.base_tiers). Nothing
 *    below the first rung, nothing above the top rung; the accelerator is retired (rate 0).
 *  - till cash: an instant per-BILL cash reward paid from the shop's petty cash, on the PURCHASE (several
 *    bills of one customer rung within 10 minutes are one purchase), never on an on-account portion.
 *  - old-stock bounty: a % of the net sales of listed aged designs, paid only while the bounty_plan app_config
 *    row says paying=true, on sales from effective_from to effective_to.
 *  - managers: size-banded on THEIR SHOP's achievement, with no personal target.
 *  - regional sales managers (from 2026-11): territory = the sum of its shops, plus a shop gate.
 *
 * The tier is computed on the RAW achievement; the stored `achievement` is floored to 1 dp so a screen can
 * never round up and imply a rung the person was not paid.
 */

/**
 * Kept here, not in lib/constants.ts, and never sent to a screen: a shop that knows the window can split or time bills
 * around it.
 */
const PURCHASE_WINDOW_MIN = 10;

/* ---------------------------------------------------------------- helpers */

function text(value: unknown) {
  return String(value ?? "").trim();
}

function n(value: unknown) {
  const x = Number(value);
  return Number.isFinite(x) ? x : 0;
}

function money(value: unknown) {
  return Math.round(n(value));
}

function floor1(value: number) {
  return Math.floor(value * 10) / 10;
}

function pktNow() {
  const stamp = new Date(Date.now() + 5 * 3600 * 1000);
  return { iso: stamp.toISOString().slice(0, 10), stamp: stamp.toISOString().slice(0, 16).replace("T", " ") };
}

function asDate(value: unknown): Date {
  if (value instanceof Date) return value;
  const date = new Date(String(value ?? ""));
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
}

function isoDay(value: Date) {
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
}

function minutes(a: Date, b: Date) {
  return (a.getTime() - b.getTime()) / 60000;
}

function realName(value: string) {
  const name = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (!name || NAME_PLACEHOLDERS.has(name)) return "";
  return /\p{L}{2,}/u.test(name) ? name : "";
}

function validPhone(value: string) {
  return /^03\d{9}$/.test(value);
}

/* ------------------------------------------------------------------ model */

/** The first day of the month before `today` (YYYY-MM-DD): where the till-reward bill lookup starts. */
export function billWindowStart(today: string) {
  return new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1)).toISOString().slice(0, 10);
}

function modelOf(v2: V2, month: string): CommissionFeedModel {
  let base = v2.base_tiers || [];
  let slabs = v2.cash_reward?.slabs || [];
  let bands = v2.manager?.size_bands || [];
  const arch = v2.archive?.[month];
  if (arch) {
    if (arch.base_tiers) base = arch.base_tiers as typeof base;
    if (arch.cash_slabs) slabs = arch.cash_slabs as typeof slabs;
    if (arch.manager_size_bands) bands = arch.manager_size_bands as typeof bands;
  }
  // Every lookup below takes the first rung the figure reaches, so the rungs are put highest first here. The pay then
  // does not depend on the order someone typed them in the targets document.
  const highFirst = <T extends { min: number }>(rows: T[]) => rows.sort((a, b) => b.min - a.min);
  return {
    base: highFirst(base.map((tier) => ({ min: n(tier.min_achievement_pct), amount: n(tier.amount) }))),
    accelRate: n(v2.accelerator?.rate_pct) / 100,
    slabs: highFirst(slabs.map((slab) => ({ min: n(slab.min_bill), bonus: n(slab.bonus) }))),
    bands: highFirst(
      bands.map((band) => ({
        band: text(band.band),
        min: n(band.min_target),
        tiers: highFirst((band.tiers || []).map((tier) => ({ min: n(tier.min_achievement_pct), amount: n(tier.amount) }))),
      })),
    ),
  };
}

function baseTier(model: CommissionFeedModel, achievement: number) {
  for (const tier of model.base) if (achievement >= tier.min) return tier.amount;
  return 0;
}

function accelerate(model: CommissionFeedModel, net: number, target: number) {
  return target > 0 && net > target ? Math.round(model.accelRate * (net - target)) : 0;
}

function paidBase(row: { net: number; onacct: number }) {
  return Math.max(0, row.net - row.onacct);
}

function cashReward(model: CommissionFeedModel, amount: number) {
  for (const slab of model.slabs) if (amount >= slab.min) return slab.bonus;
  return 0;
}

/** The till reward a purchase earns: the slab's, or nothing when a bill has no customer number (rewardNeedsNumber). */
function purchaseReward(model: CommissionFeedModel, purchase: Purchase) {
  return rewardNeedsNumber(purchase.d, purchase.bills.map((bill) => bill.phone)) ? 0 : cashReward(model, paidBase(purchase));
}

function mgrBand(model: CommissionFeedModel, shopTarget: number) {
  for (const band of model.bands) if (shopTarget >= band.min) return band;
  return model.bands[model.bands.length - 1];
}

function mgrPay(model: CommissionFeedModel, shopAch: number, shopTarget: number) {
  const band = mgrBand(model, shopTarget);
  if (!band) return 0;
  for (const tier of band.tiers) if (shopAch >= tier.min) return tier.amount;
  return 0;
}

/** one reward divided over the salespeople on a purchase: whole rupees, largest remainder, sums to the reward */
function sellerShares(purchase: Purchase, reward: number) {
  const out: { code: string; name: string; net: number; pct: number; rs: number }[] = [];
  if (!purchase.sellers.length) return out;
  const rw = Math.max(0, reward);
  const total = purchase.sellers.reduce((sum, seller) => sum + Math.max(0, seller.net), 0);
  const rows = purchase.sellers.map((seller) => {
    const share = total > 0 ? Math.max(0, seller.net) / total : 1 / purchase.sellers.length;
    const raw = rw * share;
    const fl = Math.floor(raw);
    return { seller, share, fl, rem: raw - fl };
  });
  let left = Math.round(rw - rows.reduce((sum, row) => sum + row.fl, 0));
  for (const row of [...rows].sort((a, b) => b.rem - a.rem)) {
    if (left <= 0) break;
    row.fl += 1;
    left -= 1;
  }
  for (const row of rows) {
    out.push({ code: row.seller.code, name: row.seller.name, net: Math.round(row.seller.net), pct: Math.round(100 * row.share), rs: row.fl });
  }
  return out;
}

/* ------------------------------------------------------------- purchases */

function buildPurchases(model: CommissionFeedModel, rows: RawRecord[], meta: Map<string, Meta>) {
  // a mobile number typed against 3+ different names at one shop in the window is a placeholder
  const phoneNames = new Map<string, Set<string>>();
  for (const row of rows) {
    const found = meta.get(text(row.bill));
    if (!found) continue;
    if (!validPhone(found.phone)) continue;
    const key = `${found.loc}|${found.phone}`;
    const set = phoneNames.get(key) || new Set<string>();
    set.add(found.cust.toLowerCase().replace(/\s+/g, " "));
    phoneNames.set(key, set);
  }

  const bills = new Map<string, CommissionFeedBill>();
  const order: string[] = [];
  for (const row of rows) {
    const no = text(row.bill);
    const found = meta.get(no);
    const loc = text(row.loc);
    const code = text(row.code);
    if (found && found.is_return === "True") continue; // return bills earn nothing and must not dilute a purchase
    let bill = bills.get(no);
    if (!bill) {
      const cust = found ? found.cust.toLowerCase().replace(/\s+/g, " ") : "";
      const phoneRaw = found ? found.phone : "";
      const shared = phoneNames.get(`${loc}|${phoneRaw}`);
      const phone = validPhone(phoneRaw) && shared && shared.size < 3 ? phoneRaw : "";
      const et = found ? found.et : asDate(row.dt);
      bill = {
        no,
        loc,
        d: found ? found.d : isoDay(asDate(row.dt)),
        cust,
        nm: realName(cust),
        custRaw: found ? found.cust : "",
        phone,
        code,
        name: text(row.name) || code,
        et,
        net: 0,
        cash: found ? found.cash : 0,
        card: found ? found.card : 0,
        redeem: found ? found.redeem : 0,
        onacct: found ? found.onacct : 0,
        items: 0,
        free: 0,
        sellers: [],
      };
      bills.set(no, bill);
      order.push(no);
    }
    bill.net += n(row.bill_net);
    bill.items += n(row.items);
    bill.free += n(row.free_items);
    bill.sellers.push({ code, name: text(row.name) || code, net: n(row.bill_net) });
  }

  // one list per shop-day, ANY salesperson; the bill's primary seller is its biggest share
  const groups = new Map<string, CommissionFeedBill[]>();
  for (const no of order) {
    const bill = bills.get(no)!;
    let top: Seller | null = null;
    for (const seller of bill.sellers) if (!top || seller.net > top.net) top = seller;
    if (top) {
      bill.code = top.code;
      bill.name = top.name;
    }
    const key = `${bill.loc}|${bill.d}`;
    const list = groups.get(key) || [];
    list.push(bill);
    groups.set(key, list);
  }

  const purchases: Purchase[] = [];
  for (const list of groups.values()) {
    const sorted = [...list].sort((a, b) => a.et.getTime() - b.et.getTime() || a.no.localeCompare(b.no));
    const open: Purchase[] = [];
    for (const bill of sorted) {
      let hit: Purchase | null = null;
      for (const current of open) {
        // TIMING first: a bill joins only when rung within the window of the purchase's FIRST bill
        if (minutes(bill.et, current.first_et) > PURCHASE_WINDOW_MIN) continue;
        // ...and never across two different customers: a second valid number, or a second real name without the same number
        const samePhone = bill.phone !== "" && current.phones.has(bill.phone);
        const phoneClash = bill.phone !== "" && current.phones.size > 0 && !samePhone;
        const nameClash = bill.nm !== "" && current.names.size > 0 && !current.names.has(bill.nm) && !samePhone;
        if (phoneClash || nameClash) continue;
        // time-only merges (no shared number, no shared real name) need the SAME salesperson
        const sameName = bill.nm !== "" && current.names.has(bill.nm);
        if (!samePhone && !sameName && bill.code !== current.code) continue;
        // ...and, from REWARD_NUMBER_FROM, a bill without a customer number is not taken for the customer of a bill that
        // has one (user, 31 Dec 2026): it would cost that customer's purchase its reward. Earlier days keep the old rule.
        if (!samePhone && !sameName && bill.d >= REWARD_NUMBER_FROM && (bill.phone !== "") !== (current.phones.size > 0)) continue;
        hit = current;
        hit.match = samePhone ? "time+phone" : sameName ? "time+name" : "time";
        break;
      }
      if (hit) {
        hit.bills.push(bill);
        mergeSellers(hit, bill);
        if (bill.nm !== "") hit.names.add(bill.nm);
        if (bill.phone !== "") hit.phones.add(bill.phone);
        hit.net += bill.net;
        hit.cash += bill.cash;
        hit.card += bill.card;
        hit.redeem += bill.redeem;
        hit.onacct += bill.onacct;
        hit.last_et = bill.et;
        if (hit.phone === "" && bill.phone !== "") hit.phone = bill.phone;
      } else {
        const purchase: Purchase = {
          loc: bill.loc,
          d: bill.d,
          cust: bill.custRaw,
          phone: bill.phone,
          match: "",
          code: bill.code,
          name: bill.name,
          first_et: bill.et,
          last_et: bill.et,
          net: bill.net,
          cash: bill.cash,
          card: bill.card,
          redeem: bill.redeem,
          onacct: bill.onacct,
          bills: [bill],
          names: new Set<string>(),
          phones: new Set<string>(),
          sellers: [],
          flags: [],
          max_gap_min: 0,
          shared: false,
        };
        mergeSellers(purchase, bill);
        if (bill.nm !== "") purchase.names.add(bill.nm);
        if (bill.phone !== "") purchase.phones.add(bill.phone);
        open.push(purchase);
        purchases.push(purchase);
      }
    }
  }

  // review flags - combine every same-customer bill of the day, never reject, and say why it looks odd
  for (const purchase of purchases) {
    let top: Seller | null = null;
    for (const seller of purchase.sellers) if (!top || seller.net > top.net) top = seller;
    if (top) {
      purchase.code = top.code;
      purchase.name = top.name;
    }
    purchase.shared = purchase.sellers.length > 1;

    const flags: string[] = [];
    const list = [...purchase.bills].sort((a, b) => a.et.getTime() - b.et.getTime());
    let maxGap = 0;
    if (list.length > 1) {
      for (let i = 1; i < list.length; i++) {
        const gap = Math.round(minutes(list[i].et, list[i - 1].et));
        if (gap > maxGap) maxGap = gap;
      }
      if (maxGap > PURCHASE_WINDOW_MIN) flags.push(`bills ${maxGap} min apart`);
      if (list.length >= 4) flags.push(`${list.length} bills`);
      if (purchase.names.size > 1) flags.push("names differ on the same number: " + [...purchase.names].slice(0, 3).join(" / "));
      if (purchase.phones.size > 1) flags.push("two mobile numbers: " + [...purchase.phones].slice(0, 2).join(" / "));
      const noFree = list.filter((bill) => bill.items >= 1 && bill.free < 1).map((bill) => bill.no);
      if (noFree.length === list.length) flags.push("no free item on any bill (no Buy-2-Get-1 reason to split)");
      else if (noFree.length > 0) flags.push("no free item on " + noFree.join(", "));
      const sellersOnBills = [...new Set(list.map((bill) => bill.code))];
      if (sellersOnBills.length > 1) flags.push("different salespeople on the bills");
      if (purchase.names.size === 0 && purchase.phones.size === 0) flags.push("no customer name or number on any bill");
    }
    if (purchaseReward(model, purchase) >= 2000) flags.push("reward Rs 2,000 or more - check the receipts");
    if (purchase.sellers.length > 1) {
      const parts = [...purchase.sellers]
        .sort((a, b) => b.net - a.net)
        .map((seller) => `${seller.name} ${Math.round((100 * Math.max(0, seller.net)) / Math.max(1, purchase.net))}%`);
      flags.push("shared bill: " + parts.join(" / ") + " - one reward, divided in proportion");
    }
    purchase.flags = flags;
    purchase.max_gap_min = maxGap;
  }
  return purchases;
}

function mergeSellers(purchase: Purchase, bill: CommissionFeedBill) {
  for (const seller of bill.sellers) {
    const found = purchase.sellers.find((row) => row.code === seller.code);
    if (found) found.net += seller.net;
    else purchase.sellers.push({ code: seller.code, name: seller.name, net: seller.net });
  }
}

/** same-customer bills left apart by timing where combining would have paid more */
function findNotCombined(model: CommissionFeedModel, purchases: Purchase[]) {
  const byKey = new Map<string, Purchase[]>();
  for (const purchase of purchases) {
    const keys: string[] = [];
    for (const phone of purchase.phones) keys.push(`${purchase.loc}|${purchase.d}|p:${phone}`);
    for (const name of purchase.names) keys.push(`${purchase.loc}|${purchase.d}|n:${name}`);
    for (const key of keys) {
      const list = byKey.get(key) || [];
      if (!list.includes(purchase)) list.push(purchase);
      byKey.set(key, list);
    }
  }
  const out: { loc: string; d: string; key: string; cust: string; bills: { no: string; t: string; net: number }[]; net: number; would_reward: number; now_reward: number; gap_min: number }[] = [];
  const seen = new Set<string>();
  for (const [key, list] of byKey) {
    const group = [...list].sort((a, b) => a.first_et.getTime() - b.first_et.getTime());
    if (group.length < 2) continue;
    const signature = group.flatMap((purchase) => purchase.bills.map((bill) => bill.no)).sort().join(",");
    if (seen.has(signature)) continue; // the same bills reached by the phone key and the name key = one group
    seen.add(signature);
    let net = 0;
    let onacct = 0;
    let now = 0;
    let cust = "";
    const bills: { no: string; t: string; net: number }[] = [];
    const times: Date[] = [];
    for (const purchase of group) {
      net += purchase.net;
      onacct += purchase.onacct;
      now += purchaseReward(model, purchase);
      if (cust === "" && purchase.cust !== "") cust = purchase.cust;
      for (const bill of [...purchase.bills].sort((a, b) => a.et.getTime() - b.et.getTime())) {
        bills.push({ no: bill.no, t: `${String(bill.et.getUTCHours()).padStart(2, "0")}:${String(bill.et.getUTCMinutes()).padStart(2, "0")}`, net: Math.round(bill.net) });
        times.push(bill.et);
      }
    }
    const numbers = group.flatMap((purchase) => purchase.bills.map((bill) => bill.phone));
    const would = rewardNeedsNumber(group[0].d, numbers) ? 0 : cashReward(model, Math.max(0, net - onacct));
    if (would <= now) continue;
    const sorted = [...times].sort((a, b) => a.getTime() - b.getTime());
    let gap = 0;
    for (let i = 1; i < sorted.length; i++) {
      const each = Math.round(minutes(sorted[i], sorted[i - 1]));
      if (each > gap) gap = each;
    }
    out.push({ loc: group[0].loc, d: group[0].d, key: key.includes("|p:") ? "phone" : "name", cust, bills, net: Math.round(net), would_reward: would, now_reward: now, gap_min: gap });
  }
  return out;
}

/* ----------------------------------------------------------------- build */

/**
 * The pay feed of the active month, or with `replay` (YYYY-MM) of one finished month: that month's targets, roster
 * placements and archived rates, every one of its days, nothing after it. The replay is what a month close stores.
 */
async function build(replay?: string): Promise<CommissionFeedPack> {
  const targets = (await readTargetsConfig()) || {};
  const v2 = (targets.commission_v2 || {}) as V2;
  const months = (targets.months || {}) as Record<string, RawRecord>;
  if (replay && !monthUsable(months[replay])) throw new Error(`The targets of ${replay} are not approved, so it has no pay`);
  const paid = replay ? { month: replay, row: months[replay], pending: false } : payMonth(months, pakistanNow(new Date()).month);
  if (!paid) throw new Error("No approved month in the targets setting");
  const activeKey = paid.month;
  const monthRow = paid.row;
  const retail = (monthRow.retail || {}) as { stores?: RawRecord[] };
  const stores = Array.isArray(retail.stores) ? retail.stores : [];
  const storeCodes = stores.map((store) => text(store.code)).filter(Boolean);
  const model = modelOf(v2, activeKey);

  // month bounds - full days only, through end of yesterday. A replay stands on the day after the month's last day,
  // so every day of the month is a full day and nothing later is read.
  const [year, monthNo] = activeKey.split("-").map(Number);
  const today = replay ? isoDay(new Date(Date.UTC(year, monthNo, 1))) : pktNow().iso;
  const daysInMonth = new Date(Date.UTC(year, monthNo, 0)).getUTCDate();
  const monthStart = `${activeKey}-01`;
  const nextMonth = new Date(Date.UTC(year, monthNo, 1));
  const monthEnd = isoDay(nextMonth);
  const elapsed = today >= monthEnd ? daysInMonth : today <= monthStart ? 0 : Number(today.slice(8, 10)) - 1;
  const dataEnd = today < monthEnd ? today : monthEnd;
  const inList = `(${storeCodes.map((code) => sqlText(code)).join(",")})`;
  const exGift = " AND s.BillNo NOT IN (SELECT BillNo FROM tblPosMst WHERE Description LIKE 'Sales From GiftKarte%')";
  const lastMonthStart = (() => {
    const date = new Date(Date.UTC(year, monthNo - 2, 1));
    return isoDay(date);
  })();
  const tomorrow = isoDay(new Date(Date.parse(today + "T00:00:00Z") + 86400000));

  // bounty plan of record
  // the saved plan is read live; when it is missing the bounty is shown as not available (never as a paid zero)
  const savedPlan = await readAppConfig<Record<string, unknown>>("bounty_plan");
  if (savedPlan) clearFallback("commission-bounty");
  else markFallback("commission-bounty", "The old-stock bounty plan is not saved in the app yet, so the bounty is not shown as paid.");
  const bountyPlanSaved = savedPlan !== null;
  const plan = savedPlan || {};
  const bountyPct = new Map<string, number>();
  const bountyDesc = new Map<string, string>();
  let bountyPaying = false;
  let bountyFrom: string | null = null;
  let bountyTo: string | null = null;
  let bountyRules: CommissionBountyRules | null = null;
  let bountyUpdated: string | null = null;
  try {
    bountyPaying = plan.paying === true;
    bountyFrom = plan.effective_from ? text(plan.effective_from) : null;
    bountyTo = plan.effective_to ? text(plan.effective_to) : null;
    bountyRules = (plan.rules || null) as CommissionBountyRules | null;
    bountyUpdated = plan.updated ? text(plan.updated) : null;
    const designs = (plan.designs || {}) as Record<string, { pct?: number; desc?: string }>;
    for (const [design, row] of Object.entries(designs)) {
      const pct = Number(row?.pct) || 0;
      if (pct > 0) bountyPct.set(design, pct / 100);
      bountyDesc.set(design, text(row?.desc));
    }
  } catch {
    bountyPaying = false;
  }

  const [staffRows, billRows, metaRows, shopRows] = await gtechBatch(
    `
SELECT LTRIM(RTRIM(s.SalesPerson)) AS code, CAST(SUM(s.NetSale) AS float) AS net,
  COUNT(DISTINCT CASE WHEN s.NetSale>0 THEN s.BillNo END) AS bills, CAST(SUM(s.Qty) AS float) AS units
FROM SalesBI s
WHERE s.BillDate >= ${sqlText(monthStart)} AND s.BillDate < ${sqlText(dataEnd)}${exGift} AND s.Location IN ${inList}
  AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson)) <> ''
GROUP BY LTRIM(RTRIM(s.SalesPerson));

SELECT s.BillNo AS bill, MIN(s.BillDate) AS dt, MIN(s.Location) AS loc, LTRIM(RTRIM(s.SalesPerson)) AS code, sm.Name AS name,
  CAST(SUM(s.NetSale) AS float) AS bill_net,
  CAST(SUM(CASE WHEN s.ActPrice > 1 AND s.Qty > 0 THEN s.Qty ELSE 0 END) AS float) AS items,
  CAST(SUM(CASE WHEN s.ActPrice > 1 AND s.Qty > 0 AND ISNULL(s.NetSale,0) <= 0.5 THEN s.Qty ELSE 0 END) AS float) AS free_items
FROM SalesBI s LEFT JOIN tblSalesman sm ON LTRIM(RTRIM(s.SalesPerson))=LTRIM(RTRIM(sm.Code))
WHERE s.BillDate >= ${sqlText(monthStart)} AND s.BillDate < ${sqlText(dataEnd)}${exGift} AND s.Location IN ${inList}
  AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson)) <> ''
GROUP BY s.BillNo, LTRIM(RTRIM(s.SalesPerson)), sm.Name;

SELECT BillNo AS bill, Location AS loc, CAST(BillDate AS DATE) AS d, EntryDatetime AS et, LTRIM(RTRIM(ISNULL(Customer,''))) AS cust,
  LTRIM(RTRIM(ISNULL(ContactNo,''))) AS phone, ISNULL(CashAmount,0)-ISNULL(ChangeDue,0) AS cash, ISNULL(DRCRAmount,0) AS card,
  ISNULL(AmountRedeem,0) AS redeem, ISNULL(OnAccountAmount,0) AS onacct, ISNULL(NetReceivableAmount,0) AS net_hdr, ISNULL(RadioReturn,'') AS is_return
FROM tblPosMst WHERE BillDate >= ${sqlText(lastMonthStart < monthStart ? lastMonthStart : monthStart)} AND BillDate < ${sqlText(tomorrow)} AND Location IN ${inList};

SELECT s.Location AS loc, CAST(SUM(s.NetSale) AS float) AS net
FROM SalesBI s WHERE s.BillDate >= ${sqlText(monthStart)} AND s.BillDate < ${sqlText(dataEnd)}${exGift} AND s.Location IN ${inList}
GROUP BY s.Location;
`,
    180_000,
  );

  const meta = new Map<string, Meta>();
  for (const row of metaRows || []) {
    meta.set(text(row.bill), {
      loc: text(row.loc),
      d: isoDay(asDate(row.d)),
      et: asDate(row.et),
      cust: text(row.cust),
      phone: text(row.phone),
      cash: n(row.cash),
      card: n(row.card),
      redeem: n(row.redeem),
      onacct: n(row.onacct),
      is_return: text(row.is_return),
    });
  }

  const netByCode = new Map<string, number>();
  const billsByCode = new Map<string, number>();
  const unitsByCode = new Map<string, number>();
  for (const row of staffRows || []) {
    const code = text(row.code);
    netByCode.set(code, n(row.net));
    billsByCode.set(code, n(row.bills));
    unitsByCode.set(code, n(row.units));
  }
  const nameByCode = new Map<string, string>();
  for (const row of billRows || []) {
    const code = text(row.code);
    if (text(row.name)) nameByCode.set(code, text(row.name));
  }
  const shopNet = new Map<string, number>();
  for (const row of shopRows || []) shopNet.set(text(row.loc), n(row.net));

  const purchases = buildPurchases(model, (billRows || []) as RawRecord[], meta);

  // old-stock bounty: per (salesperson, design) net on listed designs, inside the effective window
  const bountyByCode = new Map<string, number>();
  let bountyRows: RawRecord[] = [];
  let bountyEnd = dataEnd;
  if (bountyTo) {
    const end = new Date(Date.parse(bountyTo + "T00:00:00Z") + 86400000);
    const endIso = isoDay(end);
    if (endIso < bountyEnd) bountyEnd = endIso;
  }
  const bountyEnded = Boolean(bountyTo && bountyEnd <= monthStart);
  if (bountyPaying && bountyPct.size > 0) {
    let start = monthStart;
    if (bountyFrom && bountyFrom > start) start = bountyFrom;
    if (start < bountyEnd) {
      const [rows] = await gtechBatch(
        `
SELECT s.BillNo AS bill, MIN(s.BillDate) AS dt, MIN(s.Location) AS loc, LTRIM(RTRIM(s.SalesPerson)) AS code,
  LTRIM(RTRIM(m.DesignNo)) AS dn, CAST(SUM(s.NetSale) AS float) AS net
FROM SalesBI s JOIN MasterData m ON m.Barcode=s.Barcode
WHERE s.BillDate >= ${sqlText(start)} AND s.BillDate < ${sqlText(bountyEnd)}${exGift} AND s.Location IN ${inList}
  AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson)) <> '' AND ISNULL(m.DesignNo,'') <> ''
GROUP BY s.BillNo, LTRIM(RTRIM(s.SalesPerson)), LTRIM(RTRIM(m.DesignNo));
`,
        180_000,
      );
      bountyRows = (rows || []) as RawRecord[];
      for (const row of bountyRows) {
        const pct = bountyPct.get(text(row.dn));
        if (!pct) continue;
        const code = text(row.code);
        bountyByCode.set(code, (bountyByCode.get(code) || 0) + n(row.net) * pct);
      }
    }
  }

  // till cash and the big-bill KPI, shared per purchase
  const cashByCode = new Map<string, number>();
  const bigByCode = new Map<string, number>();
  const bigNetByCode = new Map<string, number>();
  for (const purchase of purchases) {
    const reward = purchaseReward(model, purchase);
    for (const share of sellerShares(purchase, reward)) {
      cashByCode.set(share.code, (cashByCode.get(share.code) || 0) + share.rs);
      // the big-bill count is about the size of the bill, so a missing customer number does not lower it
      if (cashReward(model, paidBase(purchase)) > 0) {
        bigByCode.set(share.code, (bigByCode.get(share.code) || 0) + 1);
        bigNetByCode.set(share.code, (bigNetByCode.get(share.code) || 0) + (share.net !== 0 ? Math.max(0, share.net) : (paidBase(purchase) * share.pct) / 100));
      }
    }
  }

  /* ------------------------------------------------------------- roster */

  const people = await getRetailPeople();
  const peopleName = new Map<string, string>();
  const peopleTitle = new Map<string, string>();
  for (const person of people.people) {
    if (!person.code) continue;
    if (person.name) peopleName.set(person.code, person.name.trim());
    peopleTitle.set(person.code, person.designation.trim());
  }
  const isMgrTitle = (code: string) => {
    const title = peopleTitle.get(code) || "";
    const name = peopleName.get(code) || "";
    return /manag/i.test(title) || /manag/i.test(name);
  };

  const shopTarget = new Map<string, number>();
  const shopName = new Map<string, string>();
  const nameLookup = new Map<string, string>();
  type RosterEntry = { name: string; store: string; store_code: string; t100: number };
  for (const store of stores) {
    const code = text(store.code);
    shopTarget.set(code, n(store.target));
    shopName.set(code, text(store.name));
    const staff = Array.isArray(store.staff) ? (store.staff as RawRecord[]) : [];
    for (const person of staff) {
      const personCode = text(person.code);
      if (personCode) nameLookup.set(personCode, text(person.name));
    }
  }
  for (const [code, name] of nameByCode) if (!nameLookup.get(code)) nameLookup.set(code, name);
  const resolveName = (code: string) => nameLookup.get(code) || peopleName.get(code) || code;

  const roster = new Map<string, RosterEntry>();
  const managerByShop = new Map<string, string>();
  const mgrSource = new Map<string, string>();
  const shopStaffCodes = new Map<string, string[]>();
  const rosterWarnings: CommissionFeed["roster_warnings"] = [];
  for (const store of stores) {
    const code = text(store.code);
    const codes: string[] = [];
    const staff = Array.isArray(store.staff) ? (store.staff as RawRecord[]) : [];
    for (const person of staff) {
      const personCode = text(person.code);
      if (!personCode) continue;
      roster.set(personCode, { name: text(person.name), store: text(store.name), store_code: code, t100: n(person.t100) });
      codes.push(personCode);
    }
    shopStaffCodes.set(code, codes);
  }

  // The saved roster placements (app_roster_months). A failed read throws, so pay is never worked out without them.
  const overrides: Record<string, unknown> = { months: await listRosterMonths() };
  const overrideMonths = (overrides.months || {}) as Record<string, RawRecord>;
  // A month with no saved roster uses the latest earlier saved month, as the roster and target pages do.
  const override = overrideMonths[activeKey]?.shops ? overrideMonths[activeKey] : overrideMonths[latestSavedBefore(overrideMonths, activeKey)] || null;
  const overrideShops = override && override.shops && typeof override.shops === "object" ? (override.shops as Record<string, RawRecord>) : null;
  if (overrideShops) {
    // Clear every overridden shop's default people first, then place the roster's people. Doing both per shop
    // drops anyone the roster moves into a shop that comes earlier than their old default shop (seen Dec 2026: 0240).
    for (const shopCode of Object.keys(overrideShops)) for (const old of shopStaffCodes.get(shopCode) || []) roster.delete(old);
    for (const [shopCode, row] of Object.entries(overrideShops)) {
      const sellers = (Array.isArray(row.staff) ? row.staff : []).map((item) => text(item)).filter(Boolean);
      const target = shopTarget.get(shopCode) || 0;
      const shares = splitTarget(target, sellers.length, activeKey);
      for (const [i, code] of sellers.entries()) roster.set(code, { name: resolveName(code), store: shopName.get(shopCode) || "", store_code: shopCode, t100: shares[i] });
      const manager = text(row.manager);
      if (manager) {
        managerByShop.set(shopCode, manager);
        mgrSource.set(shopCode, "asm");
        roster.delete(manager);
      }
    }
  }

  // manager fallback: an explicit star wins; otherwise exactly one GTech-title manager becomes the manager
  if (overrideShops) {
    for (const [shopCode, row] of Object.entries(overrideShops)) {
      if (managerByShop.has(shopCode)) continue;
      const sellers = (Array.isArray(row.staff) ? row.staff : []).map((item) => text(item)).filter(Boolean);
      const shopNm = shopName.get(shopCode) || "";
      const target = shopTarget.get(shopCode) || 0;
      if (row.manager_pending || row.no_manager) {
        const pending = (row.manager_pending || {}) as RawRecord;
        const why = row.manager_pending
          ? `New manager ${text(pending.name)} is not in GTech yet - star them on the roster once GTech has their code; no manager is paid until then`
          : "No manager at this shop (Ata) - the target is split over the salespeople";
        rosterWarnings.push({ shop: shopNm, shop_code: shopCode, kind: row.manager_pending ? "manager_pending" : "no_manager", who: row.manager_pending ? text(pending.name) : "", code: "", note: why });
        continue;
      }
      const titled = sellers.filter((code) => isMgrTitle(code));
      if (titled.length === 1) {
        const managerCode = titled[0];
        managerByShop.set(shopCode, managerCode);
        mgrSource.set(shopCode, "gtech_title");
        roster.delete(managerCode);
        const rest = sellers.filter((code) => code !== managerCode);
        const shares = splitTarget(target, rest.length, activeKey);
        for (const [i, code] of rest.entries()) roster.set(code, { name: resolveName(code), store: shopNm, store_code: shopCode, t100: shares[i] });
        rosterWarnings.push({
          shop: shopNm, shop_code: shopCode, kind: "manager_from_gtech_title", who: resolveName(managerCode), code: managerCode,
          note: `No manager starred on the roster; ${resolveName(managerCode)} is a manager by GTech title, so the target is split over the other ${rest.length} - confirm with the star`,
        });
      } else if (titled.length > 1) {
        rosterWarnings.push({
          shop: shopNm, shop_code: shopCode, kind: "two_manager_titles", who: titled.map(resolveName).join(", "), code: titled.join(","),
          note: "Two people with a manager title and no star - the ASM must star one; until then the target is split over everyone listed",
        });
      } else if (sellers.length > 0) {
        rosterWarnings.push({
          shop: shopNm, shop_code: shopCode, kind: "no_manager", who: "", code: "",
          note: "No manager starred and nobody with a manager title - no manager pay for this shop this month unless the ASM stars someone",
        });
      }
    }
  }

  const managerCodes = new Set(managerByShop.values());
  // regional sales managers (from 2026-11) are neither shop managers nor sellers
  if (v2.regional?.territories && activeKey >= text(v2.regional._from).slice(0, 7)) {
    for (const territory of Object.values(v2.regional.territories)) {
      const code = text(territory.manager_code);
      if (!code) continue;
      managerCodes.add(code);
      roster.delete(code);
      for (const [shopCode, manager] of [...managerByShop]) {
        if (manager !== code) continue;
        managerByShop.delete(shopCode);
        rosterWarnings.push({
          shop: shopName.get(shopCode) || "", shop_code: shopCode, kind: "regional_manager_starred", who: resolveName(code), code,
          note: "A regional sales manager was starred as this shop's manager - not paid as a shop manager; star the shop's own manager",
        });
      }
    }
  }

  /* --------------------------------------------------------------- staff */

  const projFactor = elapsed > 0 ? daysInMonth / elapsed : 0;
  const staff: CommissionStaff[] = [];
  const emit = (code: string, name: string, store: string, storeCode: string, t100: number) => {
    const net = netByCode.get(code) || 0;
    const bills = billsByCode.get(code) || 0;
    const units = unitsByCode.get(code) || 0;
    const bigN = bigByCode.get(code) || 0;
    const bigNet = bigNetByCode.get(code) || 0;
    const cash = cashByCode.get(code) || 0;
    const bounty = Math.round(bountyByCode.get(code) || 0);
    let achievement: number | null = null;
    let base = 0;
    let accel = 0;
    if (t100 > 0) {
      const rawAch = (net / t100) * 100;
      achievement = floor1(rawAch);
      base = baseTier(model, rawAch);
      accel = accelerate(model, net, t100);
    }
    let projNet: number | null = null;
    let projAchievement: number | null = null;
    let projHeadOffice: number | null = null;
    if (t100 > 0 && elapsed >= 5) {
      const projected = Math.round(net * projFactor);
      projNet = projected;
      const rawProj = (projected / t100) * 100;
      projAchievement = floor1(rawProj);
      projHeadOffice = Math.round(baseTier(model, rawProj) + accelerate(model, projected, t100));
    }
    return {
      code,
      name,
      store,
      store_code: storeCode,
      target: Math.round(t100),
      net: Math.round(net),
      bills,
      achievement,
      base: Math.round(base),
      accelerator: Math.round(accel),
      bounty,
      head_office: Math.round(base + accel + bounty),
      till_cash: Math.round(cash),
      proj_achievement: projAchievement,
      proj_head_office: projHeadOffice,
      units: Math.round(units),
      upt: bills > 0 ? Math.round((units / bills) * 100) / 100 : null,
      atv: bills > 0 ? Math.round(net / bills) : null,
      asp: units > 0 ? Math.round(net / units) : null,
      big_bills: bigN,
      big_bills_net: Math.round(bigNet),
      remaining: t100 > 0 ? Math.round(Math.max(0, t100 - net)) : null,
      proj_net: projNet,
    } as CommissionStaff;
  };

  const seen = new Set<string>();
  for (const [code, entry] of roster) {
    staff.push(emit(code, entry.name, entry.store, entry.store_code, entry.t100));
    seen.add(code);
  }
  // untargeted sellers (rang sales but are on no shop roster) - base/accel 0, still track cash and flag
  for (const [code, net] of netByCode) {
    if (seen.has(code) || managerCodes.has(code) || net === 0) continue;
    const row = emit(code, nameByCode.get(code) || code, "(not on roster)", "", 0);
    row.off_roster = true;
    staff.push(row);
  }
  staff.sort((a, b) => b.head_office - a.head_office);

  /* ------------------------------------------------------------ managers */

  const managers: CommissionManager[] = [];
  for (const [shopCode, managerCode] of managerByShop) {
    const target = shopTarget.get(shopCode) || 0;
    const net = shopNet.get(shopCode) || 0;
    const rawAch = target > 0 ? (net / target) * 100 : 0;
    managers.push({
      code: managerCode,
      name: resolveName(managerCode),
      store: shopName.get(shopCode) || "",
      store_code: shopCode,
      source: mgrSource.get(shopCode) || "asm",
      band: target > 0 ? mgrBand(model, target)?.band || null : null,
      shop_net: Math.round(net),
      shop_target: Math.round(target),
      shop_achievement: target > 0 ? floor1(rawAch) : null,
      manager_pay: target > 0 ? Math.round(mgrPay(model, rawAch, target)) : 0,
    });
  }
  managers.sort((a, b) => b.manager_pay - a.manager_pay);

  const hoTot = staff.reduce((sum, row) => sum + row.head_office, 0);
  const cashTot = staff.reduce((sum, row) => sum + row.till_cash, 0);
  const bountyTot = staff.reduce((sum, row) => sum + (Number(row.bounty) || 0), 0);
  const mgrTot = managers.reduce((sum, row) => sum + row.manager_pay, 0);

  /* -------------------------------------------------------------- ledger */

  const shopLabel = (code: string) => shopName.get(code) || code;
  const till: TillLedgerRow[] = [];
  for (const purchase of purchases) {
    const reward = purchaseReward(model, purchase);
    if (reward <= 0) continue;
    const billNos = [...purchase.bills].sort((a, b) => a.et.getTime() - b.et.getTime()).map((bill) => bill.no);
    till.push({
      dt: purchase.d,
      bill: billNos[0] || "",
      bills: billNos,
      split: billNos.length > 1,
      loc: purchase.loc,
      shop: shopLabel(purchase.loc),
      code: purchase.code,
      name: purchase.name,
      shared: purchase.shared,
      sellers: sellerShares(purchase, reward),
      customer: purchase.cust,
      bill_net: Math.round(purchase.net),
      cash: Math.round(purchase.cash),
      card: Math.round(purchase.card),
      reward,
      paid_base: Math.round(paidBase(purchase)),
      redeem: Math.round(purchase.redeem),
      flags: purchase.flags,
      max_gap_min: purchase.max_gap_min,
    });
  }
  till.sort((a, b) => a.dt.localeCompare(b.dt) || a.shop.localeCompare(b.shop) || a.bill.localeCompare(b.bill));

  const bounty: BountyLedgerRow[] = [];
  for (const row of bountyRows) {
    const design = text(row.dn);
    const pct = bountyPct.get(design);
    if (!pct) continue;
    const code = text(row.code);
    bounty.push({
      dt: isoDay(asDate(row.dt)),
      bill: text(row.bill),
      loc: text(row.loc),
      shop: shopLabel(text(row.loc)),
      code,
      name: nameByCode.get(code) || code,
      dn: design,
      desc: bountyDesc.get(design) || "",
      net: Math.round(n(row.net)),
      pct: Math.round(pct * 100),
      bounty: Math.round(n(row.net) * pct),
    });
  }
  bounty.sort((a, b) => a.dt.localeCompare(b.dt) || a.shop.localeCompare(b.shop) || a.bill.localeCompare(b.bill));

  /* ------------------------------------------------------------- regions */

  let regions: Record<string, unknown> | null = null;
  if (v2.regional?.territories && activeKey >= text(v2.regional._from).slice(0, 7)) {
    regions = {};
    // The tier percentages come from the finance pay tiers, the one place they are kept (the rupees stay there and
    // never enter this feed). The list in the targets document is used only when the pay tiers cannot be read.
    const tiers = rmTierPcts(await readAppConfig<RmPayDoc>(RM_PAY_KEY), v2.regional.tiers_pct);
    const gateMin = n(v2.regional.gate?.shop_min_pct);
    for (const [key, territory] of Object.entries(v2.regional.territories)) {
      let net = 0;
      let target = 0;
      let atGate = 0;
      const shopsOut: { code: string; name: string; net: number; target: number; achievement: number | null }[] = [];
      for (const code of territory.shops || []) {
        const shopTgt = shopTarget.get(code) || 0;
        const shopNetValue = shopNet.get(code) || 0;
        net += shopNetValue;
        target += shopTgt;
        const ach = shopTgt > 0 ? Math.floor((shopNetValue / shopTgt) * 1000) / 10 : null;
        if (ach !== null && ach >= gateMin) atGate += 1;
        shopsOut.push({ code, name: shopName.get(code) || "", net: Math.round(shopNetValue), target: Math.round(shopTgt), achievement: ach });
      }
      const raw = target > 0 ? (net / target) * 100 : 0;
      const need = n(v2.regional.gate?.min_shops?.[key]);
      const gateOk = atGate >= need;
      let tier: number | null = null;
      for (const pct of tiers) {
        if (raw >= pct) {
          tier = Math.round(pct);
          break;
        }
      }
      regions[key] = {
        label: territory.label || "",
        manager: territory.manager_name || "",
        net: Math.round(net),
        target: Math.round(target),
        achievement: floor1(raw),
        shops_at_gate: atGate,
        shops_needed: need,
        gate_met: gateOk,
        tier_reached: tier,
        pays: gateOk && tier !== null,
        shops: shopsOut,
      };
    }
  }

  /* --------------------------------------------------------------- feed */

  const agedTiers = bountyRules?.tiers ?? v2.aged_bounty?.tiers ?? null;
  const agedBasis = bountyRules?.basis ? text(bountyRules.basis) : "design age";
  const agedExcl = bountyRules?.exclude_classes ? bountyRules.exclude_classes.join(", ") : String(v2.aged_bounty?.excludes ?? "");
  const agedStatus = !bountyPlanSaved
    ? "NOT AVAILABLE - the old-stock bounty plan is not saved in the app yet"
    : bountyEnded
    ? `ENDED - paid on sales up to ${bountyTo}`
    : bountyPaying
      ? `LIVE - paid on sales from ${bountyFrom}`
      : "launching soon - list approved by Ata, payment start date pending";

  const generated = pktNow().stamp;
  const asOf = `full days through end of yesterday (${monthStart} .. ${isoDay(new Date(Date.parse(dataEnd + "T00:00:00Z") - 86400000))})`;
  const feed: CommissionFeed = {
    generated,
    month: activeKey,
    target_pending: paid.pending,
    model: "commission_v2",
    preview: false,
    commission_locked: false,
    as_of: asOf,
    elapsed_days: elapsed,
    days_in_month: daysInMonth,
    note: "Reward model (Ata 2026-09-01/02). head_office = base ladder (nothing below its first rung, nothing above its top rung - the rungs come from the targets setting) + old-stock bounty. accelerator retired (0). till_cash = instant per-purchase cash reward (paid at the outlet till from petty cash - tracked here for reconciliation). managers are SIZE-BANDED on shop achievement. proj_* = month-end projection at current pace (ladder only).",
    rewards: {
      base_tiers: (v2.base_tiers || []).map((tier) => ({ min_achievement_pct: n(tier.min_achievement_pct), amount: n(tier.amount) })),
      cash_slabs: (v2.cash_reward?.slabs || []).map((slab) => ({ min_bill: n(slab.min_bill), bonus: n(slab.bonus) })),
      manager_bands: model.bands,
      aged_bounty: bountyEnded ? null : {
        live: bountyPaying && !bountyEnded,
        ended: bountyEnded,
        effective_from: bountyFrom,
        effective_to: bountyTo,
        tiers: agedTiers,
        basis: agedBasis,
        excludes: agedExcl,
        designs_live: bountyPlanSaved ? bountyPct.size : null,
        status: agedStatus,
        plan_updated: bountyUpdated,
      },
      aged_bounty_ended: bountyEnded ? bountyTo : null,
      split: "Each shop has a monthly sales target, split EQUALLY among that shop's salespeople = each person's personal target. The manager has no personal target.",
    },
    totals: { head_office: hoTot, bounty: bountyTot, manager_pay: mgrTot, till_cash: cashTot, staff: staff.length, managers: managers.length },
    staff,
    managers,
    roster_warnings: rosterWarnings,
    regions,
    shop_nets: Object.fromEntries([...shopNet].map(([code, net]) => [code, Math.round(net)])),
    shop_targets: Object.fromEntries([...shopTarget].map(([code, target]) => [code, Math.round(target)])),
  };

  const ledger = {
    generated,
    month: activeKey,
    as_of: asOf,
    till_total: till.reduce((sum, row) => sum + row.reward, 0),
    bounty_total: bounty.reduce((sum, row) => sum + row.bounty, 0),
    till,
    bounty,
  };

  return { at: Date.now(), feed, ledger };
}

/**
 * One finished month worked out again from GTech, for the month close. Refuses the current month and any later one:
 * their days are not all over. Not cached: it is asked for once, by the close.
 */
export async function replayCommissionMonth(month: string): Promise<CommissionFeedPack> {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("The month must be YYYY-MM");
  if (month >= pktNow().iso.slice(0, 7)) throw new Error(`${month} is not over yet`);
  return build(month);
}

async function held() {
  return cached("feed:commission", FRESH_MS_5_MIN / 1000, () => build(), SERVE_STALE);
}

export async function getCommissionV2(): Promise<CommissionFeed> {
  return (await held()).feed;
}

export async function getCommissionLedger(): Promise<CommissionFeedPack["ledger"]> {
  return (await held()).ledger;
}

/**
 * The Cash tab looks a bill number up here before a manager can pay a till-cash reward: every bill since the
 * 1st of last month (incl. today, partial) grouped into purchases, with the reward the purchase earns.
 */
export async function getBillsRecent(): Promise<{
  generated: string;
  from: string;
  to: string;
  slabs: { min_bill: number; bonus: number }[];
  purchases: {
    loc: string; shop: string; d: string; cust: string; phone: string; match: string; code: string; name: string; shared: boolean;
    sellers: { code: string; name: string; net: number; pct: number; rs: number }[];
    /** cust and phone are the bill's own; phone is "" when GTech has no valid customer number on it */
    bills: { no: string; t: string; cust: string; phone: string; net: number; cash: number; card: number; redeem: number; items: number; free: number; sellers: { code: string; name: string; net: number }[] }[];
    net: number; cash: number; card: number; span_min: number; reward: number; number_missing: boolean; paid_base: number; redeem: number; flags: string[]; max_gap_min: number;
  }[];
  /** gift card (GiftKarte) bills: never in `purchases`, because they earn no reward. Listed so the shop is told why. */
  gift_bills: { no: string; loc: string }[];
  not_combined: { loc: string; d: string; key: string; cust: string; bills: { no: string; t: string; net: number }[]; net: number; would_reward: number; now_reward: number; gap_min: number }[];
}> {
  const targets = (await readTargetsConfig()) || {};
  const v2 = (targets.commission_v2 || {}) as V2;
  const months = (targets.months || {}) as Record<string, RawRecord>;
  // a till reward does not depend on a target, so bills can still be looked up while the month waits for approval
  const paid = payMonth(months, pakistanNow(new Date()).month);
  const activeKey = paid?.month ?? "";
  const monthRow = paid?.row ?? {};
  const stores = ((monthRow.retail || {}) as { stores?: RawRecord[] }).stores || [];
  const storeCodes = stores.map((store) => text(store.code)).filter(Boolean);
  const model = modelOf(v2, activeKey);
  const shopName = new Map(stores.map((store) => [text(store.code), text(store.name)]));
  const { iso: today } = pktNow();
  // from the 1st of LAST month, as the live dashboard does: a purchase of the 30th is often paid on the 1st or 2nd, and
  // with a window that began on the 1st of this month the shop could not record it at all
  const fmtR = billWindowStart(today);
  const tomorrow = isoDay(new Date(Date.parse(today + "T00:00:00Z") + 86400000));
  const inList = `(${storeCodes.map((code) => sqlText(code)).join(",")})`;
  const exGift = " AND s.BillNo NOT IN (SELECT BillNo FROM tblPosMst WHERE Description LIKE 'Sales From GiftKarte%')";

  await getPool();
  const [rows, metaRows] = await gtechBatch(
    `
SELECT s.BillNo AS bill, MIN(s.BillDate) AS dt, MIN(s.Location) AS loc, LTRIM(RTRIM(s.SalesPerson)) AS code, sm.Name AS name,
  CAST(SUM(s.NetSale) AS float) AS bill_net,
  CAST(SUM(CASE WHEN s.ActPrice > 1 AND s.Qty > 0 THEN s.Qty ELSE 0 END) AS float) AS items,
  CAST(SUM(CASE WHEN s.ActPrice > 1 AND s.Qty > 0 AND ISNULL(s.NetSale,0) <= 0.5 THEN s.Qty ELSE 0 END) AS float) AS free_items
FROM SalesBI s LEFT JOIN tblSalesman sm ON LTRIM(RTRIM(s.SalesPerson))=LTRIM(RTRIM(sm.Code))
WHERE s.BillDate >= ${sqlText(fmtR)} AND s.BillDate < ${sqlText(tomorrow)}${exGift} AND s.Location IN ${inList}
  AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson)) <> ''
GROUP BY s.BillNo, LTRIM(RTRIM(s.SalesPerson)), sm.Name;

SELECT BillNo AS bill, Location AS loc, CAST(BillDate AS DATE) AS d, EntryDatetime AS et, LTRIM(RTRIM(ISNULL(Customer,''))) AS cust,
  LTRIM(RTRIM(ISNULL(ContactNo,''))) AS phone, ISNULL(CashAmount,0)-ISNULL(ChangeDue,0) AS cash, ISNULL(DRCRAmount,0) AS card,
  ISNULL(AmountRedeem,0) AS redeem, ISNULL(OnAccountAmount,0) AS onacct, ISNULL(NetReceivableAmount,0) AS net_hdr, ISNULL(RadioReturn,'') AS is_return,
  CASE WHEN Description LIKE 'Sales From GiftKarte%' THEN 1 ELSE 0 END AS gift
FROM tblPosMst WHERE BillDate >= ${sqlText(fmtR)} AND BillDate < ${sqlText(tomorrow)} AND Location IN ${inList};
`,
    180_000,
  );

  const meta = new Map<string, Meta>();
  for (const row of metaRows || []) {
    meta.set(text(row.bill), {
      loc: text(row.loc),
      d: isoDay(asDate(row.d)),
      et: asDate(row.et),
      cust: text(row.cust),
      phone: text(row.phone),
      cash: n(row.cash),
      card: n(row.card),
      redeem: n(row.redeem),
      onacct: n(row.onacct),
      is_return: text(row.is_return),
    });
  }
  const purchases = buildPurchases(model, (rows || []) as RawRecord[], meta);
  return {
    generated: pktNow().stamp,
    from: fmtR,
    to: today,
    slabs: (v2.cash_reward?.slabs || []).map((slab) => ({ min_bill: n(slab.min_bill), bonus: n(slab.bonus) })),
    purchases: purchases.map((purchase) => {
      // a purchase is rewarded at the rates of its own month (the archive, when that month has one), not today's
      const month = purchase.d.slice(0, 7);
      const rates = month === activeKey ? model : modelOf(v2, month);
      const reward = purchaseReward(rates, purchase);
      return {
        loc: purchase.loc,
        shop: shopName.get(purchase.loc) || purchase.loc,
        d: purchase.d,
        cust: purchase.cust,
        phone: purchase.phone,
        match: purchase.match,
        code: purchase.code,
        name: purchase.name,
        shared: purchase.shared,
        sellers: sellerShares(purchase, reward),
        bills: [...purchase.bills].sort((a, b) => a.et.getTime() - b.et.getTime()).map((bill) => ({
          no: bill.no,
          t: `${String(bill.et.getUTCHours()).padStart(2, "0")}:${String(bill.et.getUTCMinutes()).padStart(2, "0")}`,
          cust: bill.custRaw,
          phone: bill.phone,
          net: Math.round(bill.net),
          cash: Math.round(bill.cash),
          card: Math.round(bill.card),
          redeem: Math.round(bill.redeem),
          items: Math.round(bill.items),
          free: Math.round(bill.free),
          sellers: bill.sellers.map((seller) => ({ code: seller.code, name: seller.name, net: Math.round(seller.net) })),
        })),
        net: Math.round(purchase.net),
        cash: Math.round(purchase.cash),
        card: Math.round(purchase.card),
        span_min: Math.round(minutes(purchase.last_et, purchase.first_et)),
        reward,
        // the size of the bill would earn a reward, but one of its bills has no valid customer number
        number_missing: reward <= 0 && cashReward(rates, paidBase(purchase)) > 0,
        paid_base: Math.round(paidBase(purchase)),
        redeem: Math.round(purchase.redeem),
        flags: purchase.flags,
        max_gap_min: purchase.max_gap_min,
      };
    }),
    gift_bills: (metaRows || []).filter((row) => n(row.gift) === 1).map((row) => ({ no: text(row.bill), loc: text(row.loc) })),
    not_combined: findNotCombined(model, purchases),
  };
}
