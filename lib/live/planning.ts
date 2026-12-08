import { getPool } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { SHOPS } from "@/lib/shops";

const FRESH_MS = 60_000;
const CENTRAL = "00100020001";
const ECOM = "00100010019";
const SHOP_CODES = new Set<string>(SHOPS.map((s) => s.code));
const LOCS = [...SHOPS.map((s) => s.code), CENTRAL, ECOM].map((c) => `'${c}'`).join(",");
const SELL = `
  AND ISNULL(m.NotforSale,0)=0
  AND ISNULL(m.CoBrandName,'')<>'Shopping Bags'
  AND ISNULL(m.CategoryName,'') NOT IN ('Hanger','Hangers','Packaging','Fixture','Fixtures','Mannequin','Display','Carry Bag','Stationery','Papper Bags')
  AND LTRIM(RTRIM(ISNULL(m.BrandName,''))) NOT IN ('Jevele','TWH','Jewele (UAE)','Zoto','ZipZaa')
  AND m.DesignNo NOT LIKE '%REJ%' AND m.DesignNo NOT LIKE '%[0-9]B'
  AND ISNULL(m.DesignDesc,'') NOT LIKE '%reject%' AND ISNULL(m.DesignDesc,'') NOT LIKE '%-B'`;
const GIFT = " AND s.BillNo NOT IN (SELECT BillNo FROM tblPosMst WHERE Description LIKE 'Sales From GiftKarte%')";

export type Move = { design: string; colour: string; from: string; to: string; units: number; why: string };
export type Restock = { design: string; category: string; onHand: number; sold30: number; gap: number };
export type Slow = { shop: string; design: string; colour: string; units: number; category: string };
export type SizeGap = { shop: string; design: string; missing: string };
export type Issue = { no: string; date: string; from: string; to: string; units: number };

