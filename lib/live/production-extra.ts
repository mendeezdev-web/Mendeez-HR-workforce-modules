import { getPool } from "@/lib/api/gtech";
import { cached, invalidate, SERVE_STALE } from "@/lib/services/cache";
import { allDecisions, type PoDecision } from "@/lib/records/po-decisions";

const FRESH_MS = 60_000;
const MATERIAL_KEY = "feed:production-extra:material";

export type StageRow = {
  po: string;
  date: string;
  supplier: string;
  pieces: number;
  received: number;
  by: string;
  first: string;
  second: string;
  finalized: boolean;
  stage: string;
  status: string;
};

export type MatPo = {
  po: string;
  date: string;
  supplier: string;
  eta: string;
  ordered: number;
  received: number;
  remaining: number;
  unit: string;
  items: string;
  status: string;
  overdue: boolean;
  approval: string;
  decision: string;
};

export type CardRow = { card: string; date: string; age: number; unit: string; design: string; colour: string; required: number; received: number; remaining: number };
export type FabricRow = { name: string; colour: string; grade: string; onHand: number; received: number; issued: number };
export type TrimRow = { code: string; name: string; group: string; unit: string; onHand: number; received: number; issued: number; toProduction: number; toOther: number };

function n(v: unknown) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}
function day(v: unknown) {
  if (v == null || v === "") return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}
function setsOf(batch: { recordsets?: unknown }) {
  return (batch.recordsets || []) as Record<string, unknown>[][];
}
async function q(sql: string) {
  const db = await getPool();
  const request = db.request();
  request.timeout = 120000;
  return setsOf(await request.query(sql));
}

function stageOf(fa: number, sa: number) {
  if (sa) return "Approved";
  if (fa) return "Awaiting second approval";
  return "Awaiting first approval";
}

export async function getStages(): Promise<StageRow[]> {
  return cached("feed:production-extra:stages", FRESH_MS / 1000, buildStages, SERVE_STALE);
}

async function buildStages(): Promise<StageRow[]> {
  const sets = await q(`
    SELECT CONVERT(char(10), CAST(GETDATE() AS DATE), 126) today;
    SELECT m.PoNo po, CONVERT(char(10), m.PoDate, 126) po_date, ISNULL(s.Name, m.Supplier) supplier,
      ISNULL(m.GeneratedBy,'') generated_by, ISNULL(m.Finalized,0) finalized,
      ISNULL(m.FirstApproval,0) fa, ISNULL(m.FirstApprovalUser,'') fa_user, CONVERT(char(10), m.FirstApprovalDate, 126) fa_date,
      ISNULL(m.SecondApproval,0) sa, ISNULL(m.SecondApprovalUser,'') sa_user, CONVERT(char(10), m.SecondApprovalDate, 126) sa_date,
      ISNULL(m.Closed,0) closed, ISNULL(m.Cancel,0) cancel,
      CAST(SUM(ISNULL(d.TotalPcs,0)) AS int) ordered
    FROM tblPurOrdDesignMst m
    LEFT JOIN tblPurOrdDesignDtl d ON d.PoNo = m.PoNo
    LEFT JOIN tblSupplier s ON s.Code = m.Supplier
    WHERE ISNULL(m.Cancel,0)=0 AND m.PoDate >= DATEADD(DAY, -400, CAST(GETDATE() AS DATE))
    GROUP BY m.PoNo, m.PoDate, s.Name, m.Supplier, m.GeneratedBy, m.Finalized, m.FirstApproval, m.FirstApprovalUser, m.FirstApprovalDate,
      m.SecondApproval, m.SecondApprovalUser, m.SecondApprovalDate, m.Closed, m.Cancel;
    SELECT rm.PoNo po, CAST(SUM(rd.Qty) AS int) qty
    FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
    WHERE rm.ReceiveType = 'Receive'
      AND rm.PoNo IN (SELECT PoNo FROM tblPurOrdDesignMst WHERE ISNULL(Cancel,0)=0 AND PoDate >= DATEADD(DAY, -400, CAST(GETDATE() AS DATE)))
    GROUP BY rm.PoNo;
  `);
  const got = new Map<string, number>();
  for (const r of sets[2] || []) got.set(String(r.po), n(r.qty));
  const rows = (sets[1] || [])
    .map((r) => {
      const ordered = n(r.ordered);
      const received = got.get(String(r.po)) || 0;
      const closed = n(r.closed) !== 0;
      const status = closed ? "Closed" : ordered > 0 && received >= ordered ? "Received" : received > 0 ? "Partly received" : "Open";
      return {
        po: String(r.po),
        date: day(r.po_date),
        supplier: String(r.supplier || "").trim(),
        pieces: ordered,
        received,
        by: String(r.generated_by || "").trim(),
        first: n(r.fa) ? `${String(r.fa_user || "").trim()} ${day(r.fa_date)}`.trim() : "—",
        second: n(r.sa) ? `${String(r.sa_user || "").trim()} ${day(r.sa_date)}`.trim() : "—",
        finalized: n(r.finalized) !== 0,
        stage: stageOf(n(r.fa), n(r.sa)),
        status,
      };
    })
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  return rows;
}

