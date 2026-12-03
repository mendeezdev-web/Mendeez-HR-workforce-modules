import { getPool, gtechBatch } from "@/lib/api/gtech";

/**
 * Category sales - the port of finance-dashboard/tools/refresh_cat_sales.ps1, which wrote
 * data/cat_sales.json. Units per category over 30 / 90 / 365 days plus the last 13 calendar months
 * (the season curve), retail from SalesBI at the 9 shops net of returns and e-commerce from
 * tbl_oe_orders. Mendeez brands, sellable categories, A-grade only. Carries net rupees - planning
 * files only.
 */

const FRESH_MS = 10 * 60_000;
const SHOPS = "('00100010023','00100010002','00100010003','00100010004','00100010018','00100010008','00100010017','00100010001','00100010009')";
const MEND =
  "ISNULL(m.NotforSale,0)=0 AND ISNULL(m.CoBrandName,'')<>'Shopping Bags' AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Papper Bags') AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa') AND NOT (m.DesignNo LIKE '%[0-9]B') AND ISNULL(m.DesignDesc,'') NOT LIKE '%-B'";

export type CatSalesRow = {
  cat: string;
  retail: { u30: number; u90: number; u365: number; net90: number };
  ecom: { u30: number; u90: number; u365: number };
  months: Record<string, number>;
  per_mo: number;
};

export type CatSales = {
  generated: string;
  note: string;
  totals: { retail_u90: number; ecom_u90: number; retail_u30: number; ecom_u30: number; per_mo: number };
  categories: CatSalesRow[];
};

type Raw = Record<string, unknown>;

let cache: { at: number; feed: CatSales } | null = null;

function text(value: unknown) {
  return String(value ?? "").trim() || "?";
}

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

