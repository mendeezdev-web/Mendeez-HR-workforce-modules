import { BANKS, DEPTS, GL_RECON_BUCKETS, GL_RECON_PASS, TYPES } from "@/lib/constants";
import type { BankId, BankSide } from "@/lib/types";
import { requireModule } from "@/lib/access";
import { csvResponse } from "@/lib/services/csv";
import { listBook, readOpening, statementLines } from "@/lib/records/bank";
import { glAccountList, gtechBankTxns, gtechLedgerTotals, shopBankRecords } from "@/lib/live/bank-recon";
import { bankOf, bankSide, bookChangeText, cashFlow, pickSides, sideLabel, withLedgerTotals } from "@/lib/finance/bank-recon";
import { loadGlRecon } from "@/lib/live/gl-recon";
import { addDays, isDay, monthStart, pktToday } from "@/lib/services/dates";

export const dynamic = "force-dynamic";

// Bank data is finance data: only the finance module may download it.
export async function GET(req: Request) {
  await requireModule("finance");
  const u = new URL(req.url);
  const kind = u.searchParams.get("kind") || "recon";
  const account: BankId | "all" = bankOf(u.searchParams.get("account") || "") ? (u.searchParams.get("account") as BankId) : "all";
  const today = pktToday();
  const from = isDay(u.searchParams.get("from") || "") ? u.searchParams.get("from")! : monthStart(today, 0);
  const to = isDay(u.searchParams.get("to") || "") ? u.searchParams.get("to")! : today;
  const banks = account === "all" ? BANKS.map((b) => b.id) : [account];
  const sideQ = u.searchParams.get("side") || "";
  const force: BankSide | undefined = sideQ === "statement" || sideQ === "book" || (sideQ === "gtech" && kind === "cashflow") ? (sideQ as BankSide) : undefined;

  if (kind === "book") {
    const month = /^\d{4}-\d{2}$/.test(u.searchParams.get("month") || "") ? u.searchParams.get("month")! : "";
    const rows = (await listBook()).filter((e) => banks.includes(e.account) && (!month || e.date.startsWith(month))).sort((a, b) => a.seq - b.seq);
    return csvResponse([
      ["id", "date", "bank", "mode", "in", "out", "type", "department", "gl_code", "gl_name", "ref", "note", "void", "void_reason", "replaces", "by", "at", "edited"],
      ...rows.map((e) => [e.id, e.date, bankOf(e.account)?.short, e.mode === "in" ? "Incoming Receipt" : "Outgoing Payment", e.mode === "in" ? e.amount : "", e.mode === "out" ? e.amount : "", TYPES[e.type]?.label || e.type, DEPTS[e.dept]?.label || e.dept, e.gl_code, e.gl_name, e.ref, e.note, e.void ? "yes" : "", e.void_reason || "", e.replaces || "", e.by_name || e.by, e.at, (e.edits || []).map((x) => `${x.at} ${x.by_name || x.by}: ${x.changes.map(bookChangeText).join("; ")}`).join(" | ")]),
    ], `bank-book${month ? "-" + month : ""}.csv`);
  }

  if (kind === "gl") {
    const one: BankId = account === "all" ? "hbl" : account;
    const { recon: r, bankLabel } = await loadGlRecon(one, from, to, force);
    const cells = (x?: { id: string; date: string; ref: string; description: string; amount: number }) => (x ? [x.id, x.date, x.ref, x.description, x.amount] : ["", "", "", "", ""]);
    const total = (label: string, v: number | null | undefined) => ["Summary", label, "", "", "", "", v ?? "", "", "", "", "", "", ""];
    return csvResponse([
      ["group", "item", "gl_voucher", "gl_date", "gl_ref", "gl_description", "gl_amount", "bank_entry", "bank_date", "bank_ref", "bank_description", "bank_amount", "likely_pair"],
      total("GL opening balance", r.gl_balance?.opening), total("GL closing balance", r.gl_balance?.closing),
      total(`Bank opening balance (${bankLabel})`, r.bank_balance.opening), total("Bank closing balance", r.bank_balance.closing),
      total("Reconciled in", r.reconciled.in), total("Reconciled out", r.reconciled.out), total("Reconciled pairs", r.reconciled.count), total("Net unreconciled variance", r.variance),
      ...r.pairs.map((p) => ["Reconciled", GL_RECON_PASS[p.pass], ...cells(p.gl), ...cells(p.bank), ""]),
      ...GL_RECON_BUCKETS.flatMap((b) => r.buckets[b.id].map((x) => {
        const l = r.likely[x.row_id];
        const gl = b.id === "unpresented" || b.id === "transit";
        return [b.group, b.label, ...cells(gl ? x : undefined), ...cells(gl ? undefined : x), l ? `${l.id} ${l.date} ${l.amount}` : ""];
      })),
    ], `gl-recon-${one}-${from}-${to}.csv`);
  }

  const [lines, gtechNear, shop, bookAll, opening, gl] = await Promise.all([
    statementLines(undefined, to),
    gtechBankTxns(addDays(from, -5), addDays(to, 5)).catch(() => []),
    shopBankRecords(addDays(from, -7), to).catch(() => []),
    listBook().catch(() => []),
    readOpening().catch(() => ({})),
    glAccountList().catch(() => []),
  ]);
  // the same bank side as the page: the statement, else the bank book (else GTech vouchers, for the cash flow)
  const open = { ...(opening as Awaited<ReturnType<typeof readOpening>>) };
  const book = kind === "cashflow" ? bookAll.filter((e) => !open[e.account] || e.date >= open[e.account]!.date) : bookAll;
  let gtech = gtechNear;
  const sides = pickSides(banks, from, to, lines, book, kind === "cashflow" ? gtech : [], force, { keepBook: kind === "cashflow" && !force });
  const needFrom = banks.filter((b) => sides[b] === "gtech" && open[b] && open[b]!.date < addDays(from, -5)).map((b) => open[b]!.date).sort()[0];
  if (needFrom) gtech = await gtechBankTxns(needFrom, addDays(to, 5)).catch(() => gtech);
  // the cash flow is set against GTech's ledger totals, as on the page
  if (kind === "cashflow") {
    const ledger = await gtechLedgerTotals(from, to).catch(() => null);
    const led = withLedgerTotals(gtech, banks, sides, ledger, from, to, open);
    gtech = led.gtech;
    Object.assign(open, led.opening);
  }
  const { all, recon, map, coverage } = bankSide({
    banks, from, to, sides, statement: lines, book, gtech: gtech.filter((g) => banks.includes(g.account)), shop: shop.filter((r) => r.date <= to),
    glName: new Map(gl.map((g) => [g.code, g.name])),
  });
  const source = banks.map((b) => `${bankOf(b)?.short}: ${sideLabel(sides[b], b, from, to, lines)}${sides[b] === "book" && coverage[b]?.lastBook && coverage[b].lastBook < to ? ` (not complete: no entries after ${coverage[b].lastBook})` : ""}`).join("; ");

  if (kind === "cashflow") {
    const cf = cashFlow(all, map, account, from, to, open);
    return csvResponse([
      ["section", "label", "lines", "gross", "deductions", "amount"],
      ["source", source, "", "", "", ""],
      ["opening", cf.opening_source, "", "", "", cf.opening ?? ""],
      ...cf.inflows.map((x) => ["inflow", x.label, x.lines, x.gross, x.gross - x.amount, x.amount]),
      ["inflow", "Total inflows", "", cf.total_in_gross, cf.total_in_gross - cf.total_in, cf.total_in],
      ...cf.outflows.map((x) => ["outflow", x.label, x.lines, "", "", x.amount]),
      ["outflow", "Total outflows", "", "", "", cf.total_out],
      ["closing", "Closing balance", "", "", "", cf.closing ?? ""],
      ["closing", "Closing per the statement", "", "", "", cf.statement_closing ?? ""],
    ], `cash-flow-${account}-${from}-${to}.csv`);
  }

  return csvResponse([
    ["kind", "date", "bank", "narration", "ref", "in", "out", "balance", "status", "gtech_voucher", "gtech_date", "gtech_amount", "gtech_customer_or_payee", "shop_records", "shop_how", "book_entry", "book_gl", "note"],
    ["source", "", "", source, "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
    ...recon.lines.map((x) => [sides[x.line.account] === "statement" ? "statement" : "bank_book", x.line.date, bankOf(x.line.account)?.short, x.line.description, x.line.ref, x.line.credit || "", x.line.debit || "", x.line.balance ?? "", x.status,
      x.gtech?.id || "", x.gtech?.date || "", x.gtech?.amount ?? "", x.gtech ? `${x.gtech.party} ${x.gtech.party_name}`.trim() : "",
      x.shop ? x.shop.records.map((r) => `${r.id} ${r.store_name} ${r.date} ${r.amount}`).join(" + ") : "", x.shop?.how || "", x.book?.id || "", x.book ? `${x.book.gl_code} ${x.book.gl_name}` : "", x.line.note]),
    ...recon.extra_in_gtech.map((g) => ["extra_in_gtech", g.date, bankOf(g.account)?.short, "", g.ref, g.side === "in" ? g.amount : "", g.side === "out" ? g.amount : "", "", "extra_in_gtech", g.id, g.date, g.amount, `${g.party} ${g.party_name}`.trim(), "", "", "", "", ""]),
    ...recon.unmatched_shop.map((r) => [r.type === "deposit" ? "unmatched_cash_deposit" : "unmatched_card_settlement", r.date, r.bank.toUpperCase(), r.store_name, r.ref, r.amount, "", "", "not_in_bank", "", "", "", "", r.id, "", "", "", ""]),
  ], `bank-recon-${account}-${from}-${to}.csv`);
}
