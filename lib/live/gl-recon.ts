// Loads both sides of the GL reconciliation for one bank (matching: lib/finance/gl-recon.ts). Read-only.
import { GL_RECON_DAYS } from "@/lib/constants";
import type { BankId, BankSide } from "@/lib/types";
import { bookLines, byDateSeq, pickSides, sideLabel } from "@/lib/finance/bank-recon";
import { bankRows, bookBalanceOn, glReconcile, glRows, statementBalanceOn } from "@/lib/finance/gl-recon";
import { gtechBankTxns, gtechLedgerTotals } from "@/lib/live/bank-recon";
import { listBook, readOpening, statementLines } from "@/lib/records/bank";
import { addDays } from "@/lib/services/dates";
import { userMessage } from "@/lib/services/errors";

export async function loadGlRecon(account: BankId, from: string, to: string, force?: BankSide) {
  // both sides are read six months either way, so a cheque cleared months later still finds its voucher
  const lo = addDays(from, -GL_RECON_DAYS), hi = addDays(to, GL_RECON_DAYS);
  let ledgerError = "";
  const [statement, gtech, bookAll, opening, ledger] = await Promise.all([
    statementLines(lo, hi), gtechBankTxns(lo, hi), listBook(), readOpening(),
    gtechLedgerTotals(from, to).catch((e) => { ledgerError = userMessage(e, "failed", 240); return null; }),
  ]);
  const book = bookAll.filter((e) => e.account === account && !e.void);
  const st = statement.filter((l) => l.account === account).sort(byDateSeq);
  const side = pickSides([account], from, to, st, book, [], force)[account];
  const lines = side === "book" ? bookLines(book.filter((e) => e.date >= lo && e.date <= hi)).sort(byDateSeq) : st;
  const recon = glReconcile({
    gl: glRows(gtech.filter((g) => g.account === account)), bank: bankRows(lines), from, to,
    glBalance: ledger?.find((x) => x.account === account) || null,
    bankBalance: side === "book" ? bookBalanceOn(book, opening[account], from, to) : statementBalanceOn(st, from, to),
  });
  return { recon, side, bankLabel: sideLabel(side, account, from, to, st), ledgerError, lastBank: lines[lines.length - 1]?.date || "" };
}
