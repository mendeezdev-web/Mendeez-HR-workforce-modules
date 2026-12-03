import { getPool } from "@/lib/api/gtech";
import { SHOPS, shopByCode } from "@/lib/shops";

const FRESH_MS = 60_000;
const SHOP_IN = SHOPS.map((shop) => `'${shop.code}'`).join(",");

export const DISCOUNT_PERIODS = ["today", "yest", "7d", "30d", "60d", "90d", "mtd", "lm", "custom"] as const;
export type DiscountPeriod = (typeof DISCOUNT_PERIODS)[number];

export const DISCOUNT_LABEL: Record<DiscountPeriod, string> = {
  today: "Today",
  yest: "Yesterday",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "60d": "Last 60 days",
  "90d": "Last 90 days",
  mtd: "This month",
  lm: "Last month",
  custom: "Custom dates",
};

export type TypeStatus = "approved" | "markdown" | "review" | "flag";

export type DiscountType = {
  type: string;
  label: string;
  chip: string;
  status: TypeStatus;
  what: string;
  bills: number;
  discount: number;
  barcode: number;
};

export type CouponUse = { type: string; chip: string; status: TypeStatus; bills: number; discount: number; barcode: number };

export type DiscountShop = {
  loc: string;
  name: string;
  bills: number;
  net: number;
  returns: number;
  discount: number;
  barcode: number;
  loyalty: number;
  giftBills: number;
  giftNet: number;
  coupons: CouponUse[];
};

export type RetailDiscount = {
  from: string;
  to: string;
  bills: number;
  net: number;
  returns: number;
  discount: number;
  barcode: number;
  loyalty: number;
  giftBills: number;
  giftNet: number;
  types: DiscountType[];
  shops: DiscountShop[];
};

type TypeRaw = { loc: string; dtype: string; bills: number; net: number; disc: number; barcode: number; loyalty: number };
type LocRaw = { loc: string; ret?: number; bills?: number; net?: number };

const cache = new Map<string, { at: number; data: RetailDiscount }>();

const KNOWN: Record<string, { label: string; chip: string; status: TypeStatus; what: string }> = {
  "No Discount": {
    label: "Full price",
    chip: "Full",
    status: "markdown",
    what: "No coupon at the till. Any amount here was already reduced on the price tag.",
  },
  "Buy 2 Get 1 Free": {
    label: "Buy 2 Get 1 Free",
    chip: "B2G1",
    status: "approved",
    what: "Approved scheme. The third piece is free.",
  },
  "Credit Card Discount": {
    label: "Credit Card Discount",
    chip: "Card",
    status: "review",
    what: "Picked at the till, usually a flat cut, with no card stored against the bill. Confirm it was approved.",
  },
  "Buy 1 Get 1 Free": {
    label: "Buy 1 Get 1 Free",
    chip: "B1G1",
    status: "flag",
    what: "Not approved. The second piece is free.",
  },
  "Voucher Discount": {
    label: "Voucher",
    chip: "Voucher",
    status: "flag",
    what: "A voucher was used. The voucher code is not stored, only this type.",
  },
  "Group Discount": {
    label: "Group Discount",
    chip: "Group",
    status: "flag",
    what: "A group or bulk cut. Review the shop.",
  },
};

function n(value: unknown) {
  const x = Number(value);
  return Number.isFinite(x) ? x : 0;
}

