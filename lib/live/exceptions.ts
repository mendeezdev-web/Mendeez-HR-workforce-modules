// Discount and return outliers per salesperson and per shop over the last 30 full days. Live equivalent of
// finance-dashboard/tools/refresh_exceptions.ps1. Read-only on GTech. Retail only: a bill with no salesperson (e-commerce) is skipped.
import { INTERNAL, SERVE_STALE } from "@/lib/constants";
import { gtechBatch } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";
import { addDays, pktToday } from "@/lib/services/dates";
import { sqlText } from "@/lib/services/sql";
import { buildExceptions, type Exceptions, type PersonSales, type ShopSales } from "@/lib/finance/outliers";

export const EXCEPTION_DAYS = 30;

const text = (v: unknown) => String(v ?? "").trim();
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

async function build(): Promise<Exceptions & { from: string; to: string }> {
  const to = addDays(pktToday(), -1);
  const from = addDays(pktToday(), -EXCEPTION_DAYS);
  const where = `s.BillDate >= ${sqlText(from)} AND s.BillDate < DATEADD(DAY,1,${sqlText(to)})
    AND s.Location NOT IN (SELECT LocationCode FROM LocationBI WHERE UPPER(LTRIM(RTRIM(ISNULL(BranchName,'')))) IN ${INTERNAL})`;
  const [people, shops] = await gtechBatch(
    `SELECT LTRIM(RTRIM(s.SalesPerson)) AS sp, s.Location AS loc, MAX(sm.Name) AS sname,
       CAST(SUM(CASE WHEN s.NetSale > 0 THEN s.NetSale ELSE 0 END) AS float) AS gross,
       CAST(SUM(CASE WHEN s.NetSale > 0 THEN ISNULL(s.TotalDiscount,0) ELSE 0 END) AS float) AS discount,
       CAST(SUM(CASE WHEN s.NetSale < 0 THEN -s.NetSale ELSE 0 END) AS float) AS returns,
       COUNT(DISTINCT s.BillNo) AS bills
     FROM SalesBI s LEFT JOIN tblSalesman sm ON LTRIM(RTRIM(s.SalesPerson)) = LTRIM(RTRIM(sm.Code))
     WHERE ${where} AND s.SalesPerson IS NOT NULL AND LTRIM(RTRIM(s.SalesPerson)) <> ''
     GROUP BY LTRIM(RTRIM(s.SalesPerson)), s.Location;
     SELECT s.Location AS loc, MAX(l.BranchName) AS name,
       CAST(SUM(CASE WHEN s.NetSale > 0 THEN s.NetSale ELSE 0 END) AS float) AS gross,
       CAST(SUM(CASE WHEN s.NetSale < 0 THEN -s.NetSale ELSE 0 END) AS float) AS returns
     FROM SalesBI s LEFT JOIN LocationBI l ON l.LocationCode = s.Location WHERE ${where} GROUP BY s.Location`,
    150_000,
  );
  const names = new Map((shops || []).map((r) => [text(r.loc), text(r.name) || text(r.loc)]));
  // one person across shops is one person: add the shops up, and keep the shop they sold most in
  const by = new Map<string, PersonSales & { best: number }>();
  for (const r of people || []) {
    const code = text(r.sp);
    const gross = n(r.gross);
    const held = by.get(code) ?? { name: text(r.sname) || `#${code}`, code, store: "", gross: 0, discount: 0, returns: 0, bills: 0, best: -1 };
    held.gross += gross;
    held.discount += n(r.discount);
    held.returns += n(r.returns);
    held.bills += n(r.bills);
    if (gross > held.best) {
      held.best = gross;
      held.store = names.get(text(r.loc)) || text(r.loc);
    }
    by.set(code, held);
  }
  const shopRows: ShopSales[] = (shops || []).map((r) => ({ code: text(r.loc), name: text(r.name) || text(r.loc), gross: n(r.gross), returns: n(r.returns) }));
  return { ...buildExceptions([...by.values()], shopRows), from, to };
}

export function getExceptions() {
  return cached("feed:exceptions", 3600, build, SERVE_STALE);
}