function finish(rows: Record<string, unknown>[], lines: Map<string, string[]>, got: Map<string, number>, kind: "fabric" | "trims", today: string, decisions: Record<string, PoDecision>) {
  return rows.map((h) => {
    const po = String(h.po);
    const ordered = n(h.ordered);
    const received = Math.min(ordered, got.get(po) || 0);
    const remaining = Math.max(0, ordered - received);
    const cancel = n(h.cancel) !== 0;
    const closed = n(h.closed) !== 0;
    const status = cancel ? "Cancelled" : closed ? "Closed" : ordered > 0 && received >= ordered - 0.005 ? "Received" : received > 0 ? "Partly received" : "Open";
    const eta = day(h.eta);
    const decision = decisions[`${kind}|${po}`];
    return {
      po,
      date: day(h.po_date),
      supplier: String(h.supplier || "").trim(),
      eta,
      ordered,
      received,
      remaining,
      unit: String(h.uom || "").trim(),
      items: (lines.get(po) || []).slice(0, 3).join("; "),
      status,
      overdue: (status === "Open" || status === "Partly received") && Boolean(eta && eta < today),
      approval: stageOf(n(h.fa), n(h.sa)),
      decision: decision ? `${decision.status.replace("_", " ")} · ${decision.at}` : "",
    };
  });
}

export async function getMaterialPos(): Promise<{ at: number; fabric: MatPo[]; trims: MatPo[] }> {
  return cached(MATERIAL_KEY, FRESH_MS / 1000, buildMaterialPos, SERVE_STALE);
}

