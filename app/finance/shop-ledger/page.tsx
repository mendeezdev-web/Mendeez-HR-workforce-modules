import { H2, LEDGER_ACCOUNTS, MAX_DAYS, SHOP_LEDGER_STATUS, SHOP_STATUS, TOLERANCE } from "@/lib/constants";
import type { LedgerShopDay, ShopLedger, ShopLedgerQ } from "@/lib/types";
import { requireModule } from "@/lib/access";
import Link from "next/link";
import { Suspense } from "react";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { LoadingStatus } from "@/components/loading/loading-status";
import { TableSkeleton } from "@/components/loading/skeletons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { pktToday } from "@/lib/services/dates";
import { daysBetween, ledgerQuery, shopProblem, shopReason, summariseShops, takenOffTwice } from "@/lib/finance/shop-ledger";
import { getShopLedger, getShopLedgerFromDocuments } from "@/lib/live/shop-ledger";
import { FinanceNav } from "../_nav";
import { userMessage } from "@/lib/services/errors";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const rs = (v: number) => (v < 0 ? "-Rs " : "Rs ") + pkr.format(Math.abs(Math.round(v)));

const dayLabel = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export default async function ShopLedgerPage({ searchParams }: { searchParams: Promise<ShopLedgerQ> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const today = pktToday();
  const { from, to, shop } = ledgerQuery(q, today);

  return (
    <Shell title="Finance: shop ledger" email={email}>
      <FinanceNav active="shop-ledger" />
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={3}
        text={`Each shop, each day, one check on the net. A = sales less returns less loyalty points redeemed in the sales module (SalesBI, incl. GST; a return is a negative line and is subtracted). B = finance's own figures, taken as finance posted them with no calculation by the dashboard: the invoice value is the day's debit to the shop's receivable (Trade Debtors, the shop's GL sector) and the SRB is the day's credit to it, read from the GTech ledger. That is the figure on GTech's receivable statement (the invoice total less its loyalty redemption, as finance posts it). Only on a day whose ledger could not be read are the posted documents (INVI, SRBI) shown instead, marked "from documents". Matched when A = B; otherwise the difference is A − B. Sales and returns are shown as figures but are not judged on their own, because GTech raises the invoice for the day's net. Where the invoice has return lines in it, that amount is shown under the invoice; if an SRB was posted for the same returns as well, finance has taken them off twice and the row says so. A missing document on either side is a mismatch for the full amount. Within Rs ${TOLERANCE} counts as matched. The check also runs on the hourly schedule for the last 7 days. The e-commerce customers (PostEx, Dex, Advance Customer, Staff Sale) are checked together: their delivery notes against the E-Commerce location's finance invoice and sales return. Up to ${MAX_DAYS} days at a time.`}
      />
      <form key={`${from}:${to}:${shop}`} method="get" action="/finance/shop-ledger" className="mt-4 flex flex-wrap items-end gap-2">
        <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">From<Input type="date" name="from" defaultValue={from} max={today} /></Label>
        <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">To<Input type="date" name="to" defaultValue={to} max={today} /></Label>
        <Label className="grid gap-1 text-xs leading-normal font-normal text-muted-foreground">Shop
          <NativeSelect name="shop" defaultValue={shop}>
            <NativeSelectOption value="">All shops</NativeSelectOption>
            {LEDGER_ACCOUNTS.filter((a) => a.kind === "shop").map((a) => <NativeSelectOption key={a.gtech} value={a.location!}>{a.name} ({a.gtech})</NativeSelectOption>)}
          </NativeSelect>
        </Label>
        <Button type="submit" size="sm">Show</Button>
      </form>
      {/* the tables from GTech's documents show first; the ledger figures replace them when they arrive */}
      <Suspense
        key={`${from}:${to}:${shop}`}
        fallback={
          <Suspense
            fallback={
              <div className="mt-4 flex flex-col gap-3">
                <LoadingStatus text={`Reading sales and finance documents for ${daysBetween(from, to).length} days…`} />
                <TableSkeleton />
              </div>
            }
          >
            <Body from={from} to={to} shop={shop} quick />
          </Suspense>
        }
      >
        <Body from={from} to={to} shop={shop} />
      </Suspense>
    </Shell>
  );
}

async function Body({ from, to, shop, quick = false }: { from: string; to: string; shop: string; quick?: boolean }) {
  let data: ShopLedger;
  try {
    data = await (quick ? getShopLedgerFromDocuments : getShopLedger)(from, to);
  } catch (e) {
    return (
      <Alert variant="error" className="mt-4">
        <AlertDescription className="text-inherit">The reconciliation could not be built: {userMessage(e, "GTech did not answer")}. Nothing is shown rather than a guess.</AlertDescription>
      </Alert>
    );
  }
  const rows = data.shops.filter((r) => !shop || r.key === shop);
  const sum = summariseShops(rows);
  const problems = rows.filter(shopProblem);
  const totX = rows.reduce((a, r) => a + r.sale.module, 0);
  const totY = rows.reduce((a, r) => a + r.ret.module, 0);
  const totQ = rows.reduce((a, r) => a + r.sale.finance, 0);
  const totR = rows.reduce((a, r) => a + r.ret.finance, 0);
  const totL = rows.reduce((a, r) => a + (r.redeem ?? 0), 0);
  const totA = totX - totY - totL;
  const twice = problems.filter((r) => takenOffTwice(r) > 0);
  const twiceAmount = twice.reduce((a, r) => a + takenOffTwice(r), 0);
  const file = `/finance/shop-ledger/export?from=${from}&to=${to}${shop ? `&shop=${shop}` : ""}${quick ? "&source=documents" : ""}`;

  return (
    <>
      {quick ? (
        <Alert variant="warning" role="status" className="mt-4">
          <AlertDescription className="flex items-start gap-2 text-inherit">
            <span className="mt-0.5 size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
            <span>The finance ledger is still being read. The shop rows below come from the posted finance documents and switch to the ledger when it arrives; the e-commerce table is already final. A long date range can take several minutes; if this note stays, reload the page.</span>
          </AlertDescription>
        </Alert>
      ) : null}
      {data.ecomError ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">{data.ecomError} The shop rows below are complete.</AlertDescription></Alert> : null}
      {data.failedDays.length ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">The finance ledger could not be read for {data.failedDays.map(dayLabel).join(", ")}. Those shop rows show the posted finance documents instead of the ledger (marked &quot;from documents&quot;). Reload to try again.</AlertDescription></Alert> : null}
      <section className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Matched</p><p className="mt-1 text-2xl font-semibold text-emerald-700">{sum.netMatched}</p><p className="text-xs text-muted-foreground">shop-days, A = B</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Mismatch</p><p className={`mt-1 text-2xl font-semibold ${sum.netProblem ? "text-red-700" : ""}`}>{sum.netProblem}</p><p className="text-xs text-muted-foreground">{rs(sum.netDiff)} A − B</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">A: sales module, net</p><p className="mt-1 text-2xl font-semibold">{rs(totA)}</p><p className="text-xs text-muted-foreground">sales {rs(totX)} − returns {rs(totY)}{totL ? <> − loyalty {rs(totL)}</> : null}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">B: finance, net</p><p className="mt-1 text-2xl font-semibold">{rs(totQ - totR)}</p><p className="text-xs text-muted-foreground">Invoice {rs(totQ)} − SRB {rs(totR)}, {quick ? "from the posted documents" : "as posted in the ledger"}</p></CardContent></Card>
      </section>
      <p className="mt-2 text-xs text-muted-foreground">
        {from} to {to} · {sum.days} shop-days · read {data.generated} PKT.
      </p>

      {twice.length ? (
        <Alert variant="warning" className="mt-4">
          <AlertDescription className="text-inherit">
            On {twice.length} shop-day{twice.length === 1 ? "" : "s"} finance counted the same returns twice ({rs(twiceAmount)}): the GTech invoice was already raised for sales less returns (it has the return lines in it), and an SRB was then posted for those same returns. Each return happened once; it is not two returns. The sales module net (A) already has every return subtracted once and is the right figure; the finance ledger is short by that amount until the SRB or the invoice is corrected in GTech.
          </AlertDescription>
        </Alert>
      ) : null}

      <h2 className={H2}>Not matched ({problems.length})</h2>
      <Rows rows={problems} empty="Every shop-day in this range matches: A = B." />

      <h2 className={H2}>Every shop-day</h2>
      <Downloads href={file} />
      <Rows rows={rows} empty="No sales and no finance documents for these dates." />

      <Ecom data={data} file={`${file}&view=ecom`} />

      <h2 className={H2}>Accounts checked</h2>
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader><TableRow><TableHead>GTech code</TableHead><TableHead>GTech name</TableHead><TableHead>Dashboard name</TableHead><TableHead>GL sector</TableHead></TableRow></TableHeader>
            <TableBody>
              {LEDGER_ACCOUNTS.map((a) => (
                <TableRow key={a.gtech}><TableCell>{a.gtech}</TableCell><TableCell>{a.gtechName}</TableCell><TableCell>{a.name}</TableCell><TableCell className="text-muted-foreground">{a.sector}</TableCell></TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}

/** A subtracted figure (returns, SRB): shown with a minus sign, or a dash when there is none. */
const minus = (v: number) => (v ? "−Rs " + pkr.format(Math.abs(Math.round(v))) : "—");

function Rows({ rows, empty }: { rows: (LedgerShopDay & { name: string; gtech: string })[]; empty: string }) {
  if (!rows.length) return <p className="mt-2 text-sm text-muted-foreground">{empty}</p>;
  return (
    <Card className="mt-2 py-0">
      <CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead colSpan={2} />
              <TableHead colSpan={4} className="border-l text-center">Sales module</TableHead>
              <TableHead colSpan={3} className="border-l text-center">Finance ledger</TableHead>
              <TableHead colSpan={3} className="border-l text-center">Check</TableHead>
            </TableRow>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Shop</TableHead>
              <TableHead className="border-l text-right">Sales</TableHead>
              <TableHead className="text-right">− Returns</TableHead>
              <TableHead className="text-right">− Loyalty</TableHead>
              <TableHead className="text-right">A = net</TableHead>
              <TableHead className="border-l text-right">Invoice</TableHead>
              <TableHead className="text-right">− SRB</TableHead>
              <TableHead className="text-right">B = net</TableHead>
              <TableHead className="border-l text-right">A − B</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Why</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              const st = r.net.status === "none" ? null : SHOP_STATUS[r.net.status];
              const off = r.net.status !== "matched" && r.net.status !== "none";
              return (
                <TableRow key={`${r.day}:${r.key}`}>
                  <TableCell className="whitespace-nowrap">{dayLabel(r.day)}</TableCell>
                  <TableCell className="whitespace-nowrap">{r.name} <span className="text-xs text-muted-foreground">{r.gtech}</span></TableCell>
                  <TableCell className="border-l text-right tabular-nums">{rs(r.sale.module)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{minus(r.ret.module)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{minus(r.redeem ?? 0)}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{rs(r.net.module)}</TableCell>
                  <TableCell className="border-l text-right tabular-nums">{rs(r.sale.finance)}{r.invReturns ? <span className="block text-xs font-normal text-muted-foreground">incl. −{rs(r.invReturns)} returns</span> : null}{r.invRedeem ? <span className="block text-xs font-normal text-muted-foreground">incl. −{rs(r.invRedeem)} loyalty</span> : null}{r.source === "documents" ? <span className="block text-xs font-normal text-amber-700">from documents</span> : null}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{minus(r.ret.finance)}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{rs(r.net.finance)}</TableCell>
                  <TableCell className={`border-l text-right tabular-nums ${off ? "font-medium" : "text-muted-foreground"}`}>{r.net.difference ? rs(r.net.difference) : "0"}</TableCell>
                  <TableCell className={`whitespace-nowrap ${st?.cls ?? "text-muted-foreground"}`}>{st?.text ?? "—"}</TableCell>
                  <TableCell className="min-w-56 max-w-80 whitespace-normal text-xs text-muted-foreground">{shopReason(r, TOLERANCE)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

/** CSV and Excel downloads of the table below (plain links, so the browser saves the file). */
function Downloads({ href }: { href: string }) {
  return (
    <p className="mt-2 flex gap-4 text-sm">
      <a href={href} className="underline">Download CSV</a>
      <a href={`${href}&format=xlsx`} className="underline">Download Excel</a>
    </p>
  );
}

function Ecom({ data, file }: { data: ShopLedger; file: string }) {
  const party = new Map(LEDGER_ACCOUNTS.filter((a) => a.kind === "ecom").map((a) => [a.client, `${a.gtechName} (${a.gtech})`]));
  const totals = new Map<string, { sales: number; returns: number; docs: number }>();
  for (const p of data.ecomParties) {
    const x = totals.get(p.client) || { sales: 0, returns: 0, docs: 0 };
    x.sales += p.sales;
    x.returns += p.returns;
    x.docs += p.docs;
    totals.set(p.client, x);
  }
  const extra = data.ecomExtra;
  return (
    <>
      <h2 className={H2}>E-commerce customers</h2>
      <Downloads href={file} />
      <ReadMore
        className="mt-2 text-sm text-muted-foreground"
        lines={2}
        text="PostEx, Dex courier, Advance Customer and Staff Sale are checked together, day by day: their delivery notes against the finance invoice (INVI) and sales return (SRBI) posted for the E-Commerce location. Those are the figures on GTech's receivable statement. Delivery notes are totalled from their item lines, which is what finance invoices. Where orders carry extra charges or discounts of their own, the order total is shown in small text. The split by customer below comes from the delivery notes."
      />
      {extra && (Math.abs(extra.debit) > TOLERANCE || Math.abs(extra.credit) > TOLERANCE) ? (
        <Alert variant="warning" className="mt-4">
          <AlertDescription className="text-inherit">
            GTech&apos;s trial balance holds {rs(extra.debit)} of e-commerce debits and {rs(extra.credit)} of credits on top of the finance invoices and returns below. The delivery notes are posted to the same ledger as the invoice, so the books count these twice. The figures below leave that out; finance should correct the posting in GTech.
          </AlertDescription>
        </Alert>
      ) : null}
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Day</TableHead>
                <TableHead className="text-right">Delivery notes: sales</TableHead>
                <TableHead className="text-right">Finance invoice</TableHead>
                <TableHead className="text-right">Difference</TableHead>
                <TableHead className="text-right">Delivery notes: returns</TableHead>
                <TableHead className="text-right">Finance return</TableHead>
                <TableHead className="text-right">Difference</TableHead>
                <TableHead>Result</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.ecom.map((r) => {
                const notes = data.ecomParties.filter((p) => p.day === r.day);
                const charged = notes.reduce((a, p) => a + p.charged, 0);
                const chargedReturns = notes.reduce((a, p) => a + p.chargedReturns, 0);
                const orderTotal = (total: number, items: number) =>
                  Math.abs(total - items) > TOLERANCE ? <span className="block text-xs text-muted-foreground">order total {rs(total)}</span> : null;
                const dS = r.debit - r.sales;
                const dR = r.credit - r.returns;
                const ok = Math.abs(dS) <= TOLERANCE && Math.abs(dR) <= TOLERANCE;
                const st = r.status === "missing" || r.status === "additional" ? SHOP_LEDGER_STATUS[r.status] : ok ? SHOP_LEDGER_STATUS.matched : SHOP_LEDGER_STATUS.mismatch;
                return (
                  <TableRow key={r.day}>
                    <TableCell className="whitespace-nowrap">{dayLabel(r.day)}</TableCell>
                    <TableCell className="text-right tabular-nums">{rs(r.sales)}{orderTotal(charged, r.sales)}</TableCell>
                    <TableCell className="text-right tabular-nums">{rs(r.debit)}</TableCell>
                    <TableCell className="text-right tabular-nums">{dS ? rs(dS) : "0"}</TableCell>
                    <TableCell className="text-right tabular-nums">{rs(r.returns)}{orderTotal(chargedReturns, r.returns)}</TableCell>
                    <TableCell className="text-right tabular-nums">{rs(r.credit)}</TableCell>
                    <TableCell className="text-right tabular-nums">{dR ? rs(dR) : "0"}</TableCell>
                    <TableCell className={`whitespace-nowrap ${st.cls}`}>{st.text}</TableCell>
                  </TableRow>
                );
              })}
              {!data.ecom.length ? <TableRow><TableCell colSpan={8} className="text-muted-foreground">No delivery notes and no finance invoices for these dates.</TableCell></TableRow> : null}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Card className="mt-3 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader><TableRow><TableHead>Customer (from the delivery notes)</TableHead><TableHead className="text-right">Notes</TableHead><TableHead className="text-right">Sales</TableHead><TableHead className="text-right">Returns</TableHead></TableRow></TableHeader>
            <TableBody>
              {[...party.entries()].map(([client, label]) => {
                const t = totals.get(client);
                return (
                  <TableRow key={client}>
                    <TableCell>{label}</TableCell>
                    <TableCell className="text-right tabular-nums">{t ? pkr.format(t.docs) : "0"}</TableCell>
                    <TableCell className="text-right tabular-nums">{t ? rs(t.sales) : ""}</TableCell>
                    <TableCell className="text-right tabular-nums">{t?.returns ? rs(t.returns) : ""}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <p className="mt-2 text-xs text-muted-foreground">
        <Link href="/finance/bank" className="underline">Bank reconciliation</Link> checks the money these customers pay in.
      </p>
    </>
  );
}
