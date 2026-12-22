// Shop reconciliation, read live.
//  * Shops: SalesBI (sales and returns, incl. GST) against finance's own figures for that shop and day, as posted in the
//    ledger: the debit (invoice value) and credit (sales return) of the shop's sector on Trade Debtors (GL API trial
//    balance). Checked 7 Nov 2026: every shop's debit is its INVI invoice as posted and every credit its SRB. The
//    documents (tblInvoiceInternalMst, tblInvoiceReturnInternalMst) are still read to explain a difference, and stand in
//    only on a day whose ledger could not be read.
//  * E-commerce: the item lines of GTech's goods delivery notes per customer and day (what finance invoices; an order's
//    own charges and discounts are not on the invoice, so the order total is shown beside it, not compared), against finance's posted invoice (INVI) and sales
//    return (SRBI) for the E-Commerce location, the figures on the receivable statement. The MENDEEZ ECOMM ledger is not
//    used as finance's figure: it carries the delivery notes' own postings as well as that invoice (checked 25 Nov 2026:
//    debit 557,208 = delivery notes 280,858 + INVI-010055 276,350). It is read only to report that second copy.
// Server-only.

import { sqlText } from "@/lib/services/sql";
import { DEBTORS_GL, ECOM_LOCATION, ECOM_SECTOR, LEDGER_ACCOUNTS } from "@/lib/constants";
import type { DayLedger, EcomPartyDay, ReconRow, ShopLedger } from "@/lib/types";
import { gtechBatch } from "@/lib/api/gtech";
import { glConfigured, glTrialRows } from "@/lib/api/gl";
import { cached } from "@/lib/services/cache";
import { addDays, pktToday } from "@/lib/services/dates";
import { compareDay, compareShop, daysBetween, shopOpen } from "@/lib/finance/shop-ledger";

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v: unknown) => String(v ?? "").trim();

