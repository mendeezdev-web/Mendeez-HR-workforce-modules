import { getPool } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";

const FRESH_MS = 60_000;
const EX = "'00100020001','00100010019','00100010005','00100020005','00100010010','00100010007','00100010006'";
const NORM = (col: string) => {
  const cl = `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(ISNULL(${col},''),'-',''),' ',''),'+',''),'.',''),'(',''),')',''),'/','')`;
  const dig = `${cl} NOT LIKE '%[^0-9]%'`;
  return `CASE WHEN ${dig} AND LEN(${cl})=11 AND LEFT(${cl},2)='03' THEN ${cl} WHEN ${dig} AND LEN(${cl})=10 AND LEFT(${cl},1)='3' THEN '0'+${cl} WHEN ${dig} AND LEN(${cl})=12 AND LEFT(${cl},3)='923' THEN '0'+RIGHT(${cl},10) END`;
};

export type Segment = { key: string; label: string; size: number; avg: number; vip: number };
export type Band = { label: string; size: number };
export type StoreCount = { name: string; customers: number };

export type CustomersView = {
  customers: number;
  repeat: number;
  captured: number;
  segments: Segment[];
  bands: Band[];
  stores: StoreCount[];
  ecomCustomers: number;
  ecomRepeat: number;
  ecomCaptured: number;
  ecomAlsoRetail: number;
  ecomSegments: Segment[];
};

const LABELS: Record<string, string> = {
  active: "Active · within 90 days",
  recent: "Recent · 3 to 6 months",
  lapsing: "Lapsing · 6 to 12 months",
  react_12_18: "Reactivation · 12 to 18 months",
  react_18_24: "Reactivation · 18 to 24 months",
  dormant: "Dormant · over 2 years",
};
const ORDER = Object.keys(LABELS);

function n(v: unknown) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

function seg(key: string): Segment {
  return { key, label: LABELS[key] || key, size: 0, avg: 0, vip: 0 };
}

export async function getCustomers(): Promise<CustomersView> {
  return cached("customers", FRESH_MS / 1000, build, SERVE_STALE);
}

