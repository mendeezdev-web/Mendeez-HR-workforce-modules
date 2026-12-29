import { sqlText } from "@/lib/services/sql";
import { FRESH_S_30_MIN, GIFTKARTE_SINCE, SERVE_STALE } from "@/lib/constants";
import type { GiftkarteFeed, GiftkarteMonth } from "@/lib/types";
import { getPool, gtechRows } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";

/**
 * GiftKarte redemptions per month, from the till. Port of finance-dashboard/tools/refresh_giftkarte.ps1:
 * bills whose POS description starts 'Sales From GiftKarte', since 2025-07-01; net = SalesBI net of the bill;
 * gift part = net - cash (less change) - card, floored at zero.
 */

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function build(): Promise<GiftkarteFeed> {
  await getPool();
  const rows = await gtechRows(
    `SELECT CONVERT(char(7), m.BillDate, 126) AS ym, CONVERT(char(10), m.BillDate, 126) AS d, m.Location AS shop,
  ISNULL(m.CashAmount, 0) - ISNULL(m.ChangeDue, 0) AS cash, ISNULL(m.DRCRAmount, 0) AS card, ISNULL(s.net, 0) AS net
FROM tblPosMst m
LEFT JOIN (SELECT BillNo, SUM(NetSale) AS net FROM SalesBI GROUP BY BillNo) s ON s.BillNo = m.BillNo
WHERE m.Description LIKE 'Sales From GiftKarte%' AND m.BillDate >= ${sqlText(GIFTKARTE_SINCE)}`,
    90_000,
  );
  const months = new Map<string, GiftkarteMonth>();
  for (const r of rows) {
    const ym = String(r.ym ?? "").trim();
    if (!/^\d{4}-\d{2}$/.test(ym)) continue;
    const net = Math.round(num(r.net));
    const gift = Math.max(0, Math.round(net - num(r.cash) - num(r.card)));
    const m = months.get(ym) ?? { month: ym, bills: 0, net_pkr: 0, gift_pkr: 0 };
    m.bills += 1;
    m.net_pkr += net;
    m.gift_pkr += gift;
    months.set(ym, m);
  }
  return {
    generated: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
    since: GIFTKARTE_SINCE,
    bills: rows.length,
    lines: rows.map((r) => ({ d: String(r.d ?? "").slice(0, 10), shop: String(r.shop ?? "").trim(), net: Math.round(num(r.net)) })),
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
  };
}

/** Throws when GTech cannot be read. */
export async function getGiftkarte(): Promise<GiftkarteFeed> {
  return cached("feed:finance-giftkarte", FRESH_S_30_MIN, build, SERVE_STALE);
}