function pktToday() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function addDays(iso: string, days: number) {
  const date = new Date(iso + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function monthStart(iso: string, shift: number) {
  const date = new Date(iso + "T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + shift, 1);
  return date.toISOString().slice(0, 10);
}

function isDay(value?: string) {
  return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function readDiscountPeriod(value?: string): DiscountPeriod {
  return (DISCOUNT_PERIODS as readonly string[]).includes(value || "") ? (value as DiscountPeriod) : "30d";
}

export function discountWindow(period: DiscountPeriod, from?: string, to?: string, today = pktToday()) {
  const tomorrow = addDays(today, 1);
  if (period === "today") return { from: today, to: today, end: tomorrow, label: DISCOUNT_LABEL.today };
  if (period === "yest") {
    const day = addDays(today, -1);
    return { from: day, to: day, end: today, label: DISCOUNT_LABEL.yest };
  }
  if (period === "7d") return { from: addDays(today, -6), to: today, end: tomorrow, label: DISCOUNT_LABEL["7d"] };
  if (period === "30d") return { from: addDays(today, -29), to: today, end: tomorrow, label: DISCOUNT_LABEL["30d"] };
  if (period === "60d") return { from: addDays(today, -59), to: today, end: tomorrow, label: DISCOUNT_LABEL["60d"] };
  if (period === "90d") return { from: addDays(today, -89), to: today, end: tomorrow, label: DISCOUNT_LABEL["90d"] };
  if (period === "lm") {
    const start = monthStart(today, -1);
    const end = monthStart(today, 0);
    return { from: start, to: addDays(end, -1), end, label: DISCOUNT_LABEL.lm };
  }
  if (period === "mtd") return { from: monthStart(today, 0), to: today, end: tomorrow, label: DISCOUNT_LABEL.mtd };
  if (!isDay(from) || !isDay(to)) return { error: "Pick a start and an end date." };
  if (from! > to!) return { error: "The end date is before the start." };
  const span = (Date.parse(to! + "T00:00:00Z") - Date.parse(from! + "T00:00:00Z")) / 86400000 + 1;
  if (span > 366) return { error: "Pick a year or less." };
  return { from: from!, to: to!, end: addDays(to!, 1), label: DISCOUNT_LABEL.custom };
}

function describe(type: string) {
  return (
    KNOWN[type] || {
      label: type,
      chip: type,
      status: "flag" as const,
      what: "Picked at the till. Review the shop.",
    }
  );
}

export async function getRetailDiscount(from: string, end: string): Promise<RetailDiscount> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) throw new Error("bad-range");
  const key = `${from}|${end}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.data;

  const db = await getPool();
  const request = db.request();
  request.timeout = 120000;
  const batch = await request.query(`
    SELECT m.Location loc,
      ISNULL(NULLIF(LTRIM(RTRIM(m.DiscountType)),''),'No Discount') dtype,
      COUNT(DISTINCT CASE WHEN b.net>0 THEN m.BillNo END) bills,
      CAST(SUM(b.net) AS bigint) net,
      CAST(SUM(b.disc) AS bigint) disc,
      CAST(SUM(b.barcode) AS bigint) barcode,
      CAST(SUM(b.redeem) AS bigint) loyalty
    FROM tblPosMst m
    JOIN (
      SELECT BillNo,
        SUM(CASE WHEN Qty>0 THEN NetSale ELSE 0 END) net,
        SUM(CASE WHEN Qty>0 THEN ISNULL(TotalDiscount,0) ELSE 0 END) disc,
        SUM(CASE WHEN Qty>0 THEN ISNULL(BarcodeDiscount,0) ELSE 0 END) barcode,
        MAX(ISNULL(AmountRedeem,0)) redeem
      FROM SalesBI
      WHERE BillDate>='${from}' AND BillDate<'${end}' AND Location IN (${SHOP_IN})
      GROUP BY BillNo
    ) b ON b.BillNo=m.BillNo
    WHERE m.BillDate>='${from}' AND m.BillDate<'${end}' AND m.Location IN (${SHOP_IN})
      AND ISNULL(m.Description,'') NOT LIKE 'Sales From GiftKarte%'
    GROUP BY m.Location, ISNULL(NULLIF(LTRIM(RTRIM(m.DiscountType)),''),'No Discount');

    SELECT s.Location loc, CAST(-SUM(s.NetSale) AS bigint) ret
    FROM SalesBI s
    WHERE s.Qty<0 AND s.BillDate>='${from}' AND s.BillDate<'${end}' AND s.Location IN (${SHOP_IN})
      AND s.BillNo NOT IN (SELECT BillNo FROM tblPosMst WHERE Description LIKE 'Sales From GiftKarte%')
    GROUP BY s.Location;

    SELECT m.Location loc, COUNT(DISTINCT m.BillNo) bills,
      CAST(SUM(CASE WHEN s.Qty>0 THEN s.NetSale ELSE 0 END) AS bigint) net
    FROM tblPosMst m
    JOIN SalesBI s ON s.BillNo=m.BillNo
    WHERE m.BillDate>='${from}' AND m.BillDate<'${end}' AND m.Location IN (${SHOP_IN})
      AND ISNULL(m.Description,'') LIKE 'Sales From GiftKarte%'
    GROUP BY m.Location;
  `);
  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const rows: TypeRaw[] = [];
  for (const row of sets[0] || []) {
    const item = {
      loc: String(row.loc || ""),
      dtype: String(row.dtype || "No Discount"),
      bills: n(row.bills),
      net: n(row.net),
      disc: n(row.disc),
      barcode: n(row.barcode),
      loyalty: n(row.loyalty),
    };
    if (!shopByCode(item.loc)) continue;
    if (item.bills <= 0 && item.net <= 0 && item.disc <= 0 && item.loyalty <= 0) continue;
    rows.push(item);
  }
  const returns = new Map<string, number>();
  for (const row of (sets[1] || []) as LocRaw[]) {
    const loc = String(row.loc || "");
    if (shopByCode(loc)) returns.set(loc, n(row.ret));
  }
  const gifts = new Map<string, { bills: number; net: number }>();
  for (const row of (sets[2] || []) as LocRaw[]) {
    const loc = String(row.loc || "");
    if (shopByCode(loc)) gifts.set(loc, { bills: n(row.bills), net: n(row.net) });
  }

  const data = assemble(from, addDays(end, -1), rows, returns, gifts);
  cache.set(key, { at: Date.now(), data });
  return data;
}

function assemble(
  from: string,
  to: string,
  rows: TypeRaw[],
  returns: Map<string, number>,
  gifts: Map<string, { bills: number; net: number }>,
): RetailDiscount {
  const byType = new Map<string, DiscountType>();
  const byShop = new Map<string, DiscountShop>();
  for (const row of rows) {
    const meta = describe(row.dtype);
    const type = byType.get(row.dtype) || {
      type: row.dtype,
      label: meta.label,
      chip: meta.chip,
      status: meta.status,
      what: meta.what,
      bills: 0,
      discount: 0,
      barcode: 0,
    };
    type.bills += row.bills;
    type.discount += row.disc;
    type.barcode += row.barcode;
    byType.set(row.dtype, type);

    const shop = byShop.get(row.loc) || blankShop(row.loc, returns.get(row.loc) || 0, gifts.get(row.loc));
    shop.bills += row.bills;
    shop.net += row.net;
    shop.discount += row.disc;
    shop.barcode += row.barcode;
    shop.loyalty += row.loyalty;
    shop.coupons.push({ type: row.dtype, chip: meta.chip, status: meta.status, bills: row.bills, discount: row.disc, barcode: row.barcode });
    byShop.set(row.loc, shop);
  }
  for (const [loc, ret] of returns) {
    if (!byShop.has(loc) && ret > 0) byShop.set(loc, blankShop(loc, ret, gifts.get(loc)));
  }
  for (const [loc, gift] of gifts) {
    if (!byShop.has(loc) && (gift.bills > 0 || gift.net > 0)) byShop.set(loc, blankShop(loc, returns.get(loc) || 0, gift));
  }
  let giftBills = 0;
  let giftNet = 0;
  for (const shop of byShop.values()) {
    giftBills += shop.giftBills;
    giftNet += shop.giftNet;
  }
  const shops = [...byShop.values()]
    .map((shop) => ({ ...shop, coupons: shop.coupons.sort((a, b) => b.bills - a.bills) }))
    .filter((shop) => shop.bills > 0 || shop.net > 0 || shop.discount > 0 || shop.returns > 0 || shop.loyalty > 0)
    .sort((a, b) => b.discount - a.discount);
  const types = [...byType.values()].sort((a, b) => b.discount - a.discount);
  return {
    from,
    to,
    bills: shops.reduce((sum, shop) => sum + shop.bills, 0),
    net: shops.reduce((sum, shop) => sum + shop.net, 0),
    returns: shops.reduce((sum, shop) => sum + shop.returns, 0),
    discount: shops.reduce((sum, shop) => sum + shop.discount, 0),
    barcode: shops.reduce((sum, shop) => sum + shop.barcode, 0),
    loyalty: shops.reduce((sum, shop) => sum + shop.loyalty, 0),
    giftBills,
    giftNet,
    types,
    shops,
  };
}

function blankShop(loc: string, returns: number, gift?: { bills: number; net: number }): DiscountShop {
  return {
    loc,
    name: shopByCode(loc)?.name || loc,
    bills: 0,
    net: 0,
    returns,
    discount: 0,
    barcode: 0,
    loyalty: 0,
    giftBills: gift?.bills || 0,
    giftNet: gift?.net || 0,
    coupons: [],
  };
}

export function focusDiscount(data: RetailDiscount, loc: string): RetailDiscount {
  const shops = data.shops.filter((shop) => shop.loc === loc);
  const types = new Map<string, DiscountType>();
  for (const shop of shops) {
    for (const coupon of shop.coupons) {
      const meta = describe(coupon.type);
      const type = types.get(coupon.type) || {
        type: coupon.type,
        label: meta.label,
        chip: meta.chip,
        status: meta.status,
        what: meta.what,
        bills: 0,
        discount: 0,
        barcode: 0,
      };
      type.bills += coupon.bills;
      type.discount += coupon.discount;
      type.barcode += coupon.barcode;
      types.set(coupon.type, type);
    }
  }
  return {
    ...data,
    bills: shops.reduce((sum, shop) => sum + shop.bills, 0),
    net: shops.reduce((sum, shop) => sum + shop.net, 0),
    returns: shops.reduce((sum, shop) => sum + shop.returns, 0),
    discount: shops.reduce((sum, shop) => sum + shop.discount, 0),
    barcode: shops.reduce((sum, shop) => sum + shop.barcode, 0),
    loyalty: shops.reduce((sum, shop) => sum + shop.loyalty, 0),
    giftBills: shops.reduce((sum, shop) => sum + shop.giftBills, 0),
    giftNet: shops.reduce((sum, shop) => sum + shop.giftNet, 0),
    types: [...types.values()].sort((a, b) => b.discount - a.discount),
    shops,
  };
}