async function buildMaterialPos(): Promise<{ at: number; fabric: MatPo[]; trims: MatPo[] }> {
  const sets = await q(`
    SELECT CONVERT(char(10), CAST(GETDATE() AS DATE), 126) today;
    SELECT m.PoNo po, CONVERT(char(10), m.PODate, 126) po_date, ISNULL(s.Name, m.Supplier) supplier,
      CONVERT(char(10), m.ETA, 126) eta, ISNULL(m.FirstApproval,0) fa, ISNULL(m.SecondApproval,0) sa,
      ISNULL(m.Closed,0) closed, ISNULL(m.Cancel,0) cancel, CAST(SUM(d.Qty) AS float) ordered, MAX(ISNULL(a.Uom,'')) uom
    FROM tblPurOrdFabricMst m
    LEFT JOIN tblPurOrdFabricDtl d ON d.PoNo = m.PoNo
    LEFT JOIN tblSupplier s ON s.Code = m.Supplier
    LEFT JOIN tblArticleFile a ON a.Code = d.Article
    WHERE m.PODate >= DATEADD(DAY, -400, CAST(GETDATE() AS DATE))
    GROUP BY m.PoNo, m.PODate, s.Name, m.Supplier, m.ETA, m.FirstApproval, m.SecondApproval, m.Closed, m.Cancel;
    SELECT d.PoNo po, ISNULL(a.Name, d.Article) name, ISNULL(d.Color,'') color, CAST(SUM(d.Qty) AS float) qty
    FROM tblPurOrdFabricDtl d JOIN tblPurOrdFabricMst m ON m.PoNo = d.PoNo
    LEFT JOIN tblArticleFile a ON a.Code = d.Article
    WHERE m.PODate >= DATEADD(DAY, -400, CAST(GETDATE() AS DATE))
    GROUP BY d.PoNo, a.Name, d.Article, d.Color;
    SELECT g.PoNo po, CAST(SUM(g.Qty) AS float) qty
    FROM tblGRNFabricDtl g
    WHERE g.PoNo IN (SELECT PoNo FROM tblPurOrdFabricMst WHERE PODate >= DATEADD(DAY, -400, CAST(GETDATE() AS DATE)))
    GROUP BY g.PoNo;
    SELECT m.PoNo po, CONVERT(char(10), m.PoDate, 126) po_date, ISNULL(s.Name, m.Supplier) supplier,
      CONVERT(char(10), m.ETA, 126) eta, ISNULL(m.FirstApproval,0) fa, ISNULL(m.SecondApproval,0) sa,
      ISNULL(m.Closed,0) closed, ISNULL(m.Cancel,0) cancel, CAST(SUM(d.Qty) AS float) ordered, MAX(ISNULL(pm.UoM,'')) uom
    FROM tblPurOrdProductMst m
    LEFT JOIN tblPurOrdProductDtl d ON d.PoNo = m.PoNo
    LEFT JOIN tblSupplier s ON s.Code = m.Supplier
    LEFT JOIN tblProductMaster pm ON pm.ProductCode = d.ProductCode
    WHERE m.PoDate >= DATEADD(DAY, -400, CAST(GETDATE() AS DATE))
    GROUP BY m.PoNo, m.PoDate, s.Name, m.Supplier, m.ETA, m.FirstApproval, m.SecondApproval, m.Closed, m.Cancel;
    SELECT d.PoNo po, ISNULL(pm.ProductName, d.ProductCode) name, CAST(SUM(d.Qty) AS float) qty
    FROM tblPurOrdProductDtl d JOIN tblPurOrdProductMst m ON m.PoNo = d.PoNo
    LEFT JOIN tblProductMaster pm ON pm.ProductCode = d.ProductCode
    WHERE m.PoDate >= DATEADD(DAY, -400, CAST(GETDATE() AS DATE))
    GROUP BY d.PoNo, pm.ProductName, d.ProductCode;
    SELECT g.PoNo po, CAST(SUM(g.Qty) AS float) qty
    FROM tblGRNProductDtl g
    WHERE g.PoNo IN (SELECT PoNo FROM tblPurOrdProductMst WHERE PoDate >= DATEADD(DAY, -400, CAST(GETDATE() AS DATE)))
    GROUP BY g.PoNo;
  `);
  const today = day(sets[0]?.[0]?.today);
  const fl = new Map<string, string[]>();
  for (const r of sets[2] || []) {
    const list = fl.get(String(r.po)) || [];
    list.push(`${String(r.name || "").trim()} ${String(r.color || "").trim()} ${n(r.qty)}`.trim());
    fl.set(String(r.po), list);
  }
  const fg = new Map<string, number>();
  for (const r of sets[3] || []) fg.set(String(r.po), n(r.qty));
  const tl = new Map<string, string[]>();
  for (const r of sets[5] || []) {
    const list = tl.get(String(r.po)) || [];
    list.push(`${String(r.name || "").trim()} ${n(r.qty)}`);
    tl.set(String(r.po), list);
  }
  const tg = new Map<string, number>();
  for (const r of sets[6] || []) tg.set(String(r.po), n(r.qty));
  const decisions = await allDecisions();
  const fabric = finish(sets[1] || [], fl, fg, "fabric", today, decisions).sort((a, b) => (a.date < b.date ? 1 : -1));
  const trims = finish(sets[4] || [], tl, tg, "trims", today, decisions).sort((a, b) => (a.date < b.date ? 1 : -1));
  return { at: Date.now(), fabric, trims };
}

export function clearMaterialPos() {
  invalidate(MATERIAL_KEY);
}

export async function getCards(): Promise<CardRow[]> {
  return cached("feed:production-extra:cards", FRESH_MS / 1000, buildCards, SERVE_STALE);
}

async function buildCards(): Promise<CardRow[]> {
  const sets = await q(`
    SELECT c.EntryNo card, CONVERT(char(10), c.EntryDate, 126) d, DATEDIFF(DAY, c.EntryDate, CAST(GETDATE() AS DATE)) age,
      ISNULL(s.Name, '') unit, c.DesignNo design, ISNULL(c.ColorName,'') colour, ISNULL(c.Color,'') col, CAST(ISNULL(c.Total,0) AS int) req
    FROM ProductionCard c
    LEFT JOIN (SELECT d.ProdCardNo, MIN(m.Supplier) Supplier FROM tblPurOrdDyeingDtl d JOIN tblPurOrdDyeingMst m ON m.PoNo = d.PoNo GROUP BY d.ProdCardNo) w
      ON w.ProdCardNo = c.EntryNo
    LEFT JOIN tblSupplier s ON s.Code = w.Supplier
    WHERE c.EntryDate >= DATEADD(DAY, -400, CAST(GETDATE() AS DATE)) AND ISNULL(c.Total,0) > 0
    ORDER BY c.EntryDate;
    SELECT rd.DesignNo design, ISNULL(rd.Color,'') col, CONVERT(char(10), rm.RecDate, 126) d, CAST(SUM(rd.Qty) AS int) qty
    FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo = rm.RecNo
    WHERE rm.ReceiveType = 'Receive' AND rm.PoNo LIKE 'CND%' AND rm.RecDate >= DATEADD(DAY, -400, CAST(GETDATE() AS DATE))
    GROUP BY rd.DesignNo, rd.Color, CONVERT(char(10), rm.RecDate, 126)
    ORDER BY CONVERT(char(10), rm.RecDate, 126);
  `);
  const pool = new Map<string, { d: string; qty: number }[]>();
  for (const r of sets[1] || []) {
    const key = `${String(r.design).trim()}|${String(r.col).trim()}`;
    const list = pool.get(key) || [];
    list.push({ d: day(r.d), qty: n(r.qty) });
    pool.set(key, list);
  }
  const rows: CardRow[] = [];
  for (const c of sets[0] || []) {
    const key = `${String(c.design).trim()}|${String(c.col).trim()}`;
    let need = n(c.req);
    let got = 0;
    const cardDate = day(c.d);
    for (const p of pool.get(key) || []) {
      if (need <= 0) break;
      if (p.d < cardDate || p.qty <= 0) continue;
      const take = Math.min(need, p.qty);
      need -= take;
      got += take;
      p.qty -= take;
    }
    if (need <= 0) continue;
    rows.push({
      card: String(c.card),
      date: cardDate,
      age: n(c.age),
      unit: String(c.unit || "").trim() || "—",
      design: String(c.design || "").trim(),
      colour: String(c.colour || "").trim(),
      required: n(c.req),
      received: got,
      remaining: need,
    });
  }
  return rows;
}

