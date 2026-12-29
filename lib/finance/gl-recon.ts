// Bank account vs its GTech GL code (Finance > Bank > GL reconciliation; spec of 28 Dec 2026). Pure, tested in
// gl-recon.test.ts. Both sides become GlReconRow (signed amount, cleaned reference, shop, own row id).
// Deposits (money in) are matched on date, amount and shop, never on the reference: finance's deposits carry none
// (their rule, 29 Dec 2026). The date may differ by up to 3 days, nearest first. That is pass 4.
// Payments (money out) carry cheque and transfer numbers, so the date does not decide: a voucher
// may be six months older than its cheque. Three passes:
//   1. amount + reference, same date
//   2. amount + reference, up to GL_RECON_DAYS apart
//   3. amount + one side's reference inside the other side's text, up to GL_RECON_DAYS apart
// What is left falls in four buckets. A left-over pair with the same amount within 3 days but another shop (deposits)
// or no shared reference (payments) is marked on both rows as a likely pair; it is NOT counted as reconciled.
import { DATE_WINDOW, DEPTS, GL_RECON_DAYS, GL_RECON_DEPOSIT_GAP, GTECH_PARTY_DEPTS, GTECH_PARTY_STORE } from "@/lib/constants";
import type { BookEntry, GlRecon, GlReconBucket, GlReconPair, GlReconRow, GtechTxn, Opening, StatementLine } from "@/lib/types";
import { days, money } from "@/lib/finance/bank-recon";

/** Capitals and digits only, no leading zeros: "0001234", "1234." and "12 34" are one reference. */
export const cleanRef = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+/, "");
const flat = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

// "Merchant" or "payfast" is on hundreds of lines, so a word alone never pairs lines on different dates
const isNumbered = (ref: string) => /\d/.test(ref);

/** The bank book departments a GTech customer's receipt may be entered under: its own shop, or the ecommerce ones. */
export const partyDepts = (party: string): string[] => {
  const store = GTECH_PARTY_STORE[party];
  return store ? Object.keys(DEPTS).filter((d) => DEPTS[d].store === store) : GTECH_PARTY_DEPTS[party] || [];
};

export function glRows(txns: GtechTxn[]): GlReconRow[] {
  return txns.map((g, i) => ({
    row_id: `G${i + 1}`, id: g.id, date: g.date, amount: money(g.side === "in" ? g.amount : -g.amount), ref: g.ref, key: cleanRef(g.ref),
    description: [g.party, g.party_name].filter(Boolean).join(" "), depts: g.side === "in" ? partyDepts(g.party) : [],
  }));
}

export function bankRows(lines: StatementLine[]): GlReconRow[] {
  return lines.map((l, i) => ({ row_id: `B${i + 1}`, id: l.id, date: l.date, amount: money(l.credit - l.debit), ref: l.ref, key: cleanRef(l.ref), description: l.description, depts: l.dept ? [l.dept] : [] }));
}

/** GTech keeps most bank vouchers in whole rupees rounded (82,820.80 as 82,821) or with the paisa dropped (2,557.65 as 2,557), so a whole-rupee GL amount also equals those. A deposit may also differ by up to 90 paisa either way. */
export const sameAmount = (gl: number, bank: number) =>
  Math.sign(gl) === Math.sign(bank) && (money(gl - bank) === 0 || (gl > 0 && Math.abs(money(gl - bank)) <= GL_RECON_DEPOSIT_GAP) || (Number.isInteger(gl) && (Math.abs(gl - bank) <= 0.5 || Math.trunc(bank) === gl)));

const inside = (key: string, text: string) => key.length >= 4 && isNumbered(key) && flat(text).includes(key);

/** Takes the closest-dated pairs first, each row once. Removes what it pairs from both lists. */
function pass(gl: GlReconRow[], bank: GlReconRow[], window: number, ok: (g: GlReconRow, b: GlReconRow) => boolean): [GlReconRow, GlReconRow][] {
  const found: { g: GlReconRow; b: GlReconRow; gap: number; off: number }[] = [];
  for (const g of gl) for (const b of bank) {
    if (!sameAmount(g.amount, b.amount)) continue;
    const gap = Math.abs(days(g.date, b.date));
    if (gap <= window && ok(g, b)) found.push({ g, b, gap, off: Math.abs(g.amount - b.amount) });
  }
  found.sort((x, y) => x.gap - y.gap || x.off - y.off);
  const used = new Set<string>();
  const out: [GlReconRow, GlReconRow][] = [];
  for (const { g, b } of found) {
    if (used.has(g.row_id) || used.has(b.row_id)) continue;
    used.add(g.row_id).add(b.row_id);
    out.push([g, b]);
  }
  const drop = (l: GlReconRow[]) => l.splice(0, l.length, ...l.filter((r) => !used.has(r.row_id)));
  drop(gl);
  drop(bank);
  return out;
}

const sum = (rows: { amount: number }[]) => money(rows.reduce((s, r) => s + r.amount, 0));

/**
 * `gl` and `bank` may reach outside [from, to] so a cheque can find its other half; only rows dated inside are reported.
 * The variance is (GL closing + bank-only items) - (bank closing + GL-only items): zero when every rupee is explained.
 * A pair whose other half is dated after `to` was still open on that day, so it adjusts the balance like a missing item.
 */
