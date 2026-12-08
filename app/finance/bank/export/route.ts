import { requireModule } from "@/lib/access";
import { csvResponse } from "@/lib/services/csv";
import { listBook, readOpening, statementLines } from "@/lib/records/bank";
import { gtechBankTxns, shopBankRecords } from "@/lib/live/bank-recon";
import { BANKS, DEPTS, TYPES, bankOf, cashFlow, reconcile, type BankId } from "@/lib/finance/bank-recon";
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

  if (kind === "book") {
    const month = /^\d{4}-\d{2}$/.test(u.searchParams.get("month") || "") ? u.searchParams.get("month")! : "";
    const rows = (await listBook()).filter((e) => banks.includes(e.account) && (!month || e.date.startsWith(month))).sort((a, b) => a.seq - b.seq);
    return csvResponse([
      ["id", "date", "bank", "mode", "in", "out", "type", "department", "gl_code", "gl_name", "ref", "note", "void", "void_reason", "replaces", "by", "at"],
      ...rows.map((e) => [e.id, e.date, bankOf(e.account)?.short, e.mode === "in" ? "Incoming Receipt" : "Outgoing Payment", e.mode === "in" ? e.amount : "", e.mode === "out" ? e.amount : "", TYPES[e.type]?.label || e.type, DEPTS[e.dept]?.label || e.dept, e.gl_code, e.gl_name, e.ref, e.note, e.void ? "yes" : "", e.void_reason || "", e.replaces || "", e.by_name || e.by, e.at]),
    ], `bank-book${month ? "-" + month : ""}.csv`);
  }

  const [lines, gtech, shop, book] = await Promise.all([
    statementLines(undefined, to),
    gtechBankTxns(addDays(from, -5), addDays(to, 5)).catch(() => []),
    shopBankRecords(addDays(from, -7), to).catch(() => []),
    listBook().catch(() => []),
  ]);
  const inRange = lines.filter((l) => banks.includes(l.account) && l.date >= from && l.date <= to);
  const recon = reconcile(inRange, gtech.filter((g) => banks.includes(g.account)), shop.filter((r) => r.date <= to), book);

  if (kind === "cashflow") {
    const cf = cashFlow(lines, new Map(recon.lines.map((x) => [x.line.id, x])), account, from, to, await readOpening());
    return csvResponse([
      ["section", "label", "lines", "amount"],
      ["opening", cf.opening_source, "", cf.opening ?? ""],
      ...cf.inflows.map((x) => ["inflow", x.label, x.lines, x.amount]),
      ["inflow", "Total inflows", "", cf.total_in],
      ...cf.outflows.map((x) => ["outflow", x.label, x.lines, x.amount]),
      ["outflow", "Total outflows", "", cf.total_out],
      ["closing", "Closing balance", "", cf.closing ?? ""],
      ["closing", "Closing per the statement", "", cf.statement_closing ?? ""],
    ], `cash-flow-${account}-${from}-${to}.csv`);
  }

  return csvResponse([
    ["kind", "date", "bank", "narration", "ref", "in", "out", "balance", "status", "gtech_voucher", "gtech_date", "gtech_amount", "gtech_customer_or_payee", "shop_records", "shop_how", "book_entry", "book_gl", "note"],
    ...recon.lines.map((x) => ["statement", x.line.date, bankOf(x.line.account)?.short, x.line.description, x.line.ref, x.line.credit || "", x.line.debit || "", x.line.balance ?? "", x.status,
      x.gtech?.id || "", x.gtech?.date || "", x.gtech?.amount ?? "", x.gtech ? `${x.gtech.party} ${x.gtech.party_name}`.trim() : "",
      x.shop ? x.shop.records.map((r) => `${r.id} ${r.store_name} ${r.date} ${r.amount}`).join(" + ") : "", x.shop?.how || "", x.book?.id || "", x.book ? `${x.book.gl_code} ${x.book.gl_name}` : "", x.line.note]),
    ...recon.extra_in_gtech.map((g) => ["extra_in_gtech", g.date, bankOf(g.account)?.short, "", g.ref, g.side === "in" ? g.amount : "", g.side === "out" ? g.amount : "", "", "extra_in_gtech", g.id, g.date, g.amount, `${g.party} ${g.party_name}`.trim(), "", "", "", "", ""]),
    ...recon.unmatched_shop.map((r) => [r.type === "deposit" ? "unmatched_cash_deposit" : "unmatched_card_settlement", r.date, r.bank.toUpperCase(), r.store_name, r.ref, r.amount, "", "", "not_in_bank", "", "", "", "", r.id, "", "", "", ""]),
  ], `bank-recon-${account}-${from}-${to}.csv`);
}
