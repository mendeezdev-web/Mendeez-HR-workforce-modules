import Link from "next/link";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule } from "@/lib/access";
import { saveGiftkarte } from "@/lib/actions/finance-giftkarte";
import { getGlGroups, glConfigured, type GlGroup } from "@/lib/api/gl";
import type { AuditedBalanceSheet } from "@/lib/finance/balance-sheet";
import { GIFTKARTE_ERRORS, giftkarteRows, type GiftkarteErrorCode } from "@/lib/finance/giftkarte";
import { pktToday } from "@/lib/finance/periods";
import { readAuditedBalanceSheet } from "@/lib/live/finance-audited";
import { readFinanceControls } from "@/lib/live/finance-controls-config";
import { getGiftkarte, type GiftkarteFeed } from "@/lib/live/finance-giftkarte";
import { listGiftkarteSettlements, type GiftkarteRecord } from "@/lib/records/giftkarte";
import { readTreasury } from "@/lib/records/treasury";
import type { TreasuryItem } from "@/lib/treasury-form";
import { FinanceNav } from "../_nav";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const money = (n: number | null) => (n == null ? "—" : (n < 0 ? "-Rs " : "Rs ") + pkr.format(Math.abs(Math.round(n))));

const GL_GROUPS = [
  "Trade Debtors",
  "Receivable Others",
  "Advance to Supplier/Contractors",
  "Stock in Trade",
  "Cash & Bank",
  "Trade Creditors & Other Liabilities",
  "Accrued liabilities",
  "Sponsor Loan",
];

const LEVEL_CLASS: Record<string, string> = {
  paid: "text-emerald-700",
  red: "text-red-700 font-medium",
  amber: "text-amber-700 font-medium",
  open: "",
  running: "text-muted-foreground",
};

function openTotal(items: unknown, status: string) {
  const list = Array.isArray(items) ? (items as TreasuryItem[]) : [];
  const open = list.filter((i) => String(i.status ?? "") === status);
  return { count: open.length, amount: open.reduce((t, i) => t + (Number(i.amount_pkr) || 0), 0) };
}

