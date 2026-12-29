// The live sides of the bank reconciliation (definitions and matching: lib/finance/bank-recon.ts).
//   GTech bank ledger   : receipt vouchers (tblReceiptVoucherMst; Party = the GTech customer, i.e. the customer ledger),
//                         payment vouchers (tblPaymentVoucherMst), and journal lines on the HBL / HMB GL codes.
//                         Journals are direct bills (tblJVMst has no rows). Read-only SELECTs.
//   GTech ledger totals : the GL REST API TrialBalance for the period (opening, debits, credits, closing per bank GL).
//   Shop records        : Cash Deposits and Card Settlements from My Outlet > Cash (app_shop_cash_entries), less voids.
//   GL account list     : the chart of accounts saved in the app (app_config gl_classification), for the book form.
// Each read reports its own failure, so one dead source leaves the others on the page.
import { sqlText } from "@/lib/services/sql";
import { BANKS, FRESH_S_10_MIN, GL_BANKS, SERVE_STALE } from "@/lib/constants";
import type { BankReconCashRow, GtechTxn, ShopRecord } from "@/lib/types";
import { gtechRows } from "@/lib/api/gtech";
import { dbSelect } from "@/lib/api/db";
import { glAccountTotals, glConfigured } from "@/lib/api/gl";
import { readAppConfig } from "@/lib/live/app-config";
import { cached } from "@/lib/services/cache";
import { shopByCode } from "@/lib/shops";
import { bankByGl, directBillTxns, isDay, money } from "@/lib/finance/bank-recon";

const s = (v: unknown) => (v == null ? "" : String(v).trim());

/** GTech receipts, payments, and journal lines on the two bank ledgers, dated [from, to]. Cancelled receipts are left out. */
export async function gtechBankTxns(from: string, to: string): Promise<GtechTxn[]> {
  if (!isDay(from) || !isDay(to)) throw new Error("bad dates");
  const codes = GL_BANKS.map((b) => sqlText(b.gl_code)).join(",");
  return cached(`bank:gtech:${from}:${to}`, FRESH_S_10_MIN, async () => {
    const receipts = await gtechRows(`
SELECT r.EntryNo AS entry_no, ISNULL(r.VoucherNo,'') AS voucher, CONVERT(varchar(10), r.EntryDate, 23) AS d, ISNULL(r.Party,'') AS party,
  ISNULL((SELECT TOP 1 c.ClientName FROM tblClientMaster c WHERE c.ClientCode = r.Party),'') AS party_name,
  -- ChequeAmount is what reached the bank: ReceiptAmount less the deductions (PostEx's charges, card bank charges); the
  -- ledger posts this to the bank and the deductions to their own expense accounts
  ISNULL(r.ChequeAmount, ISNULL(r.ReceiptAmount,0)) AS amount, ISNULL(r.ReceiptAmount,0) AS gross, ISNULL(r.CreditAccount,'') AS gl, ISNULL(r.ChequeNo,'') AS ref, r.Bank AS bank
FROM tblReceiptVoucherMst r
WHERE r.Bank IN (${codes}) AND ISNULL(r.Cancel,0) = 0 AND r.EntryDate >= ${sqlText(from)} AND r.EntryDate < DATEADD(DAY,1,${sqlText(to)})
ORDER BY r.EntryDate, r.EntryNo;`);
    const payments = await gtechRows(`
SELECT p.EntryNo AS entry_no, ISNULL(p.VoucherNo,'') AS voucher, CONVERT(varchar(10), p.EntryDate, 23) AS d, ISNULL(p.Supplier,'') AS party,
  -- ChequeAmount is what left the bank: PaidAmount less the withholding tax
  ISNULL(p.PaidTo,'') AS party_name, ISNULL(p.ChequeAmount, ISNULL(p.PaidAmount,0)) AS amount, ISNULL(p.ChequeNo,'') AS ref, p.Bank AS bank, ISNULL(p.Status,'') AS status
FROM tblPaymentVoucherMst p
-- a reversed payment (Status 'Reverse') was cancelled in GTech and never left the bank
WHERE p.Bank IN (${codes}) AND ISNULL(p.Status,'') <> 'Reverse' AND p.EntryDate >= ${sqlText(from)} AND p.EntryDate < DATEADD(DAY,1,${sqlText(to)})
ORDER BY p.EntryDate, p.EntryNo;`);
    const out: GtechTxn[] = [];
    for (const r of receipts) {
      const b = bankByGl(s(r.bank));
      if (!b) continue;
      const amount = money(r.amount), gross = money(r.gross);
      out.push({ id: s(r.voucher) || s(r.entry_no), account: b.id, date: s(r.d), side: "in", amount, ...(gross > amount ? { gross } : {}), party: s(r.party), party_name: s(r.party_name), gl_code: s(r.gl), ref: s(r.ref) });
    }
    for (const p of payments) {
      const b = bankByGl(s(p.bank));
      if (!b) continue;
      out.push({ id: s(p.voucher) || s(p.entry_no), account: b.id, date: s(p.d), side: "out", amount: money(p.amount), party: s(p.party), party_name: s(p.party_name), gl_code: "", ref: s(p.ref) });
    }
    const journals = await gtechRows(`
SELECT m.VoucherNo AS voucher, m.BillNo AS bill, CONVERT(varchar(10), m.BillDate, 23) AS d, d.AccountCode AS bank, d.Amount AS amount,
  ISNULL(m.Credit, ISNULL(m.Debit,'')) AS gl, ISNULL(m.Supplier,'') AS party,
  LEFT(ISNULL(NULLIF(m.Description,''), ISNULL(m.Desription,'')), 120) AS note,
  ROW_NUMBER() OVER (PARTITION BY m.VoucherNo ORDER BY d.Amount, d.Sector) AS n, 'pur' AS book
FROM tblPurBillDirectDtl d
JOIN tblPurBillDirectMst m ON m.BillNo = d.BillNo
WHERE d.AccountCode IN (${codes}) AND m.BillDate >= ${sqlText(from)} AND m.BillDate < DATEADD(DAY,1,${sqlText(to)})
UNION ALL
SELECT m.VoucherNo, m.BillNo, CONVERT(varchar(10), m.BillDate, 23), d.AccountCode, d.Amount,
  ISNULL(m.Credit, ISNULL(m.Debit,'')), ISNULL(m.Customer,''),
  LEFT(ISNULL(NULLIF(m.Description,''), ISNULL(m.Desription,'')), 120),
  ROW_NUMBER() OVER (PARTITION BY m.VoucherNo ORDER BY d.Amount, d.Sector), 'sale'
FROM tblSalesBillDirectDtl d
JOIN tblSalesBillDirectMst m ON m.BillNo = d.BillNo
WHERE d.AccountCode IN (${codes}) AND m.BillDate >= ${sqlText(from)} AND m.BillDate < DATEADD(DAY,1,${sqlText(to)});`);
    out.push(...directBillTxns(journals.map((r) => ({
      voucher: s(r.voucher), bill: s(r.bill), date: s(r.d), bank: s(r.bank), amount: r.amount,
      gl: s(r.gl), party: s(r.party), note: s(r.note), n: Number(r.n) || 0, book: s(r.book),
    }))));
    return out;
  }, SERVE_STALE);
}

