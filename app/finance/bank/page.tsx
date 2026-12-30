import { Info } from "@/components/info";
import { BANKS, BANK_STATUS, BANK_VIEWS, DEPTS, GL_RECON_BUCKETS, GL_RECON_PASS, H2, MODES, NO_STATEMENT, SIDE_LABEL, TYPES } from "@/lib/constants";
import type { BankId, BankQ, BankSide, BookEntry, GlReconRow, GtechTxn, LineMatch, LineStatus, Opening, ShopRecord, StatementLine } from "@/lib/types";
import { Suspense } from "react";
import { BlockLoading } from "@/components/block-loading";
import Link from "next/link";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Disclosure } from "@/components/disclosure";
import { cn } from "cn";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { FinanceNav } from "../_nav";
import { addEntryAction, editEntryAction, importOldBankAction, importStatementAction, lineNoteAction, saveOpeningsAction, voidEntryAction } from "@/lib/actions/bank";
import { listBook, readOpening, statementLines } from "@/lib/records/bank";
import { oldBankPlan } from "@/lib/live/bank-old-import";
import { BankStatementUpload } from "@/components/bank-statement-upload";
import { glAccountList, gtechBankTxns, gtechLedgerTotals, shopBankRecords } from "@/lib/live/bank-recon";
import { balanceBreaks, bankOf, bankSide, bookBalances, bookChangeText, cashFlow, matchBook, pickSides, sideLabel, withLedgerTotals, withPostexReceipts } from "@/lib/finance/bank-recon";
import { loadGlRecon } from "@/lib/live/gl-recon";
import { postexReceipts } from "@/lib/live/postex-receipts";
import { addDays, isDay, monthStart, pktToday } from "@/lib/services/dates";
import { LinkTabs } from "@/components/link-tabs";
import { requireModule } from "@/lib/access";
import { userMessage } from "@/lib/services/errors";

export const dynamic = "force-dynamic";

const rs = (v: number | null | undefined) => (v == null ? "" : `Rs ${Math.round(v).toLocaleString("en-PK")}`);

const Pill = ({ tone, children }: { tone: string; children: React.ReactNode }) => <Badge variant="secondary" className={cn("h-auto whitespace-normal", tone)}>{children}</Badge>;

async function attempt<T>(fn: () => Promise<T>): Promise<{ data: T | null; error: string }> {
  try {
    return { data: await fn(), error: "" };
  } catch (e) {
    return { data: null, error: userMessage(e, "failed", 240) };
  }
}

export default async function BankPage({ searchParams }: { searchParams: Promise<BankQ> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const today = pktToday();
  const view = BANK_VIEWS.some((v) => v.id === q.view) ? (q.view as (typeof BANK_VIEWS)[number]["id"]) : "recon";
  // the GL reconciliation is one bank against its own GL code, so it has no "all banks"
  const account: BankId | "all" = bankOf(q.account || "") ? (q.account as BankId) : view === "gl" ? "hbl" : "all";
  const from = isDay(q.from) ? q.from! : monthStart(today, 0);
  const to = isDay(q.to) && q.to! >= from ? q.to! : today;
  const side: BankSide | undefined = q.side === "statement" || q.side === "book" || q.side === "gtech" ? q.side : undefined;
  const base = { view, account: account === "all" ? undefined : account, from, to, side };
  const href = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...base, ...extra })) if (v) p.set(k, v);
    return `/finance/bank?${p.toString()}`;
  };

  return (
    <Shell title="Finance bank" email={email}>
      <FinanceNav active="bank" />
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={2}
        text="Each bank, reconciled three ways. The bank statement (uploaded under Statements; until one covers the dates, finance's bank book stands in for it, and says so) against GTech's bank ledger (receipt vouchers, payment vouchers, and journal lines on 01020110020002 and 01020110020005, with the GTech customer each receipt was credited to), against the shops' Cash Deposits and Card Settlements from My Outlet > Cash, and against finance's own bank book. Nothing is posted to GTech. A side that cannot be read shows blank, never an estimate."
      />
      <LinkTabs label="Bank views" items={BANK_VIEWS.map((v) => ({ href: href({ view: v.id, page: undefined }), label: v.label, current: v.id === view }))} />
      {q.error ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">{q.error}</AlertDescription></Alert> : null}
      {q.done ? <Alert variant="success" className="mt-4"><AlertDescription className="text-inherit">{q.done}</AlertDescription></Alert> : null}

      {view === "recon" || view === "gl" || view === "cashflow" ? (
        // keyed on the choice, so the date boxes show the dates in the address after Show (an unkeyed form kept the old ones)
        <form key={`${view}:${account}:${from}:${to}:${side || ""}`} method="get" action="/finance/bank" className="mt-4 flex flex-wrap items-end gap-2">
          <input type="hidden" name="view" value={view} />
          <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">Bank
            <NativeSelect name="account" defaultValue={account}>
              {view === "gl" ? null : <NativeSelectOption value="all">All banks</NativeSelectOption>}
              {BANKS.map((b) => <NativeSelectOption key={b.id} value={b.id}>{b.short}</NativeSelectOption>)}
            </NativeSelect>
          </Label>
          <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">From<Input type="date" name="from" defaultValue={from} /></Label>
          <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">To<Input type="date" name="to" defaultValue={to} max={today} /></Label>
          <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">Bank side
            <NativeSelect name="side" defaultValue={side || ""}>
              <NativeSelectOption value="">Statement, else bank book{view === "cashflow" ? ", else GTech" : ""}</NativeSelectOption>
              <NativeSelectOption value="statement">Statement only</NativeSelectOption>
              <NativeSelectOption value="book">Bank book only</NativeSelectOption>
              {view === "cashflow" ? <NativeSelectOption value="gtech">GTech vouchers only</NativeSelectOption> : null}
            </NativeSelect>
          </Label>
          <Button type="submit" size="sm">Show</Button>
          <a className="px-2 py-2 text-sm underline" href={`/finance/bank/export?kind=${view}&from=${from}&to=${to}&account=${account}${side ? `&side=${side}` : ""}`}>CSV</a>
        </form>
      ) : null}

      {/* the tabs and the date form show at once; the figures stream in. Keyed on the choice so a new one shows loading. */}
      <Suspense key={`${view}:${account}:${from}:${to}:${side || ""}:${q.status || ""}:${q.page || ""}`} fallback={<BlockLoading label={BANK_VIEWS.find((v) => v.id === view)?.label || "the figures"} />}>
      {view === "recon" ? <ReconView account={account} from={from} to={to} side={side === "gtech" ? undefined : side} status={q.status} page={readPage(q.page)} href={href} /> : null}
      {view === "gl" && account !== "all" ? <GlReconView account={account} from={from} to={to} side={side === "gtech" ? undefined : side} show={q.status} page={readPage(q.page)} href={href} /> : null}
      {view === "cashflow" ? <CashFlowView account={account} from={from} to={to} side={side} /> : null}
      {view === "book" ? <BookView q={q} today={today} href={href} /> : null}
      {view === "import" ? <ImportView href={href} old={q.old === "1"} /> : null}
      </Suspense>
    </Shell>
  );
}

// ---------------------------------------------------------------- reconciliation

async function loadSides(from: string, to: string) {
  // GTech and the shops are read a few days either side, so a voucher or a slip just over the edge still pairs
  const [lines, gtech, shop, book, gl] = await Promise.all([
    attempt(() => statementLines(addDays(from, -10), to)),
    attempt(() => gtechBankTxns(addDays(from, -5), addDays(to, 5))),
    attempt(() => shopBankRecords(addDays(from, -7), to)),
    attempt(() => listBook()),
    attempt(() => gtechLedgerTotals(from, to)),
  ]);
  return { lines, gtech, shop, book, gl };
}