export function glReconcile(opts: {
  gl: GlReconRow[]; bank: GlReconRow[]; from: string; to: string;
  glBalance: { opening: number; closing: number } | null; bankBalance: { opening: number | null; closing: number | null };
}): GlRecon {
  const { from, to, glBalance, bankBalance } = opts;
  const inRange = (r: GlReconRow) => r.date >= from && r.date <= to;
  const gl = [...opts.gl], bank = [...opts.bank];
  const all: GlReconPair[] = [];
  const add = (n: GlReconPair["pass"], pairs: [GlReconRow, GlReconRow][]) => { for (const [g, b] of pairs) all.push({ pass: n, gl: g, bank: b, gap_days: days(g.date, b.date) }); };
  // both rows of a pair have the same sign (sameAmount), so testing one side is enough
  const paid = (g: GlReconRow) => g.amount < 0;
  const sameRef = (g: GlReconRow, b: GlReconRow) => paid(g) && !!g.key && g.key === b.key;
  add(1, pass(gl, bank, 0, sameRef));
  add(2, pass(gl, bank, GL_RECON_DAYS, (g, b) => sameRef(g, b) && isNumbered(g.key)));
  add(3, pass(gl, bank, GL_RECON_DAYS, (g, b) => paid(g) && (inside(g.key, `${b.description} ${b.ref}`) || inside(b.key, `${g.description} ${g.ref}`))));
  add(4, pass(gl, bank, DATE_WINDOW, (g, b) => !paid(g) && g.depts.some((d) => b.depts.includes(d))));

  const likely: GlRecon["likely"] = {};
  const glLeft = [...gl], bankLeft = [...bank];
  for (const [g, b] of pass(gl, bank, DATE_WINDOW, () => true)) { likely[g.row_id] = b; likely[b.row_id] = g; }

  const pairs = all.filter((p) => inRange(p.gl) || inRange(p.bank)).sort((a, b) => (a.gl.date < b.gl.date ? -1 : a.gl.date > b.gl.date ? 1 : 0));
  const g = glLeft.filter(inRange), b = bankLeft.filter(inRange);
  const buckets: Record<GlReconBucket, GlReconRow[]> = {
    unpresented: g.filter((r) => r.amount < 0), transit: g.filter((r) => r.amount > 0),
    credits: b.filter((r) => r.amount > 0), debits: b.filter((r) => r.amount < 0),
  };
  const glOnly = money(sum(g) + sum(pairs.filter((p) => inRange(p.gl) && p.bank.date > to).map((p) => p.gl)));
  const bankOnly = money(sum(b) + sum(pairs.filter((p) => inRange(p.bank) && p.gl.date > to).map((p) => p.bank)));
  const known = glBalance && bankBalance.closing != null;
  return {
    pairs, buckets, likely,
    reconciled: { count: pairs.length, in: sum(pairs.filter((p) => p.gl.amount > 0).map((p) => p.gl)), out: Math.abs(sum(pairs.filter((p) => p.gl.amount < 0).map((p) => p.gl))) },
    likely_count: g.filter((r) => likely[r.row_id]).length + b.filter((r) => likely[r.row_id] && !inRange(likely[r.row_id])).length,
    gl_balance: glBalance, bank_balance: bankBalance,
    gl_only: glOnly, bank_only: bankOnly,
    variance: known ? money(glBalance.closing + bankOnly - (bankBalance.closing! + glOnly)) : null,
    // the two known causes of a variance: the balances already differed on the first day, and ledger postings with no voucher to list
    opening_gap: glBalance && bankBalance.opening != null ? money(glBalance.opening - bankBalance.opening) : null,
    unlisted: glBalance ? money(glBalance.closing - glBalance.opening - sum(opts.gl.filter(inRange))) : null,
  };
}

/** The bank book's balance at the start of `from` and the end of `to`; blank before the day its opening balance was set. */
export function bookBalanceOn(entries: Pick<BookEntry, "date" | "mode" | "amount" | "void">[], open: Opening | null | undefined, from: string, to: string) {
  const upTo = (ok: (d: string) => boolean) => money(entries.filter((e) => !e.void && e.date >= open!.date && ok(e.date)).reduce((s, e) => s + (e.mode === "in" ? e.amount : -e.amount), open!.amount));
  return { opening: open && from >= open.date ? upTo((d) => d < from) : null, closing: open && to >= open.date ? upTo((d) => d <= to) : null };
}

/** The statement's own running balance around the lines dated [from, to]; blank when it has no balance column. A bank with no line there keeps the balance of its last line before. */
export function statementBalanceOn(lines: StatementLine[], from: string, to: string) {
  const mine = lines.filter((l) => l.date >= from && l.date <= to);
  if (!mine.length) {
    const before = lines.filter((l) => l.date < from).at(-1)?.balance ?? null;
    return { opening: before, closing: before };
  }
  const first = mine[0], last = mine[mine.length - 1];
  return { opening: first?.balance != null ? money(first.balance - first.credit + first.debit) : null, closing: last?.balance ?? null };
}