/** One day's debtor postings by sector, from the GL API. */
async function ledgerDay(day: string): Promise<Map<string, DayLedger>> {
  const past = day < pktToday();
  // A past day's trial balance takes 25-45 s from the GL API and rarely changes, so it is saved for every server and
  // kept 6 hours, then shown while a fresh one is read behind it (up to a day). Today's is read again after 5 minutes.
  const rows = await cached(
    `shop-ledger:tb:${day}`,
    past ? 6 * 3600 : 300,
    async () => {
      const all = await glTrialRows(day, day);
      return all
        .filter((r) => r.AccountCode === DEBTORS_GL && (r.ActBalDebit || r.ActBalCredit))
        .map((r) => ({ sector: r.SectorName, debit: r.ActBalDebit, credit: r.ActBalCredit }));
    },
    past ? { persist: true, staleSeconds: 24 * 3600 } : undefined,
  );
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
  const locs = shops.map((a) => sqlText(a.location ?? "")).join(",");
  const clients = LEDGER_ACCOUNTS.filter((a) => a.kind === "ecom").map((a) => sqlText(a.client ?? "")).join(",");
  const end = `DATEADD(DAY,1,${sqlText(to)})`;
  const invoiceClients = `${locs},${sqlText(ECOM_LOCATION)}`;
  const sets = await gtechBatch(
    `
SELECT Location loc, CONVERT(varchar(10), BillDate, 23) d,
  CAST(SUM(CASE WHEN NetSale > 0 THEN NetSale ELSE 0 END) AS float) sales,
  CAST(-SUM(CASE WHEN NetSale < 0 THEN NetSale ELSE 0 END) AS float) returns_
FROM SalesBI WHERE BillDate >= ${sqlText(from)} AND BillDate < ${end} AND Location IN (${locs})
GROUP BY Location, CONVERT(varchar(10), BillDate, 23);
SELECT Client client, CONVERT(varchar(10), InvoiceDate, 23) d, CAST(SUM(ISNULL(NetSales,0)) AS float) net, CAST(SUM(ISNULL(RedemptionAmount,0)) AS float) redeem
FROM tblInvoiceInternalMst WHERE InvoiceDate >= ${sqlText(from)} AND InvoiceDate < ${end} AND ISNULL(Posting,0) <> 0 AND Client IN (${invoiceClients})
GROUP BY Client, CONVERT(varchar(10), InvoiceDate, 23);
SELECT Client client, CONVERT(varchar(10), InvoiceDate, 23) d, CAST(SUM(ISNULL(NetSales,0)) AS float) net
FROM tblInvoiceReturnInternalMst WHERE InvoiceDate >= ${sqlText(from)} AND InvoiceDate < ${end} AND ISNULL(Posting,0) <> 0 AND Client IN (${invoiceClients})
GROUP BY Client, CONVERT(varchar(10), InvoiceDate, 23);
SELECT m.Client client, CONVERT(varchar(10), m.InvoiceDate, 23) d, CAST(-SUM(ISNULL(x.NetSales,0)) AS float) net
FROM tblInvoiceInternalMst m JOIN tblInvoiceInternalDtl x ON x.InvoiceNo = m.InvoiceNo
WHERE m.InvoiceDate >= ${sqlText(from)} AND m.InvoiceDate < ${end} AND ISNULL(m.Posting,0) <> 0 AND m.Client IN (${locs}) AND x.NetSales < 0
GROUP BY m.Client, CONVERT(varchar(10), m.InvoiceDate, 23);
SELECT m.Client client, CONVERT(varchar(10), m.Dated, 23) d, ISNULL(m.SalesReturn,0) ret, COUNT(*) docs,
  CAST(SUM(ISNULL(x.items,0)) AS float) net, CAST(SUM(ISNULL(m.NetSales,0)) AS float) charged
FROM tblGoodsDeliveryMst m
OUTER APPLY (SELECT SUM(ISNULL(GrossAmount,0)) items FROM tblGoodsDeliveryDtl WHERE DCNo = m.DCNo) x
WHERE m.Dated >= ${sqlText(from)} AND m.Dated < ${end} AND ISNULL(m.Cancel,0) = 0 AND m.Client IN (${clients})
GROUP BY m.Client, CONVERT(varchar(10), m.Dated, 23), ISNULL(m.SalesReturn,0);
SELECT loc, d, CAST(SUM(r) AS float) redeem FROM (
  SELECT Location loc, CONVERT(varchar(10), BillDate, 23) d, BillNo, MAX(ISNULL(AmountRedeem,0)) r
  FROM SalesBI WHERE BillDate >= ${sqlText(from)} AND BillDate < ${end} AND Location IN (${locs})
  GROUP BY Location, CONVERT(varchar(10), BillDate, 23), BillNo) t
WHERE r <> 0 GROUP BY loc, d;`,
    120_000,
  );
  const shop = new Map<string, { sales: number; returns: number }>(); // `${loc}|${day}`
  const invoice = new Map<string, number>();
  const srb = new Map<string, number>();
  for (const r of sets[0] || []) shop.set(`${str(r.loc)}|${str(r.d)}`, { sales: n(r.sales), returns: n(r.returns_) });
  // loyalty points redeemed: on the invoice (RedemptionAmount), and on the sales module's bills (AmountRedeem repeats on
  // every line of a bill, so it is counted once per bill)
  const invRedeem = new Map<string, number>();
  const redeem = new Map<string, number>();
  for (const r of sets[1] || []) {
    invoice.set(`${str(r.client)}|${str(r.d)}`, n(r.net));
    invRedeem.set(`${str(r.client)}|${str(r.d)}`, n(r.redeem));
  }
  for (const r of sets[5] || []) redeem.set(`${str(r.loc)}|${str(r.d)}`, n(r.redeem));
  for (const r of sets[2] || []) srb.set(`${str(r.client)}|${str(r.d)}`, n(r.net));
  const ecom = new Map<string, { sales: number; returns: number; docs: number; charged: number; chargedReturns: number }>(); // `${client}|${day}`
  // return lines inside the invoices: the invoice amount is already net of these
  const invReturns = new Map<string, number>();
  for (const r of sets[3] || []) invReturns.set(`${str(r.client)}|${str(r.d)}`, n(r.net));
  for (const r of sets[4] || []) {
    const k = `${str(r.client)}|${str(r.d)}`;
    const x = ecom.get(k) || { sales: 0, returns: 0, docs: 0, charged: 0, chargedReturns: 0 };
    if (n(r.ret)) {
      x.returns += Math.abs(n(r.net));
      x.chargedReturns += Math.abs(n(r.charged));
    } else {
      x.sales += n(r.net);
      x.charged += n(r.charged);
    }
    x.docs += n(r.docs);
    ecom.set(k, x);
  }
  return { shop, invoice, srb, invReturns, redeem, invRedeem, ecom };
}