export async function getCloth(): Promise<{ at: number; fabric: FabricRow[]; trims: TrimRow[] }> {
  return cached("feed:production-extra:cloth", FRESH_MS / 1000, buildCloth, SERVE_STALE);
}

async function buildCloth(): Promise<{ at: number; fabric: FabricRow[]; trims: TrimRow[] }> {
  const sets = await q(`
    SELECT ISNULL(f.ArticleName,'') name, ISNULL(f.ColorName, f.Color) colour, ISNULL(f.Grade,'') grade,
      CAST(SUM(ISNULL(f.RecQty,0)) AS float) rec, CAST(SUM(ISNULL(f.AllocQty,0)) AS float) iss, CAST(SUM(ISNULL(f.BalQty,0)) AS float) bal
    FROM FabricAllocateBalance f
    GROUP BY f.ArticleName, ISNULL(f.ColorName, f.Color), f.Grade
    HAVING SUM(ISNULL(f.BalQty,0)) <> 0;
    SELECT b.ProductCode code, MIN(ISNULL(m.ProductName, b.ProductName)) name, MIN(ISNULL(m.GroupProduct,'')) grp, MIN(ISNULL(m.UoM,'')) uom,
      CAST(SUM(ISNULL(b.GRNQty,0)) AS float) rec, CAST(SUM(ISNULL(b.AllocQty,0)) AS float) iss
    FROM ProductBalance b JOIN tblProductMaster m ON m.ProductCode = b.ProductCode
    WHERE m.GroupProduct LIKE '03%' OR m.GroupProduct LIKE '04%'
    GROUP BY b.ProductCode;
    SELECT d.ProductCode code,
      CAST(SUM(CASE WHEN ISNULL(m.ProductionCardNo,'')<>'' THEN d.Qty ELSE 0 END) AS float) prod,
      CAST(SUM(CASE WHEN ISNULL(m.ProductionCardNo,'')='' THEN d.Qty ELSE 0 END) AS float) other
    FROM tblIssueProductMst m JOIN tblIssueProductDtl d ON d.IssNo = m.IssNo
    WHERE m.IssDate >= DATEADD(DAY, -90, CAST(GETDATE() AS DATE))
    GROUP BY d.ProductCode;
  `);
  const issued = new Map<string, { prod: number; other: number }>();
  for (const r of sets[2] || []) issued.set(String(r.code).trim(), { prod: n(r.prod), other: n(r.other) });
  const fabric = (sets[0] || [])
    .map((r) => ({ name: String(r.name || "").trim() || "—", colour: String(r.colour || "").trim(), grade: String(r.grade || "").trim(), onHand: n(r.bal), received: n(r.rec), issued: n(r.iss) }))
    .sort((a, b) => b.onHand - a.onHand)
    .slice(0, 120);
  const trims = (sets[1] || [])
    .map((r) => {
      const code = String(r.code).trim();
      const grp = String(r.grp || "");
      const move = issued.get(code) || { prod: 0, other: 0 };
      return {
        code,
        name: String(r.name || "").trim(),
        group: grp.startsWith("04") ? "Packaging" : "Trims",
        unit: String(r.uom || "").trim(),
        onHand: n(r.rec) - n(r.iss),
        received: n(r.rec),
        issued: n(r.iss),
        toProduction: move.prod,
        toOther: move.other,
      };
    })
    .filter((r) => r.onHand !== 0)
    .sort((a, b) => b.onHand - a.onHand)
    .slice(0, 150);
  return { at: Date.now(), fabric, trims };
}
