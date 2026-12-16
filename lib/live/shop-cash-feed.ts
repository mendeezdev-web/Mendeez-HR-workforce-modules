import { sqlText } from "@/lib/services/sql";
import { CASH_BOOK_FROM, FRESH_MS_5_MIN, SERVE_STALE, SHOPS } from "@/lib/constants";
import type { RawRecord, ShopCashBank, ShopCashCardTerminal, ShopCashDay, ShopCashExpense, ShopCashFeed, ShopCashShop, ShopCashTerminal } from "@/lib/types";
import { getPool, gtechBatch, gtechRows } from "@/lib/api/gtech";
import { cached } from "@/lib/services/cache";
import { pastDays } from "@/lib/services/history";
import { getCommissionLedger } from "@/lib/live/commission-feed";

/**
 * Live shop cash - the port of finance-dashboard/tools/refresh_shop_cash.ps1, which wrote
 * data/shop_cash.json (one row per shop per FULL day).
 *
 * GTech is the book of record and this file only READS it, laying the pieces side by side so the
 * dashboard can compute "cash to deposit" / "drawer should hold" and show what the shop punched
 * (or did not punch) in the Daily Sales Report:
 *   pos      tblPosMst  cash = CashAmount - ChangeDue, card = DRCRAmount, loyalty = AmountRedeem,
 *                       onacct = OnAccountAmount, card_by_terminal = DRCRAmount per Terminal (so a
 *                       settlement batch can be checked against the machine it closed on),
 *                       refund_cash = -NetReceivable of RadioReturn bills paid back in cash.
 *   dsr      tblDailyCashActivity (+Expense/+Terminal/+TransferBank) - what the shop typed:
 *                       deposits, expenses, petty fields, running cash. Unfiled days have no row.
 *   rewards  staff till-cash rewards per shop per day, from the live commission ledger.
 *
 * No cost, no margin - cash, card and counts only.
 */

function text(value: unknown, max = 400) {
  if (value == null) return "";
  return String(value).trim().slice(0, max);
}

function round(value: unknown) {
  return Math.round(Number(value) || 0);
}