export async function getShopLedger(from: string, to: string): Promise<ShopLedger> {
  if (!isDay(from) || !isDay(to) || to < from) throw new Error("bad dates");
  const ttl = to >= addDays(pktToday(), -2) ? 3600 : 6 * 3600;
  // past its life the last copy is shown at once while one rebuild runs behind the page
  // v7: delivery notes are totalled from their item lines; copies saved before that are not read back
  return cached(`shop-ledger:v7:${from}:${to}`, ttl, () => loadShopLedger(from, to), { persist: true, staleSeconds: 6 * 3600 });
}

/**
 * The same page from GTech's posted documents alone, without the ledger: seconds instead of minutes (the GL API answers
 * one day at a time). Shown while getShopLedger reads the ledger. The e-commerce table is the same in both.
 */
export async function getShopLedgerFromDocuments(from: string, to: string): Promise<ShopLedger> {
  if (!isDay(from) || !isDay(to) || to < from) throw new Error("bad dates");
  return cached(`shop-ledger:v7:documents:${from}:${to}`, 300, () => loadShopLedger(from, to, false));
}

async function loadShopLedger(from: string, to: string, readLedger = true): Promise<ShopLedger> {
  const days = daysBetween(from, to);
  const failedDays: string[] = [];
  let ecomError: string | null = null;
  const sales = await salesSide(from, to);
  const ledger = readLedger && glConfigured()
    ? await eachDay(days, async (day) => {
        try {
          return await ledgerDay(day);
        } catch {
          failedDays.push(day);
          return null;
        }
      })
    : null;
  if (readLedger && !ledger) ecomError = "The GTech GL API key is not set on this server, so the e-commerce ledger cannot be checked for a second posting.";

  const shops: ShopLedger["shops"] = [];
  const ecom: ReconRow[] = [];
  const ecomParties: EcomPartyDay[] = [];
  const extra = { debit: 0, credit: 0 };
  for (const day of days) {
    // Finance's side is the ledger as finance posted it: the shop sector's debit (the invoice value) and credit (the
    // sales return) on Trade Debtors. No figure is worked out here. A day whose ledger could not be read shows the
    // posted documents instead, and says so.
    const posted = ledger?.get(day) ?? null;
    for (const a of LEDGER_ACCOUNTS.filter((x) => x.kind === "shop")) {
      const k = `${a.location}|${day}`;
      const s = sales.shop.get(k);
      const docRedeem = sales.invRedeem.get(k) ?? 0;
      const fromLedger = posted ? posted.get(a.sector) : undefined;
      const invoice = posted ? (fromLedger?.debit ?? 0) : (sales.invoice.get(k) ?? 0) - docRedeem;
      const srb = posted ? (fromLedger?.credit ?? 0) : (sales.srb.get(k) ?? 0);
      const row = compareShop(day, a.location!, s?.sales ?? 0, s?.returns ?? 0, invoice, srb, sales.invReturns.get(k) ?? 0, sales.redeem.get(k) ?? 0, docRedeem, posted ? "ledger" : "documents");
      if (shopOpen(row)) shops.push({ ...row, name: a.name, gtech: a.gtech });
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
    const k = `${ECOM_LOCATION}|${day}`;
    const debit = (sales.invoice.get(k) ?? 0) - (sales.invRedeem.get(k) ?? 0);
    const credit = sales.srb.get(k) ?? 0;
    const row = compareDay(day, "ecom", s || r ? { sales: s, returns: r } : undefined, { debit, credit });
    if (row.status !== "none") ecom.push(row);
    // what the books hold on top of the invoice and return, where that day's ledger was read
    if (posted) {
      const books = posted.get(ECOM_SECTOR);
      extra.debit += (books?.debit ?? 0) - debit;
      extra.credit += (books?.credit ?? 0) - credit;
    }
  }
  const stamp = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
  return { from, to, generated: stamp, shops, ecom, ecomParties, ecomExtra: ledger ? extra : null, failedDays: failedDays.sort(), ecomError };
}
