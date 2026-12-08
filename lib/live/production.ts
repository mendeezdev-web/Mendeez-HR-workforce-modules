import { getPool } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { SHOPS } from "@/lib/shops";

const FRESH_MS = 60_000;
const SHOP_LIST = SHOPS.map((s) => `'${s.code}'`).join(",");
const SELL = `
  AND ISNULL(m.NotforSale,0)=0
  AND ISNULL(m.CoBrandName,'')<>'Shopping Bags'
  AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Hangers','Packaging','Fixture','Fixtures','Mannequin','Display','Carry Bag','Stationery','Papper Bags')
  AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa')
  AND m.DesignNo NOT LIKE '%REJ%' AND m.DesignNo NOT LIKE '%[0-9]B'
  AND ISNULL(m.DesignDesc,'') NOT LIKE '%reject%' AND ISNULL(m.DesignDesc,'') NOT LIKE '%-B'`;

export type PoColour = { colour: string; pcs: number; received: number; sizes: string };
export type OpenPo = {
  po: string;
  date: string;
  supplier: string;
  eta: string;
  overdue: boolean;
  ordered: number;
  received: number;
  remaining: number;
  status: string;
  articles: string;
  remarks: string;
  colours: PoColour[];
};
export type ReceiptRow = { supplier: string; pieces: number; receipts: number };
export type StockCat = { category: string; designs: number; units: number; central: number; shops: number; ecom: number };

export type ProductionView = {
  generated: string;
  through: string;
  openCount: number;
  toCome: number;
  overdue: number;
  delivered: number;
  orders: OpenPo[];
  receipts: ReceiptRow[];
  stock: StockCat[];
};