async function ReconView({ account, from, to, side, status, page, href }: { account: BankId | "all"; from: string; to: string; side?: BankSide; status?: string; page: number; href: (x: Record<string, string | undefined>) => string }) {
  const { lines, gtech, shop, book, gl } = await loadSides(from, to);
  const banks = account === "all" ? BANKS.map((b) => b.id) : [account];
  // the statement is the bank side; for a bank with no statement line in the period, the bank book stands in (labelled)
  const sides = pickSides(banks, from, to, lines.data || [], book.data || [], [], side);
  const { recon } = bankSide({
    banks, from, to, sides, statement: lines.data || [], book: book.data || [],
    gtech: (gtech.data || []).filter((g) => banks.includes(g.account)), shop: (shop.data || []).filter((r) => r.date <= to),
  });
  const label = (b: BankId) => sideLabel(sides[b], b, from, to, lines.data || []);
  const inRange = recon.lines.map((x) => x.line);
  const breaks = balanceBreaks(inRange);
  const shown = recon.lines.filter((x) => {
    if (!status) return true;
    if (status === "shop") return !!x.shop;
    if (status === "noshop") return x.line.credit > 0 && !x.shop;
    return x.status === status;
  });
  const pg = slicePage(shown, page);
  const tile = (key: string, label: string, n: number, tone: string, sub: string) => (
    <Link href={href({ status: status === key ? undefined : key, page: undefined })} className="block rounded-xl">
      <Card className={cn("h-full", status === key && "ring-2 ring-primary")}>
        <CardContent>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className={`mt-1 text-2xl font-semibold tabular-nums ${n ? tone : ""}`}>{n}</p>
          <p className="mt-1 text-xs text-muted-foreground">{sub}</p>
        </CardContent>
      </Card>
    </Link>
  );
  const totals = (side: "credit" | "debit") => inRange.reduce((s, l) => s + l[side], 0);

  return (
    <>
      {[lines, gtech, shop, book].map((x, i) => x.error ? <Card key={i} className="mt-4"><CardContent>{["Statement lines", "GTech bank ledger (SQL)", "Shop cash records", "Bank book"][i]} could not be read: {x.error}</CardContent></Card> : null)}
      <Card className="mt-4">
        <CardContent>
          Bank side: {banks.map((b) => `${bankOf(b)?.short} - ${label(b)}`).join("; ")}.
          {banks.some((b) => label(b) !== SIDE_LABEL.statement) ? <> Upload the statement under <Link className="underline" href={href({ view: "import", status: undefined })}>Statements</Link> to reconcile against the bank&apos;s own record.</> : null}
        </CardContent>
      </Card>
      {!inRange.length && !lines.error ? <Card className="mt-4"><CardContent>No statement lines and no bank book entries for these dates, so every GTech voucher has nothing to pair with. The vouchers are listed below.</CardContent></Card> : null}

      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-8">
        {tile("matched", "Matched", recon.counts.matched, "text-emerald-700", "same date, amount, bank")}
        {tile("amount_mismatch", "Amount mismatch", recon.counts.amount_mismatch, "text-amber-700", "same day, amount differs")}
        {tile("date_mismatch", "Date mismatch", recon.counts.date_mismatch, "text-amber-700", "same amount, 1-3 days apart")}
        {tile("missing_in_gtech", "Missing in GTech", recon.counts.missing_in_gtech, "text-red-700", "on the statement, no voucher")}
        <a href="#extra" className="block rounded-xl"><Card className="h-full"><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Extra in GTech</p><p className={`mt-1 text-2xl font-semibold tabular-nums ${recon.counts.extra_in_gtech ? "text-red-700" : ""}`}>{gtech.error ? "—" : recon.counts.extra_in_gtech}</p><p className="mt-1 text-xs text-muted-foreground">voucher, not on the statement</p></CardContent></Card></a>
        {tile("shop", "Shop record found", recon.counts.credits_with_shop, "text-emerald-700", "credit tied to a deposit or slip")}
        <a href="#shop" className="block rounded-xl"><Card className="h-full"><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Unmatched deposits</p><p className={`mt-1 text-2xl font-semibold tabular-nums ${recon.counts.unmatched_deposits ? "text-red-700" : ""}`}>{shop.error ? "—" : recon.counts.unmatched_deposits}</p><p className="mt-1 text-xs text-muted-foreground">shop cash deposits not in the bank</p></CardContent></Card></a>
        <a href="#shop" className="block rounded-xl"><Card className="h-full"><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Unmatched card slips</p><p className={`mt-1 text-2xl font-semibold tabular-nums ${recon.counts.unmatched_settlements ? "text-red-700" : ""}`}>{shop.error ? "—" : recon.counts.unmatched_settlements}</p><p className="mt-1 text-xs text-muted-foreground">card settlements not in the bank</p></CardContent></Card></a>
      </section>

      <h2 className={H2}>Totals for the period</h2>
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
        <Table>
          <TableHeader><TableRow><TableHead>Bank</TableHead><TableHead className="text-right">Bank side in</TableHead><TableHead className="text-right">GTech vouchers in</TableHead><TableHead className="text-right">GTech ledger debits</TableHead><TableHead className="text-right">Bank side out</TableHead><TableHead className="text-right">GTech vouchers out</TableHead><TableHead className="text-right">GTech ledger credits</TableHead><TableHead className="text-right">GTech closing</TableHead></TableRow></TableHeader>
          <TableBody>
            {BANKS.filter((b) => banks.includes(b.id)).map((b) => {
              const mine = inRange.filter((l) => l.account === b.id);
              const v = (gtech.data || []).filter((g) => g.account === b.id && g.date >= from && g.date <= to);
              const t = gl.data?.find((x) => x.account === b.id);
              return (
                <TableRow key={b.id}>
                  <TableCell>{b.label}<div className="text-xs text-muted-foreground">GL {b.gl_code} · {label(b.id)}</div></TableCell>
                  <TableCell className="text-right tabular-nums">{mine.length ? rs(mine.reduce((s, l) => s + l.credit, 0)) : ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{gtech.error ? "" : rs(v.filter((g) => g.side === "in").reduce((s, g) => s + g.amount, 0))}</TableCell>
                  <TableCell className="text-right tabular-nums">{t ? rs(t.debit) : ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{mine.length ? rs(mine.reduce((s, l) => s + l.debit, 0)) : ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{gtech.error ? "" : rs(v.filter((g) => g.side === "out").reduce((s, g) => s + g.amount, 0))}</TableCell>
                  <TableCell className="text-right tabular-nums">{t ? rs(t.credit) : ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{t ? rs(t.closing) : ""}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        </CardContent>
      </Card>
      <p className="mt-1 text-xs text-muted-foreground">{gl.error ? `GTech ledger totals could not be read (GL API): ${gl.error}. ` : gl.data ? "" : "GTech ledger totals: GTECH_API_KEY is not set. "}Ledger debits and credits are every posting on the bank GL. Bank side in {rs(totals("credit"))}, out {rs(totals("debit"))}. <Info>The GTech columns are receipt vouchers, payment vouchers, and journal lines from direct bills.</Info></p>
      {breaks.length ? <Card className="mt-4"><CardContent>{breaks.length} place{breaks.length === 1 ? "" : "s"} where the running balance does not follow the line before (a missing or doubled line in the statement): {breaks.slice(0, 5).map((b) => `${b.account.toUpperCase()} ${b.date} expected ${rs(b.expected)} found ${rs(b.found)}`).join("; ")}</CardContent></Card> : null}

      <h2 className={H2}>Statement lines{status ? ` · ${BANK_STATUS[status as LineStatus]?.label || (status === "shop" ? "with a shop record" : status)}` : ""}</h2>
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Bank</TableHead><TableHead>Narration</TableHead><TableHead className="text-right">In</TableHead><TableHead className="text-right">Out</TableHead><TableHead>GTech</TableHead><TableHead>Shop record</TableHead><TableHead>Book · note</TableHead></TableRow></TableHeader>
            <TableBody>
              {pg.total === 0 ? <TableRow><TableCell colSpan={8} className="text-muted-foreground">Nothing here.</TableCell></TableRow> : pg.rows.map((x) => <LineRow key={x.line.account + x.line.id} x={x} from={from} to={to} account={account} editable={sides[x.line.account] === "statement"} />)}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pager {...pg} href={(n) => pageHref("/finance/bank", { view: "recon", account: account === "all" ? undefined : account, from, to, status, side }, n)} />

      <h2 id="extra" className={H2}>Extra in GTech · vouchers on the bank ledger with no bank-side line ({recon.extra_in_gtech.length})</h2>
      <VoucherTable rows={recon.extra_in_gtech} empty={gtech.error ? "GTech could not be read." : inRange.length ? "None." : "No bank-side lines for these dates, so nothing is called extra."} />
      {!inRange.length && !gtech.error ? (
        <>
          <h2 className={H2}>GTech bank ledger vouchers for these dates</h2>
          <VoucherTable rows={(gtech.data || []).filter((g) => banks.includes(g.account) && g.date >= from && g.date <= to)} empty="No vouchers." />
        </>
      ) : null}

      <h2 id="shop" className={H2}>Shop deposits and card settlements not found in the bank ({recon.unmatched_shop.length})</h2>
      <ShopTable rows={recon.unmatched_shop} empty={shop.error ? "The shop records could not be read." : inRange.length ? "None." : "No statement for these dates."} />
    </>
  );
}

function LineRow({ x, from, to, account, editable }: { x: LineMatch; from: string; to: string; account: BankId | "all"; editable: boolean }) {
  const l = x.line;
  const st = BANK_STATUS[x.status];
  return (
    <TableRow>
      <TableCell className="whitespace-nowrap">{l.date}</TableCell>
      <TableCell>{bankOf(l.account)?.short}</TableCell>
      <TableCell className="max-w-72"><div>{l.description}</div>{l.ref ? <div className="text-xs text-muted-foreground">{l.ref}</div> : null}<div className="text-xs text-muted-foreground">{l.category}</div></TableCell>
      <TableCell className="text-right tabular-nums">{l.credit ? rs(l.credit) : ""}</TableCell>
      <TableCell className="text-right tabular-nums">{l.debit ? rs(l.debit) : ""}</TableCell>
      <TableCell className="text-xs">
        <Pill tone={st.tone}>{st.label}</Pill>
        {x.gtech ? (
          <div className="mt-1">
            {x.gtech.id} · {x.gtech.date}{x.gap_days ? ` (${x.gap_days > 0 ? "+" : ""}${x.gap_days}d)` : ""}
            {x.gap_amount != null ? <span className="text-amber-700"> · GTech {rs(x.gtech.amount)}, off by {rs(x.gap_amount)}</span> : null}
            {x.gtech.party_name ? <div className="text-muted-foreground">{x.gtech.side === "in" ? "Customer" : "Paid to"}: {x.gtech.party} {x.gtech.party_name}</div> : null}
          </div>
        ) : null}
      </TableCell>
      <TableCell className="text-xs">
        {x.shop ? (
          <>
            <Pill tone="bg-emerald-100 text-emerald-800">{x.shop.records[0].type === "deposit" ? "Cash deposit" : "Card settlement"}</Pill>
            <div className="mt-1">{x.shop.records.map((r) => `${r.store_name} ${r.date} ${rs(r.amount)}`).join(" + ")}</div>
            <div className="text-muted-foreground">{x.shop.how}{x.shop.fee ? ` · fee ${rs(x.shop.fee)}` : ""}</div>
            {x.party_store_conflict ? <div className="text-red-700">GTech credited a different customer</div> : null}
          </>
        ) : l.credit > 0 ? <span className="text-muted-foreground">none</span> : null}
      </TableCell>
      <TableCell className="text-xs">
        {x.book ? <div>{x.book.id} · {TYPES[x.book.type]?.label}<div className="text-muted-foreground">{x.book.gl_code} {x.book.gl_name}</div></div> : null}
        {editable ? <form action={lineNoteAction} className="mt-1 flex gap-1">
          <input type="hidden" name="bank" value={l.account} />
          <input type="hidden" name="id" value={l.id} />
          <input type="hidden" name="view" value="recon" />
          <input type="hidden" name="from" value={from} />
          <input type="hidden" name="to" value={to} />
          {account !== "all" ? <input type="hidden" name="account" value={account} /> : null}
          <Input name="note" defaultValue={l.note} placeholder="note / class" className="h-7 w-36 text-xs" />
          <Button type="submit" size="sm" variant="outline">Save</Button>
        </form> : null}
      </TableCell>
    </TableRow>
  );
}

function VoucherTable({ rows, empty }: { rows: GtechTxn[]; empty: string }) {
  return (
    <Card className="mt-2 py-0">
      <CardContent className="px-0">
      <Table>
        <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Bank</TableHead><TableHead>Voucher</TableHead><TableHead>Customer / paid to</TableHead><TableHead>Cheque</TableHead><TableHead className="text-right">In</TableHead><TableHead className="text-right">Out</TableHead></TableRow></TableHeader>
        <TableBody>
          {!rows.length ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">{empty}</TableCell></TableRow> : rows.map((g) => (
            <TableRow key={g.id + g.account}>
              <TableCell>{g.date}</TableCell><TableCell>{bankOf(g.account)?.short}</TableCell><TableCell>{g.id}</TableCell>
              <TableCell>{g.party} {g.party_name}</TableCell><TableCell>{g.ref}</TableCell>
              <TableCell className="text-right tabular-nums">{g.side === "in" ? rs(g.amount) : ""}</TableCell>
              <TableCell className="text-right tabular-nums">{g.side === "out" ? rs(g.amount) : ""}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </CardContent>
    </Card>
  );
}

function ShopTable({ rows, empty }: { rows: ShopRecord[]; empty: string }) {
  return (
    <Card className="mt-2 py-0">
      <CardContent className="px-0">
      <Table>
        <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Shop</TableHead><TableHead>Type</TableHead><TableHead>Bank typed</TableHead><TableHead>Slip / batch</TableHead><TableHead>Record</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
        <TableBody>
          {!rows.length ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">{empty}</TableCell></TableRow> : rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell>{r.date}</TableCell><TableCell>{r.store_name}</TableCell><TableCell>{r.type === "deposit" ? "Cash deposit" : "Card settlement"}</TableCell>
              <TableCell>{r.bank.toUpperCase()}</TableCell><TableCell>{r.ref}</TableCell><TableCell>{r.id}</TableCell>
              <TableCell className="text-right tabular-nums">{rs(r.amount)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- GL reconciliation

// paisa are kept here: this page exists to find small differences
const rs2 = (v: number | null | undefined) => (v == null ? "—" : `Rs ${v.toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

async function GlReconView({ account, from, to, side, show, page, href }: { account: BankId; from: string; to: string; side?: BankSide; show?: string; page: number; href: (x: Record<string, string | undefined>) => string }) {
  const { data, error } = await attempt(() => loadGlRecon(account, from, to, side));
  if (!data) return <Card className="mt-4"><CardContent>The reconciliation could not be read: {error}</CardContent></Card>;
  const { recon: r, bankLabel, ledgerError, lastBank } = data;
  const bank = bankOf(account)!;
  const picked = GL_RECON_BUCKETS.find((b) => b.id === show);
  const tab = picked ? picked.id : "reconciled";
  const fromGl = tab === "unpresented" || tab === "transit";
  const total = (rows: GlReconRow[]) => Math.abs(rows.reduce((s, x) => s + x.amount, 0));
  const kpi = (label: string, value: React.ReactNode, sub: React.ReactNode) => (
    <Card><CardContent>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
      <div className="mt-1 text-xs text-muted-foreground">{sub}</div>
    </CardContent></Card>
  );
  const pairPage = slicePage(r.pairs, page);
  const rowPage = slicePage(picked ? r.buckets[picked.id] : [], page);
  const pager = tab === "reconciled" ? pairPage : rowPage;
  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground">
        {bank.label}, GL {bank.gl_code}. Bank side: {bankLabel}.
        {lastBank && lastBank < to ? ` The bank side stops on ${lastBank}, so later GTech vouchers show as missing in the bank.` : ""}
        {!lastBank ? " There are no bank entries around these dates." : ""}
      </p>
      {ledgerError || !r.gl_balance ? <Card className="mt-4"><CardContent>GTech ledger balances could not be read{ledgerError ? `: ${ledgerError}` : " (GTECH_API_KEY is not set)."}</CardContent></Card> : null}

      <section className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {kpi("Opening balance", <>{rs2(r.gl_balance?.opening)} <span className="text-xs font-normal">GL</span></>, <>Bank {rs2(r.bank_balance.opening)}</>)}
        {kpi("Closing balance", <>{rs2(r.gl_balance?.closing)} <span className="text-xs font-normal">GL</span></>, <>Bank {rs2(r.bank_balance.closing)}</>)}
        {kpi("Reconciled", rs2(r.reconciled.in + r.reconciled.out), <>{r.reconciled.count} transactions · in {rs2(r.reconciled.in)} · out {rs2(r.reconciled.out)}</>)}
        {kpi("Net unreconciled variance", rs2(r.variance), <>GL minus bank, after adding the items missing on each side</>)}
      </section>
      {r.variance ? (
        <p className="mt-2 text-xs text-muted-foreground">
          In the variance: opening balances already differ by {rs2(r.opening_gap)}; ledger postings with no voucher to list {rs2(r.unlisted)}.
          {" "}<Info>GTech shares receipt vouchers, payment vouchers and direct-bill journals line by line. Any other posting on the bank GL is only in the ledger total, so it cannot be matched or listed here. The rest is paisa rounding and pairs that cross the first date.</Info>
        </p>
      ) : null}
      {r.likely_count ? <Card className="mt-4"><CardContent>{r.likely_count} more pair{r.likely_count === 1 ? " has" : "s have"} the same amount within 3 days, but the shop differs or is not known (deposits), or the cheque or transfer number is not on both sides (payments). They stay unreconciled, and the lists below name the likely pair. Correct the shop or the number on the wrong side to reconcile them.</CardContent></Card> : null}

      <section className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[{ id: "reconciled", group: "Matched", label: "Reconciled", hint: "Deposits: date, amount and shop. Payments: amount and reference", n: r.pairs.length, amount: r.reconciled.in + r.reconciled.out },
          ...GL_RECON_BUCKETS.map((b) => ({ ...b, n: r.buckets[b.id].length, amount: total(r.buckets[b.id]) }))].map((t) => (
          <Link key={t.id} href={href({ status: t.id, page: undefined })} aria-current={t.id === tab ? "true" : undefined} className="block rounded-xl">
            <Card className={cn("h-full", t.id === tab && "ring-2 ring-primary")}><CardContent>
              <p className="text-xs text-muted-foreground">{t.group}</p>
              <p className="text-sm font-medium">{t.label}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{t.n}</p>
              <p className="text-xs tabular-nums">{rs2(t.amount)}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t.hint}</p>
            </CardContent></Card>
          </Link>
        ))}
      </section>

      <h2 className={H2}>{picked ? `${picked.group} · ${picked.label}` : "Reconciled"}</h2>
      <Card className="mt-2 py-0"><CardContent className="px-0">
        {tab === "reconciled" ? (
          <Table>
            <TableHeader><TableRow><TableHead>Matched on</TableHead><TableHead>GL date</TableHead><TableHead>Voucher</TableHead><TableHead>GL reference</TableHead><TableHead className="text-right">GL amount</TableHead><TableHead>Bank date</TableHead><TableHead>Bank entry</TableHead><TableHead className="text-right">Bank amount</TableHead></TableRow></TableHeader>
            <TableBody>
              {!pairPage.total ? <TableRow><TableCell colSpan={8} className="text-muted-foreground">No deposit has the same date, amount and shop on both sides, and no payment the same amount and reference.</TableCell></TableRow> : pairPage.rows.map((p) => (
                <TableRow key={p.gl.row_id}>
                  <TableCell className="text-xs">{GL_RECON_PASS[p.pass]}</TableCell>
                  <TableCell className="whitespace-nowrap">{p.gl.date}</TableCell>
                  <TableCell>{p.gl.id}<div className="text-xs text-muted-foreground">{p.gl.description}</div></TableCell>
                  <TableCell>{p.gl.ref}</TableCell>
                  <TableCell className="text-right tabular-nums">{rs2(p.gl.amount)}</TableCell>
                  <TableCell className="whitespace-nowrap">{p.bank.date}{p.gap_days ? <span className="text-xs text-muted-foreground"> ({p.gap_days > 0 ? "+" : ""}{p.gap_days}d)</span> : null}</TableCell>
                  <TableCell>{p.bank.description}<div className="text-xs text-muted-foreground">{p.bank.ref}</div></TableCell>
                  <TableCell className="text-right tabular-nums">{rs2(p.bank.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <Table>
            <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>{fromGl ? "Voucher" : "Bank entry"}</TableHead><TableHead>Description</TableHead><TableHead>Reference</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Likely pair, not confirmed</TableHead></TableRow></TableHeader>
            <TableBody>
              {!rowPage.total ? <TableRow><TableCell colSpan={6} className="text-muted-foreground">None.</TableCell></TableRow> : rowPage.rows.map((x) => {
                const l = r.likely[x.row_id];
                return (
                  <TableRow key={x.row_id}>
                    <TableCell className="whitespace-nowrap">{x.date}</TableCell><TableCell>{x.id}</TableCell><TableCell>{x.description}</TableCell><TableCell>{x.ref}</TableCell>
                    <TableCell className="text-right tabular-nums">{rs2(Math.abs(x.amount))}</TableCell>
                    <TableCell className="text-xs">{l ? <>{l.id} · {l.date} · {rs2(Math.abs(l.amount))}<div className="text-muted-foreground">{l.description}</div></> : ""}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent></Card>
      <Pager {...pager} href={(n) => pageHref("/finance/bank", { view: "gl", account, from, to, status: tab, side }, n)} />
    </>
  );
}

// ---------------------------------------------------------------- cash flow

async function CashFlowView({ account, from, to, side }: { account: BankId | "all"; from: string; to: string; side?: BankSide }) {
  const { lines, gtech, shop, book, gl } = await loadSides(from, to);
  const [opening, everythingRead, glList] = await Promise.all([attempt(() => readOpening()), attempt(() => statementLines(undefined, to)), attempt(() => glAccountList())]);
  // PostEx's own receipts (gross COD less fee and tax) are switched off here: the user wants the cash flow to match GTech's
  // ledger, which posts what reached the bank (the receipt voucher's ChequeAmount). Kept for a later use.
  // const pxReceipts = await attempt(() => postexReceipts());
  const pxReceipts: { data: Awaited<ReturnType<typeof postexReceipts>> | null; error: string } = { data: null, error: "" };
  if (lines.error) return <Card className="mt-4"><CardContent>Statement lines could not be read: {lines.error}</CardContent></Card>;
  // the opening needs the lines before the window too
  const everything = everythingRead.data || lines.data || [];
  const banks = account === "all" ? BANKS.map((b) => b.id) : [account];
  const open: Partial<Record<BankId, Opening>> = { ...(opening.data || {}) };
  // book entries before a bank's opening date are not part of its balance (as on the bank book)
  const bookLive = (book.data || []).filter((e) => !open[e.account] || e.date >= open[e.account]!.date);
  // PostEx Bank money in: PostEx's own receipts where they are complete (GTech posts them late, gross, without charges)
  const px = (list: GtechTxn[]) => (pxReceipts.data ? withPostexReceipts(list, pxReceipts.data) : list);
  let gt = px(gtech.data || []);
  const sides = pickSides(banks, from, to, everything, bookLive, gt, side, { keepBook: !side });
  // GTech as the bank side carries the opening forward voucher by voucher, so it needs every voucher since the opening date
  const needFrom = banks.filter((b) => sides[b] === "gtech" && open[b] && open[b]!.date < addDays(from, -5)).map((b) => open[b]!.date).sort()[0];
  let gtError = gtech.error;
  if (needFrom) {
    const more = await attempt(() => gtechBankTxns(needFrom, addDays(to, 5)));
    if (more.data) gt = px(more.data); else gtError = more.error;
  }
  // set against GTech's ledger totals (opening, and one line for entries this app cannot read line by line)
  const led = withLedgerTotals(gt, banks, sides, gl.data, from, to, open);
  gt = led.gtech;
  Object.assign(open, led.opening);
  const ledgerNotes = led.adjusted.map((b) => bankOf(b)?.short || b);
  const glName = new Map((glList.data || []).map((g) => [g.code, g.name]));
  const { all, map, coverage } = bankSide({ banks, from, to, sides, statement: everything, book: bookLive, gtech: gt, shop: shop.data || [], glName });
  const label = (b: BankId) => sideLabel(sides[b], b, from, to, everything);
  const short = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const gaps = banks.filter((b) => sides[b] === "book" && coverage[b]?.lastBook && coverage[b].lastBook < to);
  const cf = cashFlow(all, map, account, from, to, open);
  const anyLines = all.some((l) => l.date >= from && l.date <= to);
  // Gross | Deductions | Net: a receipt's gross before deductions (PostEx charges, card bank charges); net is what reached the bank
  const row = (label: string, amount: number | null, strong = false, gross?: number) => {
    const c = `text-right tabular-nums ${strong ? "font-medium" : ""}`;
    return (
      <TableRow>
        <TableCell className={strong ? "font-medium" : ""}>{label}</TableCell>
        <TableCell className={`${c} text-muted-foreground`}>{gross == null || amount == null ? "" : rs(gross)}</TableCell>
        <TableCell className={`${c} text-muted-foreground`}>{gross == null || amount == null ? "" : gross - amount ? rs(gross - amount) : "—"}</TableCell>
        <TableCell className={c}>{amount == null ? "" : rs(amount)}</TableCell>
      </TableRow>
    );
  };
  return (
    <>
      {gtError ? <Card className="mt-4"><CardContent>GTech could not be read, so receipts are not named by customer and GTech cannot stand in for a missing statement: {gtError}</CardContent></Card> : null}
      {book.error ? <Card className="mt-4"><CardContent>The bank book could not be read: {book.error}</CardContent></Card> : null}
      <Card className="mt-4">
        <CardContent>
          Built from: {banks.map((b) => `${bankOf(b)?.short} - ${label(b)}`).join("; ")}.
          {banks.some((b) => label(b) !== SIDE_LABEL.statement) ? " Once a statement covering these dates is uploaded, it is used instead." : ""}
          {ledgerNotes.length ? ` ${ledgerNotes.join(", ")}: some entries are posted straight into GTech's accounts, which this app cannot read line by line; they are shown as one "Other ... posted in GTech accounts" line, so the totals match GTech's ledger.` : ""}
          {banks.includes("postex") && sides.postex === "gtech" && pxReceipts.data ? (pxReceipts.data ? ` PostEx money in is PostEx's own receipts paid from ${pxReceipts.data.since} on (gross COD, with PostEx's charges as money out); before that, GTech's vouchers.` : ` PostEx could not be read (${pxReceipts.error}), so PostEx money in is GTech's vouchers only, which lag.`) : ""}
        </CardContent>
      </Card>
      {gaps.length ? (
        <Alert variant="warning" className="mt-4">
          <AlertDescription className="text-inherit">
            Not complete: {gaps.map((b) => `${bankOf(b)?.short} has no bank book entries after ${short(coverage[b].lastBook)}`).join("; ")}, so money in and out after that is missing and the closing balance is only as of that day.
            Enter the bank book up to {short(to)}, or upload the bank statement under Statements. GTech is not used to fill the gap, because its December receipts are not fully posted yet.
          </AlertDescription>
        </Alert>
      ) : null}
      {!anyLines ? <Card className="mt-4"><CardContent>Nothing for these dates: no statement lines, no bank book entries{gtError ? "" : " and no GTech vouchers"}.</CardContent></Card> : null}
      <Card className="mt-4 py-0">
        <CardContent className="px-0">
        <Table>
          <TableHeader><TableRow><TableHead>Cash flow · {account === "all" ? BANKS.map((b) => b.short).join(" + ") : bankOf(account)?.label} · {from} to {to} · {banks.every((b) => label(b) === SIDE_LABEL.statement) ? "statement" : banks.map((b) => `${bankOf(b)?.short}: ${label(b)}`).join(", ")}</TableHead><TableHead className="text-right">Gross</TableHead><TableHead className="text-right">Deductions</TableHead><TableHead className="text-right">Net (PKR)</TableHead></TableRow></TableHeader>
          <TableBody>
            {row("Opening balance", cf.opening, true)}
            <TableRow><TableCell colSpan={4} className="text-xs text-muted-foreground">{cf.opening_source}</TableCell></TableRow>
            <TableRow><TableCell colSpan={4} className="pt-4 text-xs uppercase tracking-wide text-muted-foreground">Inflows</TableCell></TableRow>
            {cf.inflows.map((x) => row(`${x.label} (${x.lines})`, x.amount, false, x.gross))}
            {row("Total inflows", cf.total_in, true, cf.total_in_gross)}
            <TableRow><TableCell colSpan={4} className="pt-4 text-xs uppercase tracking-wide text-muted-foreground">Outflows (by the GL on the book entry, else the note, else GTech&apos;s payee, else the category)</TableCell></TableRow>
            {cf.outflows.map((x) => row(`${x.label} (${x.lines})`, x.amount))}
            {row("Total outflows", cf.total_out, true)}
            {row("Closing balance", cf.closing, true)}
            {banks.every((b) => sides[b] === "statement") ? row("Closing per the statement", cf.statement_closing) : null}
            {cf.difference ? row("Difference (missing or extra statement lines)", cf.difference, true) : null}
          </TableBody>
        </Table>
        </CardContent>
      </Card>
      <p className="mt-2 text-xs text-muted-foreground">The opening comes from the statement&apos;s running balance; without one, from the bank book&apos;s opening ({BANKS.filter((b) => banks.includes(b.id)).map((b) => `${b.short} ${open[b.id] ? `${open[b.id]!.date} ${rs(open[b.id]!.amount)}` : "not set"}`).join(", ")}) carried forward by the lines of the source shown. <Info>Unclassified payments: add a note on the statement line under Reconciliation, or a bank book entry with its GL. GTech lines are receipt vouchers, payment vouchers, and journal lines posted as direct bills.</Info></p>
    </>
  );
}

// ---------------------------------------------------------------- bank book

async function BookView({ q, today, href }: { q: BankQ; today: string; href: (x: Record<string, string | undefined>) => string }) {
  const [book, opening, gl, lines] = await Promise.all([attempt(() => listBook()), attempt(() => readOpening()), attempt(() => glAccountList()), attempt(() => statementLines())]);
  if (book.error) return <Card className="mt-4"><CardContent>The bank book could not be read: {book.error}</CardContent></Card>;
  const entries = (book.data || []).slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.seq - a.seq));
  const bal = bookBalances(entries, opening.data || {});
  const byLine = matchBook(entries, lines.data || []);
  const stmtOf = new Map<string, StatementLine>();
  for (const [lineId, e] of byLine) { const l = (lines.data || []).find((x) => x.id === lineId); if (l) stmtOf.set(e.id, l); }
  const hasStatement = new Set((lines.data || []).map((l) => l.account));
  const month = /^\d{4}-\d{2}$/.test(q.month || "") ? q.month! : "";
  const bank = bankOf(q.account || "")?.id || "";
  const months = [...new Set(entries.map((e) => e.date.slice(0, 7)))].sort().reverse();
  const shown = entries.filter((e) => (!month || e.date.startsWith(month)) && (!bank || e.account === bank));
  const pg = slicePage(shown, readPage(q.page));
  const ed = q.edit ? entries.find((e) => e.id === q.edit && !e.void) : undefined;
  const re = !ed && q.re ? entries.find((e) => e.id === q.re && e.void && !e.replaced_by) : undefined;
  const f = ed || re; // the entry the form starts from
  const list = { view: "book", account: bank || undefined, month: month || undefined, page: q.page };
  const tin = shown.filter((e) => !e.void && e.mode === "in").reduce((s, e) => s + e.amount, 0);
  const tout = shown.filter((e) => !e.void && e.mode === "out").reduce((s, e) => s + e.amount, 0);

  return (
    <>
      <section className="mt-4 grid gap-3 sm:grid-cols-2">
        {bal.map((b) => (
          <Card key={b.id} className="text-base">
            <CardContent>
              <p className="font-medium">{b.label}</p>
              <p className="mt-1 text-sm">Opening {b.opening ? `${b.opening.date}: ${rs(b.opening.amount)}` : <span className="text-red-700">not set</span>}</p>
              <p className="text-sm">In {rs(b.in)} · Out {rs(b.out)} · {b.entries} entries{b.last_date ? `, last ${b.last_date}` : ""}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums">{b.balance == null ? "" : rs(b.balance)}</p>
              <p className="text-xs text-muted-foreground">Book balance now · {hasStatement.has(b.id) ? "statement uploaded: entries pair with its lines" : NO_STATEMENT}</p>
            </CardContent>
          </Card>
        ))}
      </section>

      {opening.error ? <Card className="mt-4"><CardContent>The opening balances could not be read: {opening.error}</CardContent></Card> : (
        <Disclosure summary="Set the opening balances" className="mt-3" triggerClassName="py-0 font-normal text-muted-foreground" contentClassName="px-1 pt-2 pb-1">
          <form action={saveOpeningsAction} className="grid gap-3">
            <p className="text-xs text-muted-foreground">What the bank held at the start of the day. Bank book entries before that day no longer count. Leave a bank blank to keep it as it is. Every change is kept in the settings history.</p>
            {BANKS.map((b) => {
              const o = opening.data?.[b.id];
              return (
                <div key={b.id} className="flex flex-wrap items-end gap-2">
                  <span className="w-20 pb-2 text-sm font-medium">{b.short}</span>
                  <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">Date<Input type="date" name={`date_${b.id}`} defaultValue={o?.date || ""} max={today} /></Label>
                  <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">Balance (Rs)<Input name={`amount_${b.id}`} inputMode="decimal" defaultValue={o ? String(o.amount) : ""} className="w-40" /></Label>
                  <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">Where it comes from<Input name={`source_${b.id}`} maxLength={120} defaultValue={o?.source || ""} placeholder="bank statement, page 1" className="w-64" /></Label>
                </div>
              );
            })}
            <div><Button type="submit" size="sm">Save opening balances</Button></div>
          </form>
        </Disclosure>
      )}

      <h2 id="entry" className={H2}>{ed ? `Edit ${ed.id}` : re ? `Re-enter ${re.id} (voided)` : "New entry"}</h2>
      {/* keyed on the entry, so its values fill the boxes when Edit or re-enter is clicked */}
      <form key={`${ed ? "edit" : "new"}:${f?.id || ""}:${ed?.edited_at || ""}`} action={ed ? editEntryAction : addEntryAction} className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <input type="hidden" name="view" value="book" />
        {re ? <input type="hidden" name="replaces" value={re.id} /> : null}
        {ed ? (
          <>
            <input type="hidden" name="id" value={ed.id} />
            <input type="hidden" name="seen" value={ed.edited_at || ""} />
            <input type="hidden" name="list_account" value={bank} />
            <input type="hidden" name="list_month" value={month} />
            <input type="hidden" name="list_page" value={q.page || ""} />
          </>
        ) : null}
        <Label className="grid content-start gap-1 text-xs leading-normal font-normal text-muted-foreground">Date<Input type="date" name="date" defaultValue={f?.date || today} max={today} /></Label>
        <Label className="grid content-start gap-1 text-xs leading-normal font-normal text-muted-foreground">Bank
          <NativeSelect name="account" defaultValue={f?.account || "hbl"}>{BANKS.map((b) => <NativeSelectOption key={b.id} value={b.id}>{b.label}</NativeSelectOption>)}</NativeSelect>
        </Label>
        <Label className="grid content-start gap-1 text-xs leading-normal font-normal text-muted-foreground">Mode
          <NativeSelect name="mode" defaultValue={f?.mode || "in"}>{Object.entries(MODES).map(([k, v]) => <NativeSelectOption key={k} value={k}>{v}</NativeSelectOption>)}</NativeSelect>
        </Label>
        <Label className="grid content-start gap-1 text-xs leading-normal font-normal text-muted-foreground">Transaction type
          <NativeSelect name="type" defaultValue={f?.type || "cash_deposit"}>{Object.entries(TYPES).map(([k, v]) => <NativeSelectOption key={k} value={k}>{v.label}</NativeSelectOption>)}</NativeSelect>
        </Label>
        <Label className="grid content-start gap-1 text-xs leading-normal font-normal text-muted-foreground">Department
          <NativeSelect name="dept" defaultValue={f?.dept || "khadda"}>{Object.entries(DEPTS).map(([k, v]) => <NativeSelectOption key={k} value={k}>{v.label}</NativeSelectOption>)}</NativeSelect>
        </Label>
        <Label className="grid content-start gap-1 text-xs leading-normal font-normal text-muted-foreground sm:col-span-2">GL on the other side (GTech code)
          <Input name="gl_code" list="bank-gl" defaultValue={f?.gl_code || ""} placeholder="type a code or a name" autoComplete="off" />
          <datalist id="bank-gl">{(gl.data || []).map((g) => <option key={g.code} value={`${g.code} ${g.name}`} />)}</datalist>
        </Label>
        <Label className="grid content-start gap-1 text-xs leading-normal font-normal text-muted-foreground">Amount (Rs)<Input name="amount" inputMode="decimal" defaultValue={f ? String(f.amount) : ""} /></Label>
        <Label className="grid content-start gap-1 text-xs leading-normal font-normal text-muted-foreground">Reference<Input name="ref" maxLength={60} defaultValue={f?.ref || ""} placeholder="slip / cheque no" /></Label>
        <Label className="grid content-start gap-1 text-xs leading-normal font-normal text-muted-foreground sm:col-span-2">Note<Input name="note" maxLength={200} defaultValue={f?.note || ""} /></Label>
        <Label className="text-xs leading-normal font-normal text-muted-foreground"><Checkbox name="confirm_duplicate" value="yes" /> save anyway if it looks like a double entry</Label>
        <div className="flex items-center gap-3"><Button type="submit">{ed ? "Save changes" : "Save entry"}</Button>{f ? <Link className="text-sm underline" href={pageHref("/finance/bank", list, readPage(q.page))}>Cancel</Link> : null}</div>
      </form>
      {gl.error || !(gl.data || []).length ? <p className="mt-1 text-xs text-muted-foreground">The GTech chart of accounts is not available, so the GL code is not checked against it.</p> : null}

      <form method="get" action="/finance/bank" className="mt-6 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="book" />
        <NativeSelect name="month" defaultValue={month}><NativeSelectOption value="">All months</NativeSelectOption>{months.map((m) => <NativeSelectOption key={m} value={m}>{m}</NativeSelectOption>)}</NativeSelect>
        <NativeSelect name="account" defaultValue={bank}><NativeSelectOption value="">All banks</NativeSelectOption>{BANKS.map((b) => <NativeSelectOption key={b.id} value={b.id}>{b.short}</NativeSelectOption>)}</NativeSelect>
        <Button type="submit" size="sm">Filter</Button>
        <a className="px-2 py-2 text-sm underline" href={`/finance/bank/export?kind=book&month=${month}&account=${bank || "all"}`}>CSV</a>
        <span className="ml-auto text-xs text-muted-foreground">{shown.length} entries · in {rs(tin)} · out {rs(tout)}</span>
      </form>
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Bank</TableHead><TableHead className="text-right">In</TableHead><TableHead className="text-right">Out</TableHead><TableHead>Type · department</TableHead><TableHead>GL (other side)</TableHead><TableHead>Ref · note</TableHead><TableHead>Statement</TableHead><TableHead>By</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {!pg.total ? <TableRow><TableCell colSpan={10} className="text-muted-foreground">No entries.</TableCell></TableRow> : pg.rows.map((e) => <BookRow key={e.id} e={e} stmt={stmtOf.get(e.id)} hasStatement={hasStatement.has(e.account)} reHref={href({ view: "book", re: e.id })} editHref={`${pageHref("/finance/bank", { ...list, edit: e.id }, pg.page)}#entry`} />)}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pager {...pg} href={(n) => pageHref("/finance/bank", { view: "book", month, account: bank }, n)} />
    </>
  );
}

function BookRow({ e, stmt, hasStatement, reHref, editHref }: { e: BookEntry; stmt?: StatementLine; hasStatement: boolean; reHref: string; editHref: string }) {
  const strike = e.void ? "opacity-60 line-through" : "";
  return (
    <TableRow>
      <TableCell className={strike}>{e.date}<div className="text-xs text-muted-foreground">{e.id}</div></TableCell>
      <TableCell className={strike}>{bankOf(e.account)?.short}</TableCell>
      <TableCell className={`text-right tabular-nums ${strike}`}>{e.mode === "in" ? rs(e.amount) : ""}</TableCell>
      <TableCell className={`text-right tabular-nums ${strike}`}>{e.mode === "out" ? rs(e.amount) : ""}</TableCell>
      <TableCell className={`text-xs ${strike}`}>{TYPES[e.type]?.label || e.type}<div className="text-muted-foreground">{DEPTS[e.dept]?.label || e.dept}</div></TableCell>
      <TableCell className={`text-xs ${strike}`}>{e.gl_code}<div className="text-muted-foreground">{e.gl_name}</div></TableCell>
      <TableCell className="text-xs">{e.ref}{e.note ? <div className="text-muted-foreground">{e.note}</div> : null}{e.replaces ? <div className="text-muted-foreground">replaces {e.replaces}</div> : null}</TableCell>
      <TableCell className="text-xs">
        {e.void ? <span className="text-muted-foreground">void · {e.void_reason}{e.replaced_by ? ` · re-entered as ${e.replaced_by}` : ""}</span>
          : stmt ? <Pill tone="bg-emerald-100 text-emerald-800">{stmt.date} {stmt.description.slice(0, 30)}</Pill>
          : hasStatement ? <Pill tone="bg-red-100 text-red-800">not on statement</Pill> : <span className="text-muted-foreground">statement not pasted</span>}
      </TableCell>
      <TableCell className="text-xs text-muted-foreground">{e.by_name || e.by}<div>{String(e.at || "").slice(0, 16).replace("T", " ")}</div>
        {(e.edits || []).map((x) => <div key={x.at} className="mt-1 max-w-56 whitespace-normal text-amber-700">Edited by {x.by_name || x.by}, {x.at.slice(0, 16).replace("T", " ")}: {x.changes.map(bookChangeText).join("; ")}</div>)}
      </TableCell>
      <TableCell className="text-xs">
        {e.void ? (e.replaced_by ? null : <Link className="underline" href={reHref}>re-enter</Link>) : (
          <div className="flex items-center gap-2">
          <Link className="underline" href={editHref}>Edit</Link>
          <form action={voidEntryAction} className="flex gap-1">
            <input type="hidden" name="view" value="book" />
            <input type="hidden" name="id" value={e.id} />
            <Input name="reason" placeholder="why void (8+ chars)" className="h-7 w-36 text-xs" />
            <Button type="submit" size="sm" variant="outline">Void</Button>
          </form>
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}

// ---------------------------------------------------------------- statements

async function ImportView({ href, old }: { href: (x: Record<string, string | undefined>) => string; old: boolean }) {
  const lines = await attempt(() => statementLines());
  const all = lines.data || [];
  return (
    <>
      <h2 className={H2}>Upload a statement file{" "}<Info>Download the statement from the bank&apos;s portal as Excel or CSV and choose it here. The columns are found by their names (date, narration, cheque/ref, debit, credit, balance; or one amount column with DR/CR) and can be changed before saving. Keep the balance column: it proves no line is missing. Each line is kept once, so uploading overlapping days again is safe.</Info></h2>
      <BankStatementUpload action={importStatementAction} />
      <Disclosure summary="…or paste the rows (header row first)" className="mt-3" triggerClassName="py-0 font-normal text-muted-foreground" contentClassName="px-1 pt-2 pb-1">
        <form action={importStatementAction} className="grid gap-2">
          <input type="hidden" name="view" value="import" />
          <div className="flex flex-wrap items-end gap-2">
            <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">Bank
              <NativeSelect name="bank" defaultValue="hbl">{BANKS.map((b) => <NativeSelectOption key={b.id} value={b.id}>{b.label}</NativeSelectOption>)}</NativeSelect>
            </Label>
            <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">File name (for the record)<Input name="file" placeholder="HBL Nov 2026.xlsx" /></Label>
          </div>
          <Textarea name="csv" rows={8} className="field-sizing-fixed" placeholder={"Date,Narration,Cheque No,Debit,Credit,Balance\n02/11/2026,CASH DEPOSIT 4471,,,12462,1562000\n03/11/2026,KE BILL,,4200,,1557800"} />
          <div><Button type="submit">Import</Button></div>
        </form>
      </Disclosure>

      <h2 className={H2}>From the old dashboard</h2>
      {old ? <OldDashboardPreview href={href} /> : (
        <p className="mt-1 text-sm text-muted-foreground">
          Statements, bank book entries and opening balances saved in the old dashboard (dashboard.mendeez.com) can be brought here.{" "}
          <Link className="underline" href={href({ view: "import", old: "1" })}>Check what the old dashboard holds</Link> (nothing is saved until you confirm).
        </p>
      )}

      {lines.error ? <Card className="mt-4"><CardContent>Statement lines could not be read: {lines.error}</CardContent></Card> : null}
      <h2 className={H2}>What is kept</h2>
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
        <Table>
          <TableHeader><TableRow><TableHead>Bank</TableHead><TableHead className="text-right">Lines</TableHead><TableHead>From</TableHead><TableHead>To</TableHead><TableHead className="text-right">In</TableHead><TableHead className="text-right">Out</TableHead><TableHead className="text-right">Last balance</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {BANKS.map((b) => {
              const mine = all.filter((l) => l.account === b.id);
              const last = mine[mine.length - 1];
              return (
                <TableRow key={b.id}>
                  <TableCell>{b.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{mine.length}</TableCell>
                  <TableCell>{mine[0]?.date || ""}</TableCell>
                  <TableCell>{last?.date || ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{mine.length ? rs(mine.reduce((s, l) => s + l.credit, 0)) : ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{mine.length ? rs(mine.reduce((s, l) => s + l.debit, 0)) : ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{last?.balance != null ? rs(last.balance) : ""}{last ? null : <span className="text-xs text-muted-foreground">{NO_STATEMENT}</span>}</TableCell>
                  <TableCell>{mine.length ? <Link className="text-sm underline" href={href({ view: "recon", account: b.id, from: mine[0].date, to: last.date })}>reconcile</Link> : null}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        </CardContent>
      </Card>
    </>
  );
}

async function OldDashboardPreview({ href }: { href: (x: Record<string, string | undefined>) => string }) {
  const plan = await attempt(() => oldBankPlan());
  if (plan.error) return <Card className="mt-4"><CardContent>The old dashboard could not be read: {plan.error}</CardContent></Card>;
  const p = plan.data!;
  const lines = p.statements.reduce((s, x) => s + x.fresh, 0);
  const book = p.book;
  const openAdd = Object.keys(p.openings.add) as BankId[];
  const bookChanges = book ? book.add.length + book.update.length : 0;
  return (
    <div className="mt-2 grid gap-3">
      <Card className="py-0">
        <CardContent className="px-0">
        <Table>
          <TableHeader><TableRow><TableHead>Statement file</TableHead><TableHead>Bank</TableHead><TableHead>From</TableHead><TableHead>To</TableHead><TableHead className="text-right">Lines</TableHead><TableHead className="text-right">New here</TableHead><TableHead className="text-right">Already kept</TableHead><TableHead className="text-right">Left out</TableHead></TableRow></TableHeader>
          <TableBody>
            {!p.statements.length ? (
              <TableRow><TableCell colSpan={8} className="text-muted-foreground">The old dashboard holds no statement files (no data/app/bank/tx_*.json among {p.files.join(", ") || "its bank files"}): statements were never uploaded there, so upload the bank&apos;s files above.</TableCell></TableRow>
            ) : p.statements.map((x) => (
              <TableRow key={x.file}>
                <TableCell>{x.file}</TableCell>
                <TableCell>{x.account ? bankOf(x.account)?.short : <span className="text-red-700">not one of our banks: left out</span>}</TableCell>
                <TableCell>{x.from}</TableCell><TableCell>{x.to}</TableCell>
                <TableCell className="text-right tabular-nums">{x.rows.length}</TableCell>
                <TableCell className="text-right tabular-nums">{x.account ? x.fresh : ""}</TableCell>
                <TableCell className="text-right tabular-nums">{x.account ? x.duplicates : ""}</TableCell>
                <TableCell className="text-right tabular-nums">{x.skipped}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </CardContent>
      </Card>
      {book ? (
        <Card className="text-base">
          <CardContent>
            <p className="font-medium">Bank book (data/app/bank/book.json): {book.total} entries in the old dashboard</p>
            <p className="mt-1 text-sm">{book.add.length} not here yet{book.add.length ? ` (${book.add[0].id} to ${book.add[book.add.length - 1].id})` : ""} · {book.update.length} voided or re-entered there since · {book.same} already the same here</p>
            {book.conflicts.length ? (
              <p className="mt-1 text-sm text-amber-700">
                {book.conflicts.length} entry number{book.conflicts.length === 1 ? " holds" : "s hold"} a different transaction in each app (both apps took the number), left alone: {book.conflicts.slice(0, 8).map((c) => `${c.old.id} (old ${c.old.date} ${rs(c.old.amount)}, here ${c.here.date} ${rs(c.here.amount)})`).join("; ")}{book.conflicts.length > 8 ? " …" : ""}. Enter those by hand in the bank book if they are missing.
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : <Card className="mt-4"><CardContent>The old dashboard has no bank book file.</CardContent></Card>}
      {openAdd.length || p.openings.differ.length || p.openings.bad.length ? (
        <Card className="text-base">
          <CardContent className="grid gap-1 text-sm">
            <p className="font-medium text-base">Opening balances in the old dashboard</p>
            {openAdd.map((b) => <p key={b}>{bankOf(b)?.short}: {rs(p.openings.add[b]!.amount)} on {p.openings.add[b]!.date}, not set here yet</p>)}
            {p.openings.differ.map((d) => <p key={d.bank} className="text-amber-700">{bankOf(d.bank)?.short}: {rs(d.old.amount)} on {d.old.date} there, {rs(d.here.amount)} on {d.here.date} here. The one here is kept.</p>)}
            {p.openings.bad.map((x) => <p key={x} className="text-amber-700">Left out. {x}</p>)}
          </CardContent>
        </Card>
      ) : null}
      {lines || bookChanges || openAdd.length ? (
        <form action={importOldBankAction} className="flex flex-wrap items-center gap-3">
          {lines ? <Label className="leading-normal font-normal"><Checkbox name="statements" value="yes" defaultChecked /> {lines} statement lines</Label> : null}
          {bookChanges ? <Label className="leading-normal font-normal"><Checkbox name="book" value="yes" defaultChecked /> {book!.add.length} bank book entries{book!.update.length ? ` and ${book!.update.length} voids` : ""}</Label> : null}
          {openAdd.length ? <Label className="leading-normal font-normal"><Checkbox name="opening" value="yes" defaultChecked /> opening balance of {openAdd.map((b) => bankOf(b)?.short).join(" and ")}</Label> : null}
          <Button type="submit">Bring these across</Button>
          <Link className="text-sm underline" href={href({ view: "import", old: undefined })}>cancel</Link>
        </form>
      ) : <p className="text-sm text-muted-foreground">Nothing new to bring across: everything the old dashboard holds is already here.</p>}
    </div>
  );
}