async function build(): Promise<CustomersView> {
  const db = await getPool();
  const request = db.request();
  request.timeout = 180000;
  const retail = NORM("ContactNo");
  const online = NORM("phone_number");
  const batch = await request.query(`
    WITH s AS (
      SELECT ${retail} ph, BillNo, BillDate, CAST(NetSale AS float) amt, Location
      FROM SalesBI
      WHERE NetSale>0 AND Location NOT IN (${EX})
    ),
    rfm AS (
      SELECT ph, COUNT(DISTINCT BillNo) freq, SUM(amt) ltv,
        DATEDIFF(DAY, MAX(CASE WHEN BillDate<=CAST(GETDATE() AS DATE) THEN BillDate END), CAST(GETDATE() AS DATE)) recency
      FROM s WHERE ph IS NOT NULL GROUP BY ph
    ),
    tagged AS (
      SELECT *,
        CASE WHEN recency<=90 THEN 'active' WHEN recency<=180 THEN 'recent' WHEN recency<=365 THEN 'lapsing'
             WHEN recency<=547 THEN 'react_12_18' WHEN recency<=730 THEN 'react_18_24' ELSE 'dormant' END seg
      FROM rfm
    )
    SELECT seg, COUNT(*) n, CAST(AVG(ltv) AS bigint) avg_ltv, SUM(CASE WHEN ltv>=25000 OR freq>=4 THEN 1 ELSE 0 END) vip
    FROM tagged GROUP BY seg;
    SELECT
      COUNT(*) customers,
      SUM(CASE WHEN freq>=2 THEN 1 ELSE 0 END) repeat,
      CAST(SUM(ltv) AS bigint) captured,
      SUM(CASE WHEN ltv<2000 THEN 1 ELSE 0 END) b0,
      SUM(CASE WHEN ltv>=2000 AND ltv<5000 THEN 1 ELSE 0 END) b1,
      SUM(CASE WHEN ltv>=5000 AND ltv<10000 THEN 1 ELSE 0 END) b2,
      SUM(CASE WHEN ltv>=10000 AND ltv<25000 THEN 1 ELSE 0 END) b3,
      SUM(CASE WHEN ltv>=25000 AND ltv<50000 THEN 1 ELSE 0 END) b4,
      SUM(CASE WHEN ltv>=50000 THEN 1 ELSE 0 END) b5
    FROM (
      SELECT ph, COUNT(DISTINCT BillNo) freq, SUM(amt) ltv
      FROM (
        SELECT ${retail} ph, BillNo, CAST(NetSale AS float) amt
        FROM SalesBI WHERE NetSale>0 AND Location NOT IN (${EX})
      ) x WHERE ph IS NOT NULL GROUP BY ph
    ) r;
    WITH s AS (
      SELECT ${retail} ph, BillNo, Location
      FROM SalesBI WHERE NetSale>0 AND Location NOT IN (${EX})
    ),
    hs AS (
      SELECT ph, Location, ROW_NUMBER() OVER (PARTITION BY ph ORDER BY COUNT(DISTINCT BillNo) DESC) rn
      FROM s WHERE ph IS NOT NULL GROUP BY ph, Location
    )
    SELECT TOP 12 ISNULL(l.BranchName, hs.Location) name, COUNT(*) n
    FROM hs
    LEFT JOIN LocationBI l ON l.LocationCode=hs.Location
    WHERE hs.rn=1
    GROUP BY ISNULL(l.BranchName, hs.Location)
    ORDER BY COUNT(*) DESC;
    WITH e AS (
      SELECT ${online} ph, order_id, BookingDate, CAST(ISNULL(ItemNetSale,0) AS float) amt
      FROM tbl_oe_orders WHERE Qty>0 AND BookingDate IS NOT NULL
    ),
    rfm AS (
      SELECT ph, COUNT(DISTINCT order_id) freq, SUM(amt) ltv,
        DATEDIFF(DAY, MAX(CASE WHEN BookingDate<=CAST(GETDATE() AS DATE) THEN BookingDate END), CAST(GETDATE() AS DATE)) recency
      FROM e WHERE ph IS NOT NULL GROUP BY ph
    )
    SELECT
      CASE WHEN recency<=90 THEN 'active' WHEN recency<=180 THEN 'recent' WHEN recency<=365 THEN 'lapsing'
           WHEN recency<=547 THEN 'react_12_18' WHEN recency<=730 THEN 'react_18_24' ELSE 'dormant' END seg,
      COUNT(*) n, CAST(AVG(ltv) AS bigint) avg_ltv, SUM(CASE WHEN ltv>=25000 OR freq>=4 THEN 1 ELSE 0 END) vip
    FROM rfm GROUP BY
      CASE WHEN recency<=90 THEN 'active' WHEN recency<=180 THEN 'recent' WHEN recency<=365 THEN 'lapsing'
           WHEN recency<=547 THEN 'react_12_18' WHEN recency<=730 THEN 'react_18_24' ELSE 'dormant' END;
    WITH e AS (
      SELECT ${online} ph, order_id, CAST(ISNULL(ItemNetSale,0) AS float) amt
      FROM tbl_oe_orders WHERE Qty>0 AND BookingDate IS NOT NULL
    ),
    rfm AS (
      SELECT ph, COUNT(DISTINCT order_id) freq, SUM(amt) ltv FROM e WHERE ph IS NOT NULL GROUP BY ph
    ),
    shop AS (
      SELECT DISTINCT ${retail} ph FROM SalesBI WHERE NetSale>0 AND Location NOT IN (${EX})
    )
    SELECT COUNT(*) customers, SUM(CASE WHEN freq>=2 THEN 1 ELSE 0 END) repeat, CAST(SUM(ltv) AS bigint) captured,
      SUM(CASE WHEN s.ph IS NULL THEN 0 ELSE 1 END) also_retail
    FROM rfm LEFT JOIN shop s ON s.ph=rfm.ph;
  `);
  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const segments = ORDER.map(seg);
  for (const r of sets[0] || []) {
    const row = segments.find((s) => s.key === String(r.seg));
    if (!row) continue;
    row.size = n(r.n);
    row.avg = n(r.avg_ltv);
    row.vip = n(r.vip);
  }
  const tot = sets[1]?.[0] || {};
  const bands = [
    { label: "Under Rs 2,000", size: n(tot.b0) },
    { label: "Rs 2,000 to 5,000", size: n(tot.b1) },
    { label: "Rs 5,000 to 10,000", size: n(tot.b2) },
    { label: "Rs 10,000 to 25,000", size: n(tot.b3) },
    { label: "Rs 25,000 to 50,000", size: n(tot.b4) },
    { label: "Rs 50,000 and above", size: n(tot.b5) },
  ];
  const ecomSegments = ORDER.map(seg);
  for (const r of sets[3] || []) {
    const row = ecomSegments.find((s) => s.key === String(r.seg));
    if (!row) continue;
    row.size = n(r.n);
    row.avg = n(r.avg_ltv);
    row.vip = n(r.vip);
  }
  const et = sets[4]?.[0] || {};
  const data: CustomersView = {
    customers: n(tot.customers),
    repeat: n(tot.repeat),
    captured: n(tot.captured),
    segments,
    bands,
    stores: (sets[2] || []).map((r) => ({ name: String(r.name || "").trim(), customers: n(r.n) })),
    ecomCustomers: n(et.customers),
    ecomRepeat: n(et.repeat),
    ecomCaptured: n(et.captured),
    ecomAlsoRetail: n(et.also_retail),
    ecomSegments,
  };
  return data;
}