// Working capital: what is owed to us, what we owe, stock, loans and cash, from three sources side by side (the audited
// balance sheet, the live ledger, the registers finance keeps), plus the GiftKarte receivable and its settlement form.
export default async function WorkingCapitalPage({ searchParams }: { searchParams: Promise<{ gk?: string; m?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;

  const [bsR, glR, trR, gkR, stR, ctl] = await Promise.all([
    readAuditedBalanceSheet().then((v) => ({ v }), () => ({ v: undefined })),
    glConfigured() ? getGlGroups(GL_GROUPS).then((v) => ({ v }), () => ({ v: undefined })) : Promise.resolve({ v: undefined }),
    readTreasury().then((v) => ({ v }), () => ({ v: undefined })),
    getGiftkarte().then((v) => ({ v }), () => ({ v: undefined })),
    listGiftkarteSettlements().then((v) => ({ v }), () => ({ v: undefined })),
    readFinanceControls(),
  ]);
  const bs: AuditedBalanceSheet | null | undefined = bsR.v;
  const gl: { to: string; generated: string; groups: GlGroup[] } | undefined = glR.v;
  const gk: GiftkarteFeed | undefined = gkR.v;
  const settlements: GiftkarteRecord[] | undefined = stR.v;
  const treasury = trR.v;

  const gift = gk && settlements ? giftkarteRows(gk.months, settlements.map((s) => s.doc), pktToday(), ctl.controls.giftkarte) : null;
  const versions = new Map((settlements ?? []).map((s) => [s.id, s.version]));
  const gkError = q.gk && q.gk !== "ok" && q.gk in GIFTKARTE_ERRORS ? GIFTKARTE_ERRORS[q.gk as GiftkarteErrorCode] : "";
  const recv = openTotal(treasury?.doc.receivables, "open");
  const pay = openTotal(treasury?.doc.payables, "open");
  const cheques = openTotal(treasury?.doc.cheques, "issued");

  return (
    <Shell title="Finance: working capital" email={email}>
      <FinanceNav active="wc" />
      <p className="mt-3 text-sm text-muted-foreground">
        Receivables, payables, stock, loans and cash from three sources side by side: the audited balance sheet (Shoaib), the live ledger
        (GTech, before month close) and the registers finance keeps here. Where the ledger and the audited sheet disagree widely, the ledger is
        unreconciled, and that is itself a finding.
      </p>

      <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Audited balance sheet</h2>
      {bs === undefined ? (
        <p className="mt-2 text-sm text-red-700">The audited document could not be read from the database.</p>
      ) : bs === null ? (
        <p className="mt-2 text-sm text-muted-foreground">
          No audited balance sheet is stored yet. Upload Shoaib&apos;s file on <Link href="/finance/pl/import" className="underline">the P&amp;L import page</Link>.
        </p>
      ) : (
        <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Line</TableHead>
                {bs.dates.map((d) => (
                  <TableHead key={d} className="text-right">{d}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {bs.lines.map((l) => (
                <TableRow key={l.key}>
                  <TableCell>{l.label}</TableCell>
                  {l.values.map((v, i) => (
                    <TableCell key={i} className="text-right tabular-nums">{money(v)}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Ledger control totals</h2>
      {!gl ? (
        <p className="mt-2 text-sm text-red-700">{glConfigured() ? "The ledger did not answer." : "The ledger key is not set."}</p>
      ) : (
        <>
          <p className="mt-1 text-xs text-muted-foreground">
            Closing balances to {gl.to}, read {gl.generated} PKT. Sign as the ledger carries it: assets positive, liabilities negative. Before
            month close and not reconciled.
          </p>
          <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Group</TableHead>
                  <TableHead className="text-right">Closing</TableHead>
                  <TableHead>Largest accounts</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {gl.groups.map((g) => (
                  <TableRow key={g.group}>
                    <TableCell>{g.group}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(g.close)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{g.top.map((t) => `${t.name} ${money(t.close)}`).join(" · ") || "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Treasury register</h2>
      {treasury === undefined ? (
        <p className="mt-2 text-sm text-red-700">The treasury register could not be read.</p>
      ) : (
        <section className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-3">
          <Stat label="Open receivables" value={money(recv.amount)} sub={`${recv.count} entries`} />
          <Stat label="Open payables" value={money(pay.amount)} sub={`${pay.count} entries`} />
          <Stat label="Cheques issued, not cleared" value={money(cheques.amount)} sub={`${cheques.count} cheques`} />
          <p className="text-xs text-muted-foreground md:col-span-3">
            From the entries typed on <Link href="/finance/treasury" className="underline">the Treasury register</Link>. Per-customer and per-vendor
            ageing is not in the ledger feed.
          </p>
        </section>
      )}

      <h2 id="giftkarte" className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">GiftKarte receivable</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        The part of GiftKarte redemption bills paid by the card, owed to us by GiftKarte, who pay monthly against a statement. Redemptions come
        from the till; the statement and the payment are what finance records below. Open months turn amber{" "}
        {ctl.controls.giftkarte.amber_days_after_month} days after the month ends and red after {ctl.controls.giftkarte.red_days_after_month}.
      </p>
      {q.gk === "ok" ? <p className="mt-2 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Saved {q.m}.</p> : null}
      {gkError ? <p className="mt-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{gkError}</p> : null}
      {!gk ? <p className="mt-2 text-sm text-red-700">GTech did not answer, so the redemptions are not shown.</p> : null}
      {!settlements ? <p className="mt-2 text-sm text-red-700">The settlements could not be read, so the form is not shown.</p> : null}
      {gift && gk ? (
        <>
          <section className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-3">
            <Stat label="Redeemed, not matched to a payment" value={money(gift.outstanding)} sub={`${gift.rows.filter((r) => r.open > 0 && r.age >= 0).length} closed months open`} />
            <Stat label="Redemption bills" value={pkr.format(gk.bills)} sub={`since ${gk.since}`} />
            <Stat label="Months with an entry" value={String(gift.recorded)} sub={gift.recorded ? "statement or payment recorded" : "nothing recorded yet"} />
          </section>
          <div className="mt-3 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Month</TableHead>
                  <TableHead className="text-right">Bills</TableHead>
                  <TableHead className="text-right">Paid by card (owed)</TableHead>
                  <TableHead className="text-right">Statement</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead>Paid on</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {gift.rows.map((r) => (
                  <TableRow key={r.month}>
                    <TableCell>{r.month}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.bills}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.gift_pkr)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.settlement?.statement_pkr ?? null)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.settlement?.paid_pkr ?? null)}</TableCell>
                    <TableCell>{r.settlement?.paid_date || "—"}</TableCell>
                    <TableCell>{r.settlement?.reference || "—"}</TableCell>
                    <TableCell className={LEVEL_CLASS[r.level]}>{r.status}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {settlements ? (
            <form action={saveGiftkarte} className="mt-3 grid gap-3 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10 sm:grid-cols-3">
              <p className="text-sm font-medium sm:col-span-3">Record a statement or a payment</p>
              {gift.rows.map((r) => (
                <input key={r.month} type="hidden" name={`seen_${r.month}`} value={String(versions.get(r.month) ?? 0)} />
              ))}
              <div className="grid gap-1">
                <Label htmlFor="gk-month">Month of redemptions</Label>
                <NativeSelect id="gk-month" name="month" defaultValue={q.m ?? gift.rows.find((r) => r.age >= 0)?.month ?? ""} required>
                  {gift.rows.map((r) => (
                    <NativeSelectOption key={r.month} value={r.month}>
                      {r.month} · {money(r.gift_pkr)}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid gap-1">
                <Label htmlFor="gk-statement">Statement amount (Rs)</Label>
                <Input id="gk-statement" name="statement_pkr" inputMode="numeric" />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="gk-paid">Amount paid (Rs)</Label>
                <Input id="gk-paid" name="paid_pkr" inputMode="numeric" />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="gk-date">Paid on</Label>
                <Input id="gk-date" name="paid_date" type="date" />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="gk-ref">Reference</Label>
                <Input id="gk-ref" name="reference" maxLength={120} />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="gk-note">Note</Label>
                <Input id="gk-note" name="note" maxLength={500} />
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-3">
                A blank box keeps what is already saved for that month. Whole rupees only. A payment needs its date.
              </p>
              <div className="sm:col-span-3">
                <Button type="submit">Save month</Button>
              </div>
            </form>
          ) : null}
        </>
      ) : null}
    </Shell>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}
