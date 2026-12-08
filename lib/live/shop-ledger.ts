// Shop ledger reconciliation, read live (finance spec "Shop recon DB 4").
//  * Ledger side: GTech's trial balance for each single day (GL API), the Trade Debtors - Local Customers account by sector.
//  * Sales side: SalesBI per shop and day (sales and returns, incl. GST, the same basis as the rest of the dashboard), with
//    the cash and card split from the POS bills; for e-commerce, GTech's own e-com invoices (goods delivery notes) per
//    customer and day.
// Server-only. A past day's trial balance is kept for 6 hours, today's for 5 minutes.

import { gtechBatch } from "@/lib/api/gtech";
import { glConfigured, glTrialRows } from "@/lib/api/gl";
import { cached } from "@/lib/services/cache";
import { pktToday } from "@/lib/services/dates";
import { DEBTORS_GL, ECOM_SECTOR, LEDGER_ACCOUNTS, compareDay, daysBetween, type DayLedger, type DaySales, type ReconRow } from "@/lib/finance/shop-ledger";

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v: unknown) => String(v ?? "").trim();

/** One day's debtor postings by sector, from the GL API. */
async function ledgerDay(day: string): Promise<Map<string, DayLedger>> {
  const ttl = day >= pktToday() ? 300 : 6 * 3600;
  const rows = await cached(`shop-ledger:tb:${day}`, ttl, async () => {
    const all = await glTrialRows(day, day);
    return all
      .filter((r) => r.AccountCode === DEBTORS_GL && (r.ActBalDebit || r.ActBalCredit))
      .map((r) => ({ sector: r.SectorName, debit: r.ActBalDebit, credit: r.ActBalCredit }));
  });
  const out = new Map<string, DayLedger>();
  for (const r of rows) {
    const x = out.get(r.sector) || { debit: 0, credit: 0 };
    x.debit += r.debit;
    x.credit += r.credit;
    out.set(r.sector, x);
  }
  return out;
}

/** Runs `fn` over the days, a few at a time (each trial balance call takes several seconds). */
async function eachDay<T>(days: string[], fn: (day: string) => Promise<T>, width = 4): Promise<Map<string, T>> {
  const out = new Map<string, T>();
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(width, days.length) }, async () => {
      while (i < days.length) {
        const day = days[i++];
        out.set(day, await fn(day));
      }
    }),
  );
  return out;
}

async function salesSide(from: string, to: string) {
  const shops = LEDGER_ACCOUNTS.filter((a) => a.kind === "shop");
  const locs = shops.map((a) => `'${a.location}'`).join(",");
  const clients = LEDGER_ACCOUNTS.filter((a) => a.kind === "ecom").map((a) => `'${a.client}'`).join(",");
  const end = `DATEADD(DAY,1,'${to}')`;
  const sets = await gtechBatch(
    `
SELECT Location loc, CONVERT(varchar(10), BillDate, 23) d,
  CAST(SUM(CASE WHEN NetSale > 0 THEN NetSale ELSE 0 END) AS float) sales,
  CAST(-SUM(CASE WHEN NetSale < 0 THEN NetSale ELSE 0 END) AS float) returns_
FROM SalesBI WHERE BillDate >= '${from}' AND BillDate < ${end} AND Location IN (${locs})
GROUP BY Location, CONVERT(varchar(10), BillDate, 23);
SELECT Location loc, CONVERT(varchar(10), BillDate, 23) d, COUNT(*) bills,
  CAST(SUM(ISNULL(CashAmount,0) - ISNULL(ChangeDue,0)) AS float) cash, CAST(SUM(ISNULL(DRCRAmount,0)) AS float) card
FROM tblPosMst WHERE BillDate >= '${from}' AND BillDate < ${end} AND Location IN (${locs})
GROUP BY Location, CONVERT(varchar(10), BillDate, 23);
SELECT Client client, CONVERT(varchar(10), Dated, 23) d, ISNULL(SalesReturn,0) ret, COUNT(*) docs, CAST(SUM(ISNULL(NetSales,0)) AS float) net
FROM tblGoodsDeliveryMst WHERE Dated >= '${from}' AND Dated < ${end} AND ISNULL(Cancel,0) = 0 AND Client IN (${clients})
GROUP BY Client, CONVERT(varchar(10), Dated, 23), ISNULL(SalesReturn,0);`,
    120_000,
  );
  const shop = new Map<string, DaySales>(); // `${loc}|${day}`
  for (const r of sets[0] || []) shop.set(`${str(r.loc)}|${str(r.d)}`, { sales: n(r.sales), returns: n(r.returns_) });
  for (const r of sets[1] || []) {
    const k = `${str(r.loc)}|${str(r.d)}`;
    const x = shop.get(k) || { sales: 0, returns: 0 };
    shop.set(k, { ...x, cash: n(r.cash), card: n(r.card), bills: n(r.bills) });
  }
  const ecom = new Map<string, { sales: number; returns: number; docs: number }>(); // `${client}|${day}`
  for (const r of sets[2] || []) {
    const k = `${str(r.client)}|${str(r.d)}`;
    const x = ecom.get(k) || { sales: 0, returns: 0, docs: 0 };
    if (n(r.ret)) x.returns += Math.abs(n(r.net));
    else x.sales += n(r.net);
    x.docs += n(r.docs);
    ecom.set(k, x);
  }
  return { shop, ecom };
}

export type EcomPartyDay = { day: string; client: string; sales: number; returns: number; docs: number };
export type ShopLedger = {
  from: string;
  to: string;
  generated: string;
  shops: (ReconRow & { name: string; gtech: string })[];
  ecom: ReconRow[];
  ecomParties: EcomPartyDay[];
  failedDays: string[];
};

export async function getShopLedger(from: string, to: string): Promise<ShopLedger> {
  if (!isDay(from) || !isDay(to) || to < from) throw new Error("bad dates");
  if (!glConfigured()) throw new Error("The GTech GL API key is not set on this server, so the ledger cannot be read.");
  const days = daysBetween(from, to);
  const failedDays: string[] = [];
  const [sales, ledger] = await Promise.all([
    salesSide(from, to),
    eachDay(days, async (day) => {
      try {
        return await ledgerDay(day);
      } catch {
        failedDays.push(day);
        return null;
      }
    }),
  ]);

  const shops: ShopLedger["shops"] = [];
  const ecom: ReconRow[] = [];
  const ecomParties: EcomPartyDay[] = [];
  for (const day of days) {
    const l = ledger.get(day);
    if (!l) continue; // the day's ledger could not be read: it is listed, not guessed
    for (const a of LEDGER_ACCOUNTS.filter((x) => x.kind === "shop")) {
      const row = compareDay(day, a.location!, sales.shop.get(`${a.location}|${day}`), l.get(a.sector));
      if (row.status !== "none") shops.push({ ...row, name: a.name, gtech: a.gtech });
    }
    let s = 0;
    let r = 0;
    for (const a of LEDGER_ACCOUNTS.filter((x) => x.kind === "ecom")) {
      const x = sales.ecom.get(`${a.client}|${day}`);
      if (!x) continue;
      s += x.sales;
      r += x.returns;
      ecomParties.push({ day, client: a.client, ...x });
    }
    const row = compareDay(day, "ecom", s || r ? { sales: s, returns: r } : undefined, l.get(ECOM_SECTOR));
    if (row.status !== "none") ecom.push(row);
  }
  const stamp = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
  return { from, to, generated: stamp, shops, ecom, ecomParties, failedDays: failedDays.sort() };
}