async function build(): Promise<CatSales> {
  await getPool();
  const [retail, retailM, ecom, ecomM] = await gtechBatch(
    `SELECT LTRIM(RTRIM(ISNULL(m.CategoryName,'?'))) cat,
  CAST(SUM(CASE WHEN s.BillDate >= DATEADD(day,-30,CAST(GETDATE() AS DATE)) THEN s.Qty ELSE 0 END) AS int) u30,
  CAST(SUM(CASE WHEN s.BillDate >= DATEADD(day,-90,CAST(GETDATE() AS DATE)) THEN s.Qty ELSE 0 END) AS int) u90,
  CAST(SUM(s.Qty) AS int) u365,
  CAST(SUM(CASE WHEN s.BillDate >= DATEADD(day,-90,CAST(GETDATE() AS DATE)) THEN s.NetSale ELSE 0 END) AS float) net90
FROM SalesBI s JOIN MasterData m ON m.Barcode=s.Barcode
WHERE s.BillDate >= DATEADD(day,-365,CAST(GETDATE() AS DATE)) AND s.Location IN ${SHOPS} AND ${MEND}
GROUP BY LTRIM(RTRIM(ISNULL(m.CategoryName,'?')));

SELECT LTRIM(RTRIM(ISNULL(m.CategoryName,'?'))) cat, CONVERT(char(7), s.BillDate, 126) ym, CAST(SUM(s.Qty) AS int) u
FROM SalesBI s JOIN MasterData m ON m.Barcode=s.Barcode
WHERE s.BillDate >= DATEADD(month,-13,CAST(GETDATE() AS DATE)) AND s.Location IN ${SHOPS} AND ${MEND}
GROUP BY LTRIM(RTRIM(ISNULL(m.CategoryName,'?'))), CONVERT(char(7), s.BillDate, 126);

SELECT LTRIM(RTRIM(ISNULL(m.CategoryName,'?'))) cat,
  CAST(SUM(CASE WHEN o.BookingDate >= DATEADD(day,-30,CAST(GETDATE() AS DATE)) THEN o.Qty ELSE 0 END) AS int) u30,
  CAST(SUM(CASE WHEN o.BookingDate >= DATEADD(day,-90,CAST(GETDATE() AS DATE)) THEN o.Qty ELSE 0 END) AS int) u90,
  CAST(SUM(o.Qty) AS int) u365
FROM tbl_oe_orders o JOIN MasterData m ON m.Barcode=o.SKU
WHERE o.BookingDate >= DATEADD(day,-365,CAST(GETDATE() AS DATE)) AND o.BookingDate IS NOT NULL AND o.Qty > 0 AND ${MEND}
GROUP BY LTRIM(RTRIM(ISNULL(m.CategoryName,'?')));

SELECT LTRIM(RTRIM(ISNULL(m.CategoryName,'?'))) cat, CONVERT(char(7), o.BookingDate, 126) ym, CAST(SUM(o.Qty) AS int) u
FROM tbl_oe_orders o JOIN MasterData m ON m.Barcode=o.SKU
WHERE o.BookingDate >= DATEADD(month,-13,CAST(GETDATE() AS DATE)) AND o.BookingDate IS NOT NULL AND o.Qty > 0 AND ${MEND}
GROUP BY LTRIM(RTRIM(ISNULL(m.CategoryName,'?'))), CONVERT(char(7), o.BookingDate, 126);`,
    240_000,
  );

  const cats = new Map<string, CatSalesRow>();
  const row = (key: string) => {
    let found = cats.get(key);
    if (!found) {
      found = { cat: key, retail: { u30: 0, u90: 0, u365: 0, net90: 0 }, ecom: { u30: 0, u90: 0, u365: 0 }, months: {}, per_mo: 0 };
      cats.set(key, found);
    }
    return found;
  };

  for (const raw of (retail || []) as Raw[]) {
    const c = row(text(raw.cat));
    c.retail.u30 = num(raw.u30);
    c.retail.u90 = num(raw.u90);
    c.retail.u365 = num(raw.u365);
    c.retail.net90 = num(raw.net90);
  }
  for (const raw of (ecom || []) as Raw[]) {
    const c = row(text(raw.cat));
    c.ecom.u30 = num(raw.u30);
    c.ecom.u90 = num(raw.u90);
    c.ecom.u365 = num(raw.u365);
  }
  for (const raw of (retailM || []) as Raw[]) {
    const c = row(text(raw.cat));
    const ym = text(raw.ym);
    c.months[ym] = (c.months[ym] || 0) + num(raw.u);
  }
  for (const raw of (ecomM || []) as Raw[]) {
    const c = row(text(raw.cat));
    const ym = text(raw.ym);
    c.months[ym] = (c.months[ym] || 0) + num(raw.u);
  }

  const categories = [...cats.values()];
  for (const c of categories) c.per_mo = Math.round((c.retail.u90 + c.ecom.u90) / 3);
  categories.sort((a, b) => b.per_mo - a.per_mo);

  const sum = (pick: (c: CatSalesRow) => number) => categories.reduce((total, c) => total + pick(c), 0);
  const totals = {
    retail_u90: sum((c) => c.retail.u90),
    ecom_u90: sum((c) => c.ecom.u90),
    retail_u30: sum((c) => c.retail.u30),
    ecom_u30: sum((c) => c.ecom.u30),
    per_mo: 0,
  };
  totals.per_mo = Math.round((totals.retail_u90 + totals.ecom_u90) / 3);

  const iso = new Date(Date.now() + 5 * 3600 * 1000);
  return {
    generated: iso.toISOString().slice(0, 16).replace("T", " "),
    note: "Units sold per category: retail = SalesBI at the 9 shops net of returns; ecom = tbl_oe_orders. 30/90/365-day windows + the last 13 calendar months (season curve). Mendeez brands, sellable categories, A-grade. per_mo = 90-day units / 3 across both channels.",
    totals,
    categories,
  };
}

export async function getCatSales(): Promise<CatSales> {
  if (!cache || Date.now() - cache.at >= FRESH_MS) cache = { at: Date.now(), feed: await build() };
  return cache.feed;
}
