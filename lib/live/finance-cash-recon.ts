import { getPool, gtechRows } from "@/lib/api/gtech";
import { cached, SERVE_STALE } from "@/lib/services/cache";
import { shapeCashRecon, type CashReconRaw, type CashReconShop, type CashReconTotals } from "@/lib/finance/cash-recon";

/**
 * Cash banking, last 30 days, from each shop's daily sales report (GTech tblDailyCashActivity).
 * Port of finance-dashboard/tools/refresh_cashrecon.ps1, which wrote data/cash_recon.json. Definitions in
 * lib/finance/cash-recon.ts.
 */

export const CASH_RECON_DAYS = 30;
const FRESH_S = 10 * 60;

export type CashRecon = {
  generated: string;
  window_days: number;
  shops: CashReconShop[];
  totals: CashReconTotals;
};

async function build(): Promise<CashRecon> {
  await getPool();
  const rows = await gtechRows(
    `WITH agg AS (
  SELECT d.Location AS loc,
    SUM(ISNULL(d.CashSales,0)) AS cash_collected,
    SUM(ISNULL(d.DepositedCashinBank,0)) AS deposited,
    SUM(ISNULL(d.TransferedCashToHO,0)) AS to_ho,
    SUM(ISNULL(d.TransferedCashAgency,0)) AS to_agency,
    SUM(ISNULL(d.TotalExpenses,0)) AS expenses,
    COUNT(*) AS days_reported,
    MAX(d.SaleDate) AS last_day
  FROM tblDailyCashActivity d
  WHERE d.SaleDate >= DATEADD(DAY,-${CASH_RECON_DAYS},CAST(GETDATE() AS DATE)) AND d.SaleDate < DATEADD(DAY,1,CAST(GETDATE() AS DATE))
  GROUP BY d.Location
),
latest AS (
  SELECT Location AS loc, NetAvailableCash AS float_now,
    ROW_NUMBER() OVER (PARTITION BY Location ORDER BY SaleDate DESC) AS rn
  FROM tblDailyCashActivity
  WHERE SaleDate >= DATEADD(DAY,-${CASH_RECON_DAYS},CAST(GETDATE() AS DATE))
)
SELECT a.loc, l.BranchName AS name, a.cash_collected, a.deposited, a.to_ho, a.to_agency, a.expenses,
  a.days_reported, CONVERT(char(10),a.last_day,120) AS last_day, ISNULL(f.float_now,0) AS float_now
FROM agg a LEFT JOIN LocationBI l ON l.LocationCode=a.loc
LEFT JOIN latest f ON f.loc=a.loc AND f.rn=1`,
    90_000,
  );
  const shaped = shapeCashRecon(rows as CashReconRaw[]);
  return {
    generated: new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "),
    window_days: CASH_RECON_DAYS,
    ...shaped,
  };
}

/** Throws when GTech cannot be read. */
export async function getCashRecon(): Promise<CashRecon> {
  return cached("feed:finance-cash-recon", FRESH_S, build, SERVE_STALE);
}
