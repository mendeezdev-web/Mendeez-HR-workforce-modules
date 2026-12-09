import { getPool, gtechBatch } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { ONLINE_GAP, windowTouchesOnlineGap } from "@/lib/online-gap";

/**
 * PO accuracy back-test - the port of the [phase3b] slice of
 * finance-dashboard/tools/refresh_planning.ps1, which wrote data/po_accuracy.json.
 *
 * Every design ordered since Jan-2025 whose first receipt is at least 180 days old is scored by what
 * actually sold in the 180 days AFTER that first receipt. Sell-through under 25% is a severe over-order,
 * 25-60% is over, 60-115% is about right, above that is under-ordered. B-grade (-B) designs are excluded.
 * The window rolls forward on every read.
 *
 * Pieces and rupees. Planning only.
 */

const FRESH_MS = 10 * 60_000;
const WINDOW_START = "2025-01-01";

type Raw = Record<string, unknown>;

export type PoAccuracyLine = {
  design_no: string;
  item: string;
  category: string;
  received: number;
  sold_180: number;
  sell_through: number;
  onhand_now: number;
  stuck_value_pkr: number;
  first_rec: string;
  /** Its 180 days touch the months GTech is missing online orders, so sold_180 leaves those online sales out. */
  online_gap?: boolean;
};

export type PoAccuracy = {
  generated: string;
  note: string;
  window_start: string;
  designs: number;
  totals: {
    ordered_pcs: number;
    received_pcs: number;
    sold_180_pcs: number;
    sold_pct: number;
    still_onhand_pcs: number;
    still_onhand_value_pkr: number;
  };
  /** Designs judged whose 180 days touch the online-order gap. Missing on copies saved before this field existed. */
  gap_designs?: number;
  gap_label?: string;
  buckets: Record<string, { label: string; designs: number; received: number; sold: number; stuck_value_pkr: number }>;
  worst_over: PoAccuracyLine[];
  top_under: PoAccuracyLine[];
};

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function whole(value: unknown) {
  return Math.round(num(value));
}

function text(value: unknown, max = 80) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function stamp() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
}

const LABELS: Record<string, string> = {
  severe_over: "Severe over-order (sold <25% in 180d)",
  over: "Over-order (25-60%)",
  about_right: "About right (60-115%)",
  under: "Under-ordered (sold >115% of received)",
};