function day(value: unknown) {
  if (value == null || value === "") return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function isoDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

function pktNow() {
  const iso = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
  return { today: iso.slice(0, 10), stamp: `${iso.slice(0, 10)} ${iso.slice(11, 16)}` };
}

function key(loc: unknown, d: unknown) {
  return `${text(loc)}|${day(d)}`;
}

function termKey(value: unknown) {
  return text(value);
}

/** the 9 shops: the retail network, in code order */
const CODES: string[] = [...SHOPS.map((shop) => shop.code)].sort();
const IN_LIST = `(${CODES.map((code) => sqlText(code)).join(",")})`;

async function build(): Promise<ShopCashFeed> {
  const { today, stamp } = pktNow();
  const from = shopCashWindowStart(today);
  const fmtT = today; // exclusive: full days only
  const yesterday = isoDay(new Date(Date.parse(today + "T00:00:00Z") - 86400000));
  const tomorrow = isoDay(new Date(Date.parse(today + "T00:00:00Z") + 86400000));

  // GiftKarte bills (Description 'Sales From GiftKarte...'): the retail rule still keeps them OUT of
  // net / bills / onacct, but their CASH and CARD tenders are real money the till took and the
  // terminal settled, so those count. The gift part is reported as gift.
  const giftCase = "CASE WHEN ISNULL(Description,'') LIKE 'Sales From GiftKarte%' THEN 1 ELSE 0 END";

  // The till totals of finished days never change: read once a day and saved (lib/services/history.ts). The daily cash
  // reports are filled in the next morning, so they and today's tills are read live on every rebuild.
  const [posRows, posTermRows] = await pastDays("feed:shop-cash:pos", fmtT, () =>
    gtechBatch(
      `
SELECT Location loc, CAST(BillDate AS DATE) d, SUM(CASE WHEN ${giftCase} = 1 THEN 0 ELSE 1 END) bills,
  SUM(CASE WHEN ${giftCase} = 1 THEN 0 ELSE ISNULL(NetReceivableAmount,0) END) net,
  SUM(ISNULL(CashAmount,0)-ISNULL(ChangeDue,0)) cash,
  SUM(ISNULL(DRCRAmount,0)) card,
  SUM(ISNULL(AmountRedeem,0)) loyalty,
  SUM(CASE WHEN ${giftCase} = 1 THEN 0 ELSE ISNULL(OnAccountAmount,0) END) onacct,
  SUM(CASE WHEN ${giftCase} = 1 THEN ISNULL(OnAccountAmount,0) ELSE 0 END) gift,
  SUM(${giftCase}) gift_bills,
  SUM(CASE WHEN ISNULL(RadioReturn,'')='True' AND ISNULL(ReturnTender,'') = 'Cash' THEN -ISNULL(NetReceivableAmount,0) ELSE 0 END) refund_cash,
  SUM(CASE WHEN ISNULL(RadioReturn,'')='True' THEN 1 ELSE 0 END) return_bills
FROM tblPosMst
WHERE BillDate >= ${sqlText(from)} AND BillDate < ${sqlText(fmtT)} AND Location IN ${IN_LIST}
GROUP BY Location, CAST(BillDate AS DATE);

SELECT Location loc, CAST(BillDate AS DATE) d, ISNULL(LTRIM(RTRIM(Terminal)),'') t, SUM(ISNULL(DRCRAmount,0)) card, COUNT(*) bills
FROM tblPosMst
WHERE BillDate >= ${sqlText(from)} AND BillDate < ${sqlText(fmtT)} AND Location IN ${IN_LIST} AND ISNULL(DRCRAmount,0) <> 0
GROUP BY Location, CAST(BillDate AS DATE), ISNULL(LTRIM(RTRIM(Terminal)),'');
`,
      180_000,
    ),
  );
  await getPool();
  const [
    termNameRows,
    posTodayRows,
    posTodayTermRows,
    dsrRows,
    expRows,
    termRows,
    bankRows,
    legacyRows,
  ] = await gtechBatch(
    `
SELECT Code, Name FROM tblTerminal;

SELECT Location loc, SUM(CASE WHEN ${giftCase} = 1 THEN 0 ELSE 1 END) bills,
  SUM(CASE WHEN ${giftCase} = 1 THEN 0 ELSE ISNULL(NetReceivableAmount,0) END) net,
  SUM(ISNULL(CashAmount,0)-ISNULL(ChangeDue,0)) cash, SUM(ISNULL(DRCRAmount,0)) card
FROM tblPosMst WHERE BillDate >= ${sqlText(fmtT)} AND BillDate < ${sqlText(tomorrow)} AND Location IN ${IN_LIST} GROUP BY Location;

SELECT Location loc, ISNULL(LTRIM(RTRIM(Terminal)),'') t, SUM(ISNULL(DRCRAmount,0)) card, COUNT(*) bills
FROM tblPosMst WHERE BillDate >= ${sqlText(fmtT)} AND BillDate < ${sqlText(tomorrow)} AND Location IN ${IN_LIST} AND ISNULL(DRCRAmount,0) <> 0
GROUP BY Location, ISNULL(LTRIM(RTRIM(Terminal)),'');

SELECT Location loc, CAST(SaleDate AS DATE) d, OpeningCash, CashSales, TotalCreditCard, TotalOnAccount, TotalSales, TotalExpenses,
  DepositedCashinBank, TransferedCashToHO, TransferedCashAgency, NetAvailableCash, OpeningPettyCash, ReceivePettyCash, ClosingPettyCash,
  Closed, VoucherNo, Adjustment, RemarksCashInBank
FROM tblDailyCashActivity WHERE SaleDate >= ${sqlText(from)} AND SaleDate < ${sqlText(fmtT)} AND Location IN ${IN_LIST};

SELECT e.Location loc, CAST(e.SaleDate AS DATE) d, e.Expense code, f.Name name, e.Description descr, e.Amount amt
FROM tblDailyCashActivityExpense e LEFT JOIN tblExpenseFile f ON f.Code=e.Expense
WHERE e.SaleDate >= ${sqlText(from)} AND e.SaleDate < ${sqlText(fmtT)} AND e.Location IN ${IN_LIST};

SELECT Location loc, CAST(SaleDate AS DATE) d, Terminal t, GtechAmount gtech, SettlementAmount settle, BatchNo batch, Remarks
FROM tblDailyCashActivityTerminal WHERE SaleDate >= ${sqlText(from)} AND SaleDate < ${sqlText(fmtT)} AND Location IN ${IN_LIST};

SELECT Location loc, CAST(SaleDate AS DATE) d, TransferType ttype, Remarks ref, Amount amt, FundTransfer fund
FROM tblDailyCashActivityTransferBank WHERE SaleDate >= ${sqlText(from)} AND SaleDate < ${sqlText(fmtT)} AND Location IN ${IN_LIST};

SELECT a.Location loc, CAST(a.SaleDate AS DATE) d, a.OpeningCash, a.NetAvailableCash, a.ClosingPettyCash
FROM tblDailyCashActivity a
JOIN (SELECT Location, MAX(SaleDate) md FROM tblDailyCashActivity WHERE Location IN ${IN_LIST} GROUP BY Location) m
  ON m.Location=a.Location AND m.md=a.SaleDate;
`,
    180_000,
  );

  /* ------------------------------------------------------------ pos */
  const posBy = new Map<string, RawRecord>();
  for (const row of posRows || []) posBy.set(key(row.loc, row.d), row);

  const posTermBy = new Map<string, Record<string, ShopCashCardTerminal>>();
  for (const row of posTermRows || []) {
    const k = key(row.loc, row.d);
    const held = posTermBy.get(k) || {};
    held[termKey(row.t)] = { card: round(row.card), bills: round(row.bills) };
    posTermBy.set(k, held);
  }

  const termNames = (termNameRows || []).map((row) => ({ code: text(row.Code), name: text(row.Name) }));

  const todayBy = new Map<string, RawRecord>();
  for (const row of posTodayRows || []) todayBy.set(text(row.loc), row);

  const todayTermBy = new Map<string, Record<string, ShopCashCardTerminal>>();
  for (const row of posTodayTermRows || []) {
    const code = text(row.loc);
    const held = todayTermBy.get(code) || {};
    held[termKey(row.t)] = { card: round(row.card), bills: round(row.bills) };
    todayTermBy.set(code, held);
  }

  /* ------------------------------------------------------------ dsr */
  const dsrBy = new Map<string, RawRecord>();
  for (const row of dsrRows || []) dsrBy.set(key(row.loc, row.d), row);

  const expBy = new Map<string, ShopCashExpense[]>();
  for (const row of expRows || []) {
    const k = key(row.loc, row.d);
    const list = expBy.get(k) || [];
    list.push({ code: text(row.code), name: text(row.name), what: text(row.descr), amt: round(row.amt) });
    expBy.set(k, list);
  }

  const termBy = new Map<string, ShopCashTerminal[]>();
  for (const row of termRows || []) {
    const k = key(row.loc, row.d);
    const list = termBy.get(k) || [];
    list.push({ t: text(row.t), gtech: round(row.gtech), settle: round(row.settle), batch: text(row.batch) });
    termBy.set(k, list);
  }

  const bankBy = new Map<string, ShopCashBank[]>();
  for (const row of bankRows || []) {
    const k = key(row.loc, row.d);
    const list = bankBy.get(k) || [];
    list.push({ type: text(row.ttype), ref: text(row.ref), amt: round(row.amt), fund: text(row.fund) });
    bankBy.set(k, list);
  }

  const legacyBy = new Map<string, RawRecord>();
  for (const row of legacyRows || []) legacyBy.set(text(row.loc), row);

  /* ------------------------------------------------------- till rewards */
  // staff till-cash rewards per shop per day, paid from the petty box: the live commission ledger
  const rewards = new Map<string, { n: number; amt: number }>();
  try {
    const ledger = await getCommissionLedger();
    for (const row of ledger.till || []) {
      const k = `${text(row.loc)}|${day(row.dt)}`;
      const held = rewards.get(k) || { n: 0, amt: 0 };
      held.n += 1;
      held.amt += round(row.reward);
      rewards.set(k, held);
    }
  } catch {
    // a commission hiccup must not take the cash feed down
  }

  /* ------------------------------------------------------------ rows */
  const allDays: string[] = [];
  for (let cur = from; cur <= yesterday; cur = isoDay(new Date(Date.parse(cur + "T00:00:00Z") + 86400000))) allDays.push(cur);

  const shops: ShopCashShop[] = CODES.map((code) => {
    const name = SHOPS.find((shop) => shop.code === code)?.name || code;

    const days: ShopCashDay[] = allDays.map((d) => {
      const k = `${code}|${d}`;
      const pos = posBy.get(k);
      const dsr = dsrBy.get(k);
      const reward = rewards.get(k) || { n: 0, amt: 0 };

      return {
        d,
        pos: {
          bills: pos ? round(pos.bills) : 0,
          net: pos ? round(pos.net) : 0,
          cash: pos ? round(pos.cash) : 0,
          card: pos ? round(pos.card) : 0,
          loyalty: pos ? round(pos.loyalty) : 0,
          onacct: pos ? round(pos.onacct) : 0,
          gift: pos ? round(pos.gift) : 0,
          gift_bills: pos ? round(pos.gift_bills) : 0,
          refund_cash: pos ? round(pos.refund_cash) : 0,
          return_bills: pos ? round(pos.return_bills) : 0,
          card_by_terminal: posTermBy.get(k) || {},
        },
        dsr: dsr
          ? {
              filed: true,
              cash: round(dsr.CashSales),
              card: round(dsr.TotalCreditCard),
              open: round(dsr.OpeningCash),
              exp: round(dsr.TotalExpenses),
              dep: round(dsr.DepositedCashinBank),
              to_ho: round(dsr.TransferedCashToHO),
              agency: round(dsr.TransferedCashAgency),
              net_avail: round(dsr.NetAvailableCash),
              petty_open: round(dsr.OpeningPettyCash),
              petty_recv: round(dsr.ReceivePettyCash),
              petty_close: round(dsr.ClosingPettyCash),
              closed: round(dsr.Closed) === 1,
              voucher: text(dsr.VoucherNo),
              remarks: text(dsr.RemarksCashInBank),
              expenses: expBy.get(k) || [],
              terminals: termBy.get(k) || [],
              bank: bankBy.get(k) || [],
            }
          : { filed: false },
        rewards: { n: reward.n, amt: reward.amt },
      };
    });

    const legacy = legacyBy.get(code);
    const todayPos = todayBy.get(code);
    return {
      code,
      name,
      legacy: legacy
        ? {
            last_filed: day(legacy.d) || null,
            open_cash: round(legacy.OpeningCash),
            net_avail: round(legacy.NetAvailableCash),
            petty_close: round(legacy.ClosingPettyCash),
          }
        : { last_filed: null, open_cash: null, net_avail: null, petty_close: null, never_filed: true },
      today: {
        d: fmtT,
        as_of: stamp,
        bills: todayPos ? round(todayPos.bills) : 0,
        net: todayPos ? round(todayPos.net) : 0,
        cash: todayPos ? round(todayPos.cash) : 0,
        card: todayPos ? round(todayPos.card) : 0,
        card_by_terminal: todayTermBy.get(code) || {},
      },
      days,
    };
  });

  const expenseCats = new Map<string, string>();
  for (const row of expRows || []) {
    const code = text(row.code);
    if (code && !expenseCats.has(code)) expenseCats.set(code, text(row.name));
  }

  return {
    generated: stamp,
    from,
    to: yesterday,
    active_month: today.slice(0, 7),
    note: "Per shop per FULL day (through yesterday). pos = what the till actually took (cash = tendered - change; card; loyalty; on-account; refund_cash = cash paid back on return bills). dsr = what the shop typed in GTech Daily Sales Report (filed=false when nothing was punched that day) incl. expense lines, card terminal batches and bank transfers. rewards = staff till-cash rewards earned (commission ledger), paid from the petty box. legacy = the shop latest DSR running cash, shown as 'to be fixed'. GTech is the book of record; the dashboard records what GTech cannot hold.",
    expense_categories_seen: [...expenseCats.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([code, name]) => ({ code, name })),
    terminals: termNames,
    shops,
  };
}

/** The first day the main feed holds: three calendar months, so a date range can look back. */
export function shopCashWindowStart(today: string) {
  const [year, monthNo] = today.split("-").map(Number);
  return isoDay(new Date(Date.UTC(year, monthNo - 1 - 2, 1)));
}

/**
 * Till cash less cash refunds, per shop per day, for the days BEFORE the main feed's window (from CASH_BOOK_FROM).
 *
 * Why: the drawer's "should hold" figure starts at the shop's first count and adds every later day's till cash, less
 * every deposit recorded since. The main feed keeps three months, so once a shop's first count was older than that its
 * early deposits were still subtracted while the cash they came from was no longer added: on 1 December 2026 every
 * shop's drawer went hundreds of thousands below zero (the live dashboard has the same defect). These days are over
 * and never change, so they are read a few times a day and saved.
 */
export function getShopCashEarly(): Promise<{ from: string; before: string; by: Record<string, Record<string, number>> }> {
  const before = shopCashWindowStart(pktNow().today);
  return cached(`feed:shop-cash:early:${before}`, 6 * 3600, () => buildEarly(before), SERVE_STALE);
}

async function buildEarly(before: string) {
  const by: Record<string, Record<string, number>> = {};
  if (before <= CASH_BOOK_FROM) return { from: CASH_BOOK_FROM, before, by };
  const rows = await gtechRows(
    `
SELECT Location loc, CAST(BillDate AS DATE) d,
  SUM(ISNULL(CashAmount,0)-ISNULL(ChangeDue,0)) cash,
  SUM(CASE WHEN ISNULL(RadioReturn,'')='True' AND ISNULL(ReturnTender,'') = 'Cash' THEN -ISNULL(NetReceivableAmount,0) ELSE 0 END) refund_cash
FROM tblPosMst
WHERE BillDate >= ${sqlText(CASH_BOOK_FROM)} AND BillDate < ${sqlText(before)} AND Location IN ${IN_LIST}
GROUP BY Location, CAST(BillDate AS DATE);`,
    180_000,
  );
  for (const row of rows || []) {
    const code = text(row.loc);
    (by[code] ||= {})[day(row.d) || ""] = round(row.cash) - round(row.refund_cash);
  }
  return { from: CASH_BOOK_FROM, before, by };
}

export async function getShopCash(): Promise<ShopCashFeed> {
  return cached("feed:shop-cash", FRESH_MS_5_MIN / 1000, build, SERVE_STALE);
}

export function shopCashShop(feed: ShopCashFeed, code: string) {
  return feed.shops.find((shop) => shop.code === code) || null;
}
