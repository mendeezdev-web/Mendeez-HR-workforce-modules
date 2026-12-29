// GTech's sale including GST for the months that have no audited accounts yet, for the GST bridge on Profit and loss.
// The same sales as Finance > Sales (lib/live/finance-sales.ts): shops and e-commerce, net of returns, internal locations left
// out, GiftKarte bills included. Read-only.
import { FRESH_S_10_MIN, INTERNAL, SERVE_STALE, XSALES } from "@/lib/constants";
import { gtechRows } from "@/lib/api/gtech";
import { nextMonth } from "@/lib/finance/gst-bridge";
import { readAuditedMonths } from "@/lib/live/finance-audited";
import { cached } from "@/lib/services/cache";
import { pktToday } from "@/lib/services/dates";
import { sqlText } from "@/lib/services/sql";

/** YYYY-MM to sales, from the month after the last audited one to today (at most 12 months). {} when no accounts are held. */
export async function getOpenSales(): Promise<Record<string, number>> {
  const last = (await readAuditedMonths()).at(-1)?.month;
  if (!last) return {};
  const today = pktToday();
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4, 7)}`;
  const from = nextMonth(last > yearAgo ? last : yearAgo);
  if (from > today.slice(0, 7)) return {};
  return cached(`feed:finance-open-sales:${from}:${today}`, FRESH_S_10_MIN, async () => {
    const rows = await gtechRows(
      `SELECT CONVERT(char(7), s.BillDate, 126) AS month, CAST(SUM(s.NetSale) AS float) AS sales
FROM ${XSALES} s
WHERE s.BillDate >= ${sqlText(`${from}-01`)} AND s.BillDate < DATEADD(DAY, 1, ${sqlText(today)})
  AND s.Location NOT IN (SELECT LocationCode FROM LocationBI WHERE UPPER(LTRIM(RTRIM(ISNULL(BranchName,'')))) IN ${INTERNAL})
GROUP BY CONVERT(char(7), s.BillDate, 126)`,
      180_000,
    );
    return Object.fromEntries(rows.map((r) => [String(r.month), Math.round(Number(r.sales) || 0)]));
  }, SERVE_STALE);
}