function n(v: unknown) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}
function day(v: unknown) {
  if (v == null || v === "") return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

export async function getProduction(): Promise<ProductionView> {
  return cached("feed:production", FRESH_MS / 1000, build, SERVE_STALE);
}

async function build(): Promise<ProductionView> {
  const db = await getPool();
  const request = db.request();
  request.timeout = 120000;
  const batch = await request.query(`
    SELECT CONVERT(char(10), CAST(GETDATE() AS DATE), 126) AS d;
    SELECT m.PoNo po, CONVERT(char(10), m.PoDate, 126) po_date, ISNULL(s.Name, m.Supplier) supplier,
      ISNULL(m.SizeSet,'') sizeset, CONVERT(char(10), m.ETA, 126) eta, ISNULL(m.Description,'') descr
    FROM tblPurOrdDesignMst m LEFT JOIN tblSupplier s ON s.Code = m.Supplier
    WHERE ISNULL(m.Cancel,0)=0 AND ISNULL(m.Closed,0)=0
      AND m.PoDate >= DATEADD(DAY, -400, CAST(GETDATE() AS DATE));
    SELECT d.PoNo po, d.DesignNo design, ISNULL(d.DesignDesc,'') descr, ISNULL(d.Color,'') color,
      ISNULL(md.ColorName,'') color_name, CAST(ISNULL(d.TotalPcs,0) AS int) pcs,
      ISNULL(d.Size1,0) s1, ISNULL(d.Size2,0) s2, ISNULL(d.Size3,0) s3, ISNULL(d.Size4,0) s4, ISNULL(d.Size5,0) s5,
      ISNULL(d.Size6,0) s6, ISNULL(d.Size7,0) s7, ISNULL(d.Size8,0) s8, ISNULL(d.Size9,0) s9, ISNULL(d.Size10,0) s10
    FROM tblPurOrdDesignDtl d
    JOIN tblPurOrdDesignMst m ON m.PoNo = d.PoNo
    LEFT JOIN (SELECT DesignNo, Color, MAX(ISNULL(ColorName,'')) ColorName FROM MasterData GROUP BY DesignNo, Color) md
      ON md.DesignNo = d.DesignNo AND md.Color = d.Color
    WHERE ISNULL(m.Cancel,0)=0 AND ISNULL(m.Closed,0)=0
      AND m.PoDate >= DATEADD(DAY, -400, CAST(GETDATE() AS DATE));
    SELECT Code, Size1, Size2, Size3, Size4, Size5, Size6, Size7, Size8, Size9, Size10 FROM tblSizeSet;
    SELECT rm.PoNo po, rd.DesignNo design, ISNULL(rd.Color,'') color, CAST(SUM(rd.Qty) AS int) qty
    FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
    WHERE rm.ReceiveType = 'Receive'
      AND rm.PoNo IN (SELECT PoNo FROM tblPurOrdDesignMst WHERE ISNULL(Cancel,0)=0 AND ISNULL(Closed,0)=0 AND PoDate >= DATEADD(DAY, -400, CAST(GETDATE() AS DATE)))
    GROUP BY rm.PoNo, rd.DesignNo, rd.Color;
    SELECT ISNULL(s.Name, ISNULL(rm.Supplier,'')) supplier, CAST(SUM(rd.Qty) AS int) qty, COUNT(DISTINCT rm.RecNo) receipts
    FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
    LEFT JOIN tblSupplier s ON s.Code = rm.Supplier
    WHERE rm.ReceiveType = 'Receive'
      AND rm.RecDate >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)
      AND rm.RecDate < DATEADD(DAY, 1, CAST(GETDATE() AS DATE))
    GROUP BY ISNULL(s.Name, ISNULL(rm.Supplier,''))
    ORDER BY SUM(rd.Qty) DESC;
    SELECT ISNULL(NULLIF(LTRIM(RTRIM(m.CategoryName)),''),'(none)') cat,
      COUNT(DISTINCT m.DesignNo) designs,
      CAST(SUM(f.qty) AS int) units,
      CAST(SUM(CASE WHEN f.Location='00100020001' THEN f.qty ELSE 0 END) AS int) central,
      CAST(SUM(CASE WHEN f.Location IN (${SHOP_LIST}) THEN f.qty ELSE 0 END) AS int) shops,
      CAST(SUM(CASE WHEN f.Location='00100010019' THEN f.qty ELSE 0 END) AS int) ecom
    FROM (
      SELECT Location, Barcode, (OpQty+PurQty+StockIn+Adjustment-NetSales-StockOut-Hold) qty
      FROM FinishGoodsStockBalance
    ) f
    JOIN MasterData m ON m.Barcode=f.Barcode
    WHERE f.qty > 0 ${SELL}
    GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(m.CategoryName)),''),'(none)');
  `);

  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const through = day(sets[0]?.[0]?.d);
  const sizeNames = new Map<string, string[]>();
  for (const r of sets[3] || []) {
    sizeNames.set(
      String(r.Code || "").trim(),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => String(r["Size" + i] || "").trim()),
    );
  }
  const got = new Map<string, number>();
  for (const r of sets[4] || []) got.set(`${r.po}|${String(r.design).trim()}|${String(r.color).trim()}`, n(r.qty));

  const lines = new Map<string, Record<string, unknown>[]>();
  for (const r of sets[2] || []) {
    const po = String(r.po);
    const list = lines.get(po) || [];
    list.push(r);
    lines.set(po, list);
  }

  const orders: OpenPo[] = [];
  for (const h of sets[1] || []) {
    const po = String(h.po);
    const names = sizeNames.get(String(h.sizeset || "").trim()) || [];
    const colours: PoColour[] = [];
    let ordered = 0;
    let received = 0;
    const articles = new Set<string>();
    for (const l of lines.get(po) || []) {
      const design = String(l.design || "").trim();
      const color = String(l.color || "").trim();
      const pcs = n(l.pcs);
      const rec = got.get(`${po}|${design}|${color}`) || 0;
      const sizes = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
        .map((i) => {
          const q = n(l["s" + i]);
          if (q <= 0) return "";
          return `${names[i - 1] || "S" + i} ${q}`;
        })
        .filter(Boolean)
        .join(", ");
      const colour = String(l.color_name || color || "—");
      colours.push({ colour: `${design} ${colour}`.trim(), pcs, received: rec, sizes });
      if (design) articles.add(design);
      ordered += pcs;
      received += rec;
    }
    const remaining = Math.max(0, ordered - received);
    if (ordered > 0 && remaining <= 0) continue;
    const eta = day(h.eta);
    orders.push({
      po,
      date: day(h.po_date),
      supplier: String(h.supplier || "").trim(),
      eta,
      overdue: Boolean(eta && eta < through),
      ordered,
      received,
      remaining,
      status: received > 0 ? "Partly received" : "Open",
      articles: [...articles].slice(0, 4).join(", "),
      remarks: String(h.descr || "").trim(),
      colours: colours.slice(0, 8),
    });
  }
  orders.sort((a, b) => (a.date < b.date ? 1 : -1));

  const data: ProductionView = {
    generated: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
    through,
    openCount: orders.length,
    toCome: orders.reduce((s, r) => s + r.remaining, 0),
    overdue: orders.filter((r) => r.overdue).length,
    delivered: (sets[5] || []).reduce((s, r) => s + n(r.qty), 0),
    orders: orders.slice(0, 80),
    receipts: (sets[5] || []).map((r) => ({ supplier: String(r.supplier || "").trim() || "—", pieces: n(r.qty), receipts: n(r.receipts) })),
    stock: (sets[6] || [])
      .map((r) => ({
        category: String(r.cat),
        designs: n(r.designs),
        units: n(r.units),
        central: n(r.central),
        shops: n(r.shops),
        ecom: n(r.ecom),
      }))
      .sort((a, b) => b.units - a.units),
  };
  return data;
}