export type PlanningView = {
  generated: string;
  moves: Move[];
  restock: Restock[];
  slow: Slow[];
  sizes: SizeGap[];
  recent: Issue[];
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

const names: Record<string, string> = {
  ...Object.fromEntries(SHOPS.map((s) => [s.code, s.name])),
  [CENTRAL]: "Central warehouse",
  [ECOM]: "E-commerce",
};

function place(code: string) {
  return names[code] || code;
}

type Cell = { loc: string; design: string; colour: string; cat: string; cobrand: string; oh: number; sizes: Set<string>; s30: number; s90: number };

async function build(): Promise<PlanningView> {
  const db = await getPool();
  const request = db.request();
  request.timeout = 120000;
  const batch = await request.query(`
    SELECT f.Location loc, m.DesignNo design, ISNULL(NULLIF(LTRIM(RTRIM(m.ColorName)),''),'-') colour,
      ISNULL(NULLIF(LTRIM(RTRIM(m.Sizes)),''),'-') sz, ISNULL(m.CategoryName,'') cat, ISNULL(m.CoBrandName,'') cobrand,
      CAST(SUM(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold) AS int) oh
    FROM FinishGoodsStockBalance f JOIN MasterData m ON m.Barcode=f.Barcode
    WHERE f.Location IN (${LOCS}) AND ISNULL(m.DesignNo,'')<>'' ${SELL}
    GROUP BY f.Location, m.DesignNo, ISNULL(NULLIF(LTRIM(RTRIM(m.ColorName)),''),'-'), ISNULL(NULLIF(LTRIM(RTRIM(m.Sizes)),''),'-'), m.CategoryName, m.CoBrandName
    HAVING SUM(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold) > 0;
    SELECT s.Location loc, m.DesignNo design, ISNULL(NULLIF(LTRIM(RTRIM(m.ColorName)),''),'-') colour,
      CAST(SUM(CASE WHEN s.BillDate>=DATEADD(DAY,-30,CAST(GETDATE() AS DATE)) AND s.Qty>0 THEN s.Qty ELSE 0 END) AS int) s30,
      CAST(SUM(CASE WHEN s.Qty>0 THEN s.Qty ELSE 0 END) AS int) s90
    FROM SalesBI s JOIN MasterData m ON m.Barcode=s.Barcode
    WHERE s.Location IN (${LOCS}) AND ISNULL(m.DesignNo,'')<>''
      AND s.BillDate>=DATEADD(DAY,-90,CAST(GETDATE() AS DATE)) AND s.BillDate<=CAST(GETDATE() AS DATE) ${SELL} ${GIFT}
    GROUP BY s.Location, m.DesignNo, ISNULL(NULLIF(LTRIM(RTRIM(m.ColorName)),''),'-');
    SELECT m.LocationTo loc, d.DesignNo design, DATEDIFF(DAY, MIN(m.ReceiveDate), CAST(GETDATE() AS DATE)) age
    FROM tblTransferReceiveDesignMst m JOIN tblTransferReceiveDesignDtl d ON d.ReceiveNo=m.ReceiveNo
    WHERE m.LocationTo IN (${LOCS}) AND ISNULL(d.DesignNo,'')<>''
    GROUP BY m.LocationTo, d.DesignNo;
    SELECT TOP 40 m.IssueNo no, CONVERT(char(10), m.IssueDate, 126) d, m.LocationFrm frm, m.LocationTo dest, CAST(SUM(t.Qty) AS int) units
    FROM tblTransferIssueDesignMst m JOIN tblTransferIssueDesignDtl t ON t.IssueNo=m.IssueNo
    WHERE ISNULL(m.Cancel,0)<>1 AND m.IssueDate>=DATEADD(DAY,-30,CAST(GETDATE() AS DATE))
    GROUP BY m.IssueNo, m.IssueDate, m.LocationFrm, m.LocationTo
    ORDER BY m.IssueDate DESC;
  `);

  const sets = (batch.recordsets || []) as Record<string, unknown>[][];
  const cells = new Map<string, Cell>();
  const cell = (loc: string, design: string, colour: string) => {
    const key = `${loc}|${design}|${colour}`;
    let row = cells.get(key);
    if (!row) {
      row = { loc, design, colour, cat: "", cobrand: "", oh: 0, sizes: new Set(), s30: 0, s90: 0 };
      cells.set(key, row);
    }
    return row;
  };
  for (const r of sets[0] || []) {
    const row = cell(String(r.loc).trim(), String(r.design).trim(), String(r.colour).trim());
    row.oh += n(r.oh);
    row.cat = row.cat || String(r.cat || "").trim();
    row.cobrand = row.cobrand || String(r.cobrand || "").trim();
    const sz = String(r.sz || "").trim();
    if (sz) row.sizes.add(sz);
  }
  for (const r of sets[1] || []) {
    const row = cell(String(r.loc).trim(), String(r.design).trim(), String(r.colour).trim());
    row.s30 += n(r.s30);
    row.s90 += n(r.s90);
  }
  const arrived = new Map<string, number>();
  for (const r of sets[2] || []) arrived.set(`${String(r.loc).trim()}|${String(r.design).trim()}`, n(r.age));

  const perfume = (cat: string) => cat.toLowerCase().includes("perfume");
  const paras = (name: string) => name.toLowerCase().includes("paras");
  const net = new Map<string, { oh: number; s30: number; cat: string; cobrand: string }>();
  for (const row of cells.values()) {
    const cur = net.get(row.design) || { oh: 0, s30: 0, cat: row.cat, cobrand: row.cobrand };
    cur.oh += row.oh;
    if (row.loc !== ECOM) cur.s30 += row.s30;
    cur.cat = cur.cat || row.cat;
    cur.cobrand = cur.cobrand || row.cobrand;
    net.set(row.design, cur);
  }
  const moves: Move[] = [];
  const slow: Slow[] = [];
  const used = new Set<string>();

  for (const row of cells.values()) {
    if (!SHOP_CODES.has(row.loc) || row.oh <= 0 || row.s90 > 0) continue;
    const age = arrived.get(`${row.loc}|${row.design}`);
    if (age != null && age < 45) continue;
    slow.push({ shop: place(row.loc), design: row.design, colour: row.colour, units: row.oh, category: row.cat });
    moves.push({ design: row.design, colour: row.colour, from: place(row.loc), to: place(CENTRAL), units: row.oh, why: "No sale in 90 days. The whole colour comes back." });
    used.add(`${row.loc}|${row.design}|${row.colour}`);
    row.oh = 0;
  }
  slow.sort((a, b) => b.units - a.units);

  const receivers = [...cells.values()].filter((r) => SHOP_CODES.has(r.loc) && r.s30 >= 2 && r.oh < r.s30);
  receivers.sort((a, b) => b.s30 - a.s30);
  for (const need of receivers) {
    let gap = need.s30 - need.oh;
    const donors = [...cells.values()]
      .filter((d) => d.design === need.design && d.colour === need.colour && d.loc !== need.loc && d.loc !== ECOM && d.oh > 0 && !used.has(`${d.loc}|${d.design}|${d.colour}`))
      .sort((a, b) => (a.loc === CENTRAL ? -1 : 1) - (b.loc === CENTRAL ? -1 : 1) || a.s30 - b.s30);
    for (const donor of donors) {
      if (gap <= 0) break;
      if (SHOP_CODES.has(donor.loc) && perfume(donor.cat) && donor.oh <= 4) continue;
      if (donor.oh > gap) continue;
      moves.push({ design: need.design, colour: need.colour, from: place(donor.loc), to: place(need.loc), units: donor.oh, why: "The shop is under a month of its own sales. The colour moves whole, once." });
      gap -= donor.oh;
      donor.oh = 0;
      used.add(`${donor.loc}|${donor.design}|${donor.colour}`);
    }
  }

  const restock = [...net.entries()]
    .filter(([, v]) => v.s30 >= 4 && v.oh < v.s30 * 1.5 && !paras(v.cobrand))
    .map(([design, v]) => ({ design, category: v.cat, onHand: v.oh, sold30: v.s30, gap: Math.ceil(v.s30 * 1.5 - v.oh) }))
    .sort((a, b) => b.gap - a.gap)
    .slice(0, 40);

  const sizes: SizeGap[] = [];
  const byShopDesign = new Map<string, { shop: string; design: string; sizes: Set<string>; selling: boolean }>();
  for (const row of cells.values()) {
    if (!SHOP_CODES.has(row.loc)) continue;
    const key = `${row.loc}|${row.design}`;
    const cur = byShopDesign.get(key) || { shop: place(row.loc), design: row.design, sizes: new Set<string>(), selling: false };
    row.sizes.forEach((sz) => cur.sizes.add(sz));
    if (row.s30 > 0) cur.selling = true;
    byShopDesign.set(key, cur);
  }
  for (const [key, shop] of byShopDesign) {
    if (!shop.selling) continue;
    const design = key.split("|")[1];
    const central = [...cells.values()].filter((c) => c.loc === CENTRAL && c.design === design);
    const missing = new Set<string>();
    for (const c of central) for (const sz of c.sizes) if (!shop.sizes.has(sz)) missing.add(sz);
    if (missing.size) sizes.push({ shop: shop.shop, design: shop.design, missing: [...missing].slice(0, 8).join(", ") });
  }

  const data: PlanningView = {
    generated: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
    moves: moves.slice(0, 80),
    restock,
    slow: slow.slice(0, 60),
    sizes: sizes.slice(0, 60),
    recent: (sets[3] || []).map((r) => ({
      no: String(r.no),
      date: day(r.d),
      from: place(String(r.frm || "").trim()),
      to: place(String(r.dest || "").trim()),
      units: n(r.units),
    })),
  };
  return data;
}

export async function getPlanning(): Promise<PlanningView> {
  return cached("planning", FRESH_MS / 1000, build, SERVE_STALE);
}