async function build(): Promise<PoAccuracy> {
  await getPool();
  const [rows] = await gtechBatch(
    `WITH po AS (
  SELECT d.DesignNo, SUM(d.TotalPcs) ordered_pcs, MIN(m.PoDate) first_po
  FROM tblPurOrdDesignMst m JOIN tblPurOrdDesignDtl d ON d.PoNo=m.PoNo
  WHERE ISNULL(m.Cancel,0)=0 AND m.PoDate>='${WINDOW_START}' AND m.PoDate < DATEADD(DAY,-180,CAST(GETDATE() AS DATE))
  GROUP BY d.DesignNo
),
rc AS (
  SELECT rd.DesignNo, SUM(rd.Qty) received_pcs, MIN(rm.RecDate) first_rec
  FROM tblReceiveFinishMst rm JOIN tblReceiveFinishDtl rd ON rd.RecNo=rm.RecNo
  WHERE rm.ReceiveType='Receive' AND rm.PoNo IN (
    SELECT DISTINCT m2.PoNo FROM tblPurOrdDesignMst m2 WHERE ISNULL(m2.Cancel,0)=0 AND m2.PoDate>='${WINDOW_START}' AND m2.PoDate < DATEADD(DAY,-180,CAST(GETDATE() AS DATE)))
  GROUP BY rd.DesignNo
),
u AS (
  SELECT BillDate, Barcode, Qty FROM SalesBI
  UNION ALL
  SELECT BookingDate, SKU, Qty FROM tbl_oe_orders WHERE BookingDate IS NOT NULL
),
sold AS (
  SELECT m.DesignNo, CAST(SUM(u.Qty) AS float) sold_180
  FROM u JOIN MasterData m ON m.Barcode=u.Barcode
  JOIN rc ON rc.DesignNo=m.DesignNo
  WHERE u.BillDate >= rc.first_rec AND u.BillDate < DATEADD(DAY,180,rc.first_rec)
  GROUP BY m.DesignNo
),
oh AS (
  SELECT m.DesignNo, SUM(CAST(f.OpQty+f.PurQty+f.StockIn+f.Adjustment-f.NetSales-f.StockOut-f.Hold AS float)) onhand
  FROM FinishGoodsStockBalance f JOIN MasterData m ON m.Barcode=f.Barcode GROUP BY m.DesignNo
),
pc AS ( SELECT DesignNo, MAX(ISNULL(PrimeCost,0)) prime, MAX(ISNULL(ItemName,'')) item, MAX(ISNULL(CategoryName,'')) cat, MAX(ISNULL(DesignDesc,'')) dd FROM MasterData GROUP BY DesignNo )
SELECT po.DesignNo, pc.dd, pc.item, pc.cat, po.ordered_pcs, ISNULL(rc.received_pcs,0) received_pcs,
  CONVERT(varchar(10),rc.first_rec,23) first_rec, ISNULL(s.sold_180,0) sold_180, ISNULL(oh.onhand,0) onhand_now, pc.prime
FROM po
LEFT JOIN rc ON rc.DesignNo=po.DesignNo
LEFT JOIN sold s ON s.DesignNo=po.DesignNo
LEFT JOIN oh ON oh.DesignNo=po.DesignNo
LEFT JOIN pc ON pc.DesignNo=po.DesignNo
WHERE po.DesignNo IS NOT NULL AND LTRIM(RTRIM(po.DesignNo))<>'';`,
    180_000,
  );

  const totals = { ordered: 0, received: 0, sold: 0, onhand: 0, onhandValue: 0 };
  const buckets: Record<string, { label: string; designs: number; received: number; sold: number; stuck_value_pkr: number }> = {};
  for (const key of Object.keys(LABELS)) buckets[key] = { label: LABELS[key], designs: 0, received: 0, sold: 0, stuck_value_pkr: 0 };
  let judged = 0;
  let gapDesigns = 0;
  const severeOrOver: PoAccuracyLine[] = [];
  const under: PoAccuracyLine[] = [];

  for (const raw of (rows || []) as Raw[]) {
    const received = whole(raw.received_pcs);
    const firstRec = text(raw.first_rec, 10);
    if (received <= 0 || !firstRec) continue;
    if (/-B\s*$/.test(String(raw.dd ?? ""))) continue;
    const sold = whole(raw.sold_180);
    const through = sold / received;
    totals.ordered += whole(raw.ordered_pcs);
    totals.received += received;
    totals.sold += sold;
    const onHand = Math.max(0, whole(raw.onhand_now));
    const stuck = Math.round(onHand * num(raw.prime));
    totals.onhand += onHand;
    totals.onhandValue += stuck;
    judged += 1;
    const onlineGap = windowTouchesOnlineGap(firstRec, 180);
    if (onlineGap) gapDesigns += 1;

    const line: PoAccuracyLine = {
      design_no: text(raw.DesignNo, 40),
      item: text(raw.item, 80),
      category: text(raw.cat, 40),
      received,
      sold_180: sold,
      sell_through: Math.round(through * 100) / 100,
      onhand_now: onHand,
      stuck_value_pkr: stuck,
      first_rec: firstRec,
      online_gap: onlineGap,
    };
    const key = through < 0.25 ? "severe_over" : through < 0.6 ? "over" : through <= 1.15 ? "about_right" : "under";
    const bucket = buckets[key];
    bucket.designs += 1;
    bucket.received += received;
    bucket.sold += sold;
    bucket.stuck_value_pkr += stuck;
    if (key === "severe_over" || key === "over") severeOrOver.push(line);
    else if (key === "under") under.push(line);
  }

  severeOrOver.sort((a, b) => b.stuck_value_pkr - a.stuck_value_pkr || b.received - a.received);
  under.sort((a, b) => (b.sold_180 - b.received) - (a.sold_180 - a.received) || b.sold_180 - a.sold_180);

  return {
    generated: stamp(),
    note: `Every design ordered since Jan-2025 whose first receipt is at least 180 days old, scored by units sold in the 180 days after that first receipt (network, retail and e-commerce). GTech is missing online orders from ${ONLINE_GAP.label}: designs whose 180 days touch those months are flagged, and their missing online sales are not estimated. Under 25% is a severe over-order, 25-60% is over, 60-115% is about right, above that is under-ordered. B-grade designs are excluded. The window rolls forward daily.`,
    window_start: WINDOW_START,
    gap_designs: gapDesigns,
    gap_label: ONLINE_GAP.label,
    designs: judged,
    totals: {
      ordered_pcs: totals.ordered,
      received_pcs: totals.received,
      sold_180_pcs: totals.sold,
      sold_pct: totals.received ? Math.round((1000 * totals.sold) / totals.received) / 10 : 0,
      still_onhand_pcs: totals.onhand,
      still_onhand_value_pkr: totals.onhandValue,
    },
    buckets,
    worst_over: severeOrOver.slice(0, 25),
    top_under: under.slice(0, 25),
  };
}

export async function getPoAccuracyFeed(): Promise<PoAccuracy> {
  return cached("feed:po-accuracy", FRESH_MS / 1000, build, SERVE_STALE);
}