/** GTech's own totals for each bank ledger over the period (GL API). Null when the key is not set. */
export async function gtechLedgerTotals(from: string, to: string) {
  if (!glConfigured()) return null;
  return cached(`bank:gl:${from}:${to}`, FRESH_S_10_MIN, async () => {
    const m = await glAccountTotals(GL_BANKS.map((b) => b.gl_code), from, to);
    return BANKS.map((b) => ({ account: b.id, ...(m.get(b.gl_code) || { name: "", opening: 0, debit: 0, credit: 0, closing: 0 }) }));
  }, SERVE_STALE);
}

/** Shop cash deposits and card settlements dated [from, to], less voided ones (a void entry names the one it cancels). */
export async function shopBankRecords(from: string, to: string): Promise<ShopRecord[]> {
  const rows: BankReconCashRow[] = [];
  for (let page = 0; page < 100; page++) {
    const batch = await dbSelect<BankReconCashRow>("app_shop_cash_entries", `select=doc&type=in.(deposit,card_settlement,void)&entry_date=gte.${from}&entry_date=lte.${to}&order=id.asc&limit=1000&offset=${rows.length}`);
    rows.push(...batch);
    if (batch.length < 1000) break;
  }
  // a void can be entered after the window closes: read every void that names one of these records
  const voids = await dbSelect<BankReconCashRow>("app_shop_cash_entries", `select=doc&type=eq.void&entry_date=gte.${from}&order=id.asc&limit=5000`);
  const cancelled = new Set<string>();
  for (const r of [...rows, ...voids]) if (r.doc.type === "void") cancelled.add(s(r.doc.details?.of_id));
  const out: ShopRecord[] = [];
  for (const { doc } of rows) {
    if (doc.void || cancelled.has(doc.id) || (doc.type !== "deposit" && doc.type !== "card_settlement")) continue;
    const d = doc.details || {};
    out.push({
      id: doc.id, store: doc.store, store_name: shopByCode(doc.store)?.name || doc.store, type: doc.type, date: s(doc.date), amount: money(doc.amount),
      bank: s(d.bank).toLowerCase(), ref: doc.type === "deposit" ? s(d.bank_ref) : [s(d.terminal), s(d.batch)].filter(Boolean).join(" "),
    });
  }
  return out;
}

/** The GTech chart of accounts the app holds (code -> name), for the bank book's GL picker. Empty when not saved. */
export async function glAccountList(): Promise<{ code: string; name: string }[]> {
  const doc = await readAppConfig<{ accounts?: Record<string, { desc?: string }> }>("gl_classification");
  return Object.entries(doc?.accounts || {}).map(([code, a]) => ({ code, name: s(a.desc) })).sort((a, b) => a.code.localeCompare(b.code));
}
