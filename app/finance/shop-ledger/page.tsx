import { CARD, H2, LEDGER_ACCOUNTS, MAX_DAYS, NOTE_CARD, SHOP_LEDGER_STATUS, SHOP_STATUS, TOLERANCE } from "@/lib/constants";
import type { LedgerShopDay, ShopLedger, ShopLedgerQ, Side } from "@/lib/types";
import { requireModule } from "@/lib/access";
import Link from "next/link";
import { Suspense } from "react";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { addDays, isDay, pktToday } from "@/lib/services/dates";
import { daysBetween, shopProblem, summariseShops } from "@/lib/finance/shop-ledger";
import { getShopLedger } from "@/lib/live/shop-ledger";
import { FinanceNav } from "../_nav";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const rs = (v: number) => (v < 0 ? "-Rs " : "Rs ") + pkr.format(Math.abs(Math.round(v)));

const dayLabel = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export default async function ShopLedgerPage({ searchParams }: { searchParams: Promise<ShopLedgerQ> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const today = pktToday();
  const yesterday = addDays(today, -1);
  let to = isDay(q.to) && q.to! <= today ? q.to! : yesterday;
  let from = isDay(q.from) && q.from! <= to ? q.from! : addDays(to, -6);
  if (daysBetween(from, to).length > MAX_DAYS) from = addDays(to, -(MAX_DAYS - 1));
  if (from > to) [from, to] = [to, from];
  const shop = LEDGER_ACCOUNTS.some((a) => a.location === q.shop) ? q.shop! : "";

  return (
    <Shell title="Finance: shop ledger" email={email}>
      <FinanceNav active="shop-ledger" />
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={3}
        text={`Each shop, each day, three checks. Sales in the sales module (SalesBI, incl. GST) against the posted finance invoice (voucher type Invoice, document INVI). Sales returns in the sales module against the posted finance sales return (voucher type SRB, document SRBI). Net: A = sales less returns in the sales module, against B = Invoice less SRB in finance. Difference is the sales module minus finance (A − B). A missing document on either side is a mismatch for the full amount. Within Rs ${TOLERANCE} counts as matched. The check also runs on the hourly schedule for the last 7 days. The e-commerce customers (PostEx, Dex, Advance Customer, Staff Sale) are still checked together against the MENDEEZ ECOMM ledger, because that ledger is not split into Invoice and SRB. Up to ${MAX_DAYS} days at a time.`}
      />
      <form key={`${from}:${to}:${shop}`} method="get" action="/finance/shop-ledger" className="mt-4 flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs text-muted-foreground">From<Input type="date" name="from" defaultValue={from} max={today} /></label>
        <label className="grid gap-1 text-xs text-muted-foreground">To<Input type="date" name="to" defaultValue={to} max={today} /></label>
        <label className="grid gap-1 text-xs text-muted-foreground">Shop
          <NativeSelect name="shop" defaultValue={shop}>
            <NativeSelectOption value="">All shops</NativeSelectOption>
            {LEDGER_ACCOUNTS.filter((a) => a.kind === "shop").map((a) => <NativeSelectOption key={a.gtech} value={a.location!}>{a.name} ({a.gtech})</NativeSelectOption>)}
          </NativeSelect>
        </label>
        <Button type="submit" size="sm">Show</Button>
      </form>
      <Suspense key={`${from}:${to}:${shop}`} fallback={<p className={NOTE_CARD}>Reading sales and finance documents for {daysBetween(from, to).length} days…</p>}>
        <Body from={from} to={to} shop={shop} />
      </Suspense>
    </Shell>
  );
}

async function Body({ from, to, shop }: { from: string; to: string; shop: string }) {
  let data: ShopLedger;
  try {
    data = await getShopLedger(from, to);
  } catch (e) {
    return <p className={`${NOTE_CARD} text-red-700`}>The reconciliation could not be built: {e instanceof Error ? e.message : "GTech did not answer"}. Nothing is shown rather than a guess.</p>;
  }
  const rows = data.shops.filter((r) => !shop || r.key === shop);
  const sum = summariseShops(rows);
  const problems = rows.filter(shopProblem);

  return (
    <>
      {data.ecomError ? <p className={`${NOTE_CARD} text-red-700`}>{data.ecomError} The shop rows below are complete.</p> : null}
      {data.failedDays.length ? <p className={`${NOTE_CARD} text-red-700`}>The e-commerce ledger could not be read for {data.failedDays.map(dayLabel).join(", ")}. Those e-commerce days are left out. The shop rows are complete. Reload to try again.</p> : null}
      <section className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <div className={CARD}><p className="text-xs uppercase tracking-wide text-muted-foreground">Net matched</p><p className="mt-1 text-2xl font-semibold text-emerald-700">{sum.netMatched}</p><p className="text-xs text-muted-foreground">shop-days, A = B</p></div>
        <div className={CARD}><p className="text-xs uppercase tracking-wide text-muted-foreground">Net mismatch</p><p className={`mt-1 text-2xl font-semibold ${sum.netProblem ? "text-red-700" : ""}`}>{sum.netProblem}</p><p className="text-xs text-muted-foreground">{rs(sum.netDiff)} A − B</p></div>
        <div className={CARD}><p className="text-xs uppercase tracking-wide text-muted-foreground">Sales matched</p><p className="mt-1 text-2xl font-semibold text-emerald-700">{sum.saleMatched}</p><p className="text-xs text-muted-foreground">shop-days, Invoice</p></div>
        <div className={CARD}><p className="text-xs uppercase tracking-wide text-muted-foreground">Sales mismatch</p><p className={`mt-1 text-2xl font-semibold ${sum.saleProblem ? "text-red-700" : ""}`}>{sum.saleProblem}</p><p className="text-xs text-muted-foreground">{rs(sum.saleDiff)} sales module − invoice</p></div>
        <div className={CARD}><p className="text-xs uppercase tracking-wide text-muted-foreground">Returns matched</p><p className="mt-1 text-2xl font-semibold text-emerald-700">{sum.retMatched}</p><p className="text-xs text-muted-foreground">shop-days, SRB</p></div>
        <div className={CARD}><p className="text-xs uppercase tracking-wide text-muted-foreground">Returns mismatch</p><p className={`mt-1 text-2xl font-semibold ${sum.retProblem ? "text-red-700" : ""}`}>{sum.retProblem}</p><p className="text-xs text-muted-foreground">{rs(sum.retDiff)} sales module − SRB</p></div>
      </section>
      <p className="mt-2 text-xs text-muted-foreground">
        {from} to {to} · {sum.days} shop-days · {sum.clear} clear on sales, returns and net · read {data.generated} PKT.
      </p>

      <h2 className={H2}>Not matched ({problems.length})</h2>
      <Rows rows={problems} empty="Every shop-day in this range matches on sales, on returns and on the net." />

      <h2 className={H2}>Every shop-day</h2>
      <Rows rows={rows} empty="No sales and no finance documents for these dates." />

      <Ecom data={data} />

      <h2 className={H2}>Accounts checked</h2>
      <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader><TableRow><TableHead>GTech code</TableHead><TableHead>GTech name</TableHead><TableHead>Dashboard name</TableHead><TableHead>GL sector</TableHead></TableRow></TableHeader>
          <TableBody>
            {LEDGER_ACCOUNTS.map((a) => (
              <TableRow key={a.gtech}><TableCell>{a.gtech}</TableCell><TableCell>{a.gtechName}</TableCell><TableCell>{a.name}</TableCell><TableCell className="text-muted-foreground">{a.sector}</TableCell></TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

function SideCells({ side }: { side: Side }) {
  if (side.status === "none") {
    return (
      <>
        <TableCell className="text-right tabular-nums text-muted-foreground">0</TableCell>
        <TableCell className="text-right tabular-nums text-muted-foreground">0</TableCell>
        <TableCell className="text-right tabular-nums text-muted-foreground">0</TableCell>
        <TableCell className="text-muted-foreground">—</TableCell>
      </>
    );
  }
  const st = SHOP_STATUS[side.status];
  const off = side.status !== "matched";
  return (
    <>
      <TableCell className="text-right tabular-nums">{rs(side.module)}</TableCell>
      <TableCell className="text-right tabular-nums">{rs(side.finance)}</TableCell>
      <TableCell className={`text-right tabular-nums ${off ? "font-medium" : "text-muted-foreground"}`}>{side.difference ? rs(side.difference) : "0"}</TableCell>
      <TableCell className={`whitespace-nowrap ${st.cls}`}>{st.text}</TableCell>
    </>
  );
}

function Rows({ rows, empty }: { rows: (LedgerShopDay & { name: string; gtech: string })[]; empty: string }) {
  if (!rows.length) return <p className="mt-2 text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead colSpan={2} />
            <TableHead colSpan={4} className="border-l text-center">Sales: sales module vs Invoice</TableHead>
            <TableHead colSpan={4} className="border-l text-center">Returns: sales module vs SRB</TableHead>
            <TableHead colSpan={4} className="border-l text-center">Net: A (sales − returns) vs B (Invoice − SRB)</TableHead>
          </TableRow>
          <TableRow>
            <TableHead>Date</TableHead>
            <TableHead>Shop</TableHead>
            <TableHead className="text-right">Sales module</TableHead>
            <TableHead className="text-right">Finance invoice</TableHead>
            <TableHead className="text-right">Difference</TableHead>
            <TableHead>Sale</TableHead>
            <TableHead className="text-right">Sales module</TableHead>
            <TableHead className="text-right">Finance SRB</TableHead>
            <TableHead className="text-right">Difference</TableHead>
            <TableHead>Return</TableHead>
            <TableHead className="text-right">A: sales module</TableHead>
            <TableHead className="text-right">B: finance</TableHead>
            <TableHead className="text-right">A − B</TableHead>
            <TableHead>Net</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={`${r.day}:${r.key}`}>
              <TableCell className="whitespace-nowrap">{dayLabel(r.day)}</TableCell>
              <TableCell className="whitespace-nowrap">{r.name} <span className="text-xs text-muted-foreground">{r.gtech}</span></TableCell>
              <SideCells side={r.sale} />
              <SideCells side={r.ret} />
              <SideCells side={r.net} />
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Ecom({ data }: { data: ShopLedger }) {
  const party = new Map(LEDGER_ACCOUNTS.filter((a) => a.kind === "ecom").map((a) => [a.client, `${a.gtechName} (${a.gtech})`]));
  const totals = new Map<string, { sales: number; returns: number; docs: number }>();
  for (const p of data.ecomParties) {
    const x = totals.get(p.client) || { sales: 0, returns: 0, docs: 0 };
    x.sales += p.sales;
    x.returns += p.returns;
    x.docs += p.docs;
    totals.set(p.client, x);
  }
  const sDebit = data.ecom.reduce((a, r) => a + r.debit, 0);
  const sSales = data.ecom.reduce((a, r) => a + r.sales, 0);
  return (
    <>
      <h2 className={H2}>E-commerce customers</h2>
      <ReadMore
        className="mt-2 text-sm text-muted-foreground"
        lines={2}
        text="PostEx, Dex courier, Advance Customer and Staff Sale all post to the ledger's MENDEEZ ECOMM sector, so the ledger is compared with their e-com invoices together, day by day: sales against the ledger debits, returns against the ledger credits. The split by customer below comes from the invoices."
      />
      {sSales > 0 && sDebit > sSales * 1.5 ? (
        <p className={`${NOTE_CARD} text-amber-800`}>
          The ledger&apos;s e-commerce debits ({rs(sDebit)}) are about {(sDebit / sSales).toFixed(1)} times the e-com invoices&apos; sales ({rs(sSales)}) over these dates, while the returns match. That looks like the sales being posted twice in GTech; finance should check the e-com sales posting.
        </p>
      ) : null}
      <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Day</TableHead>
              <TableHead className="text-right">Invoices: sales</TableHead>
              <TableHead className="text-right">Ledger debit</TableHead>
              <TableHead className="text-right">Difference</TableHead>
              <TableHead className="text-right">Invoices: returns</TableHead>
              <TableHead className="text-right">Ledger credit</TableHead>
              <TableHead className="text-right">Difference</TableHead>
              <TableHead>Result</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.ecom.map((r) => {
              const dS = r.debit - r.sales;
              const dR = r.credit - r.returns;
              const ok = Math.abs(dS) <= TOLERANCE && Math.abs(dR) <= TOLERANCE;
              const st = r.status === "missing" || r.status === "additional" ? SHOP_LEDGER_STATUS[r.status] : ok ? SHOP_LEDGER_STATUS.matched : SHOP_LEDGER_STATUS.mismatch;
              return (
                <TableRow key={r.day}>
                  <TableCell className="whitespace-nowrap">{dayLabel(r.day)}</TableCell>
                  <TableCell className="text-right tabular-nums">{rs(r.sales)}</TableCell>
                  <TableCell className="text-right tabular-nums">{rs(r.debit)}</TableCell>
                  <TableCell className="text-right tabular-nums">{dS ? rs(dS) : "0"}</TableCell>
                  <TableCell className="text-right tabular-nums">{rs(r.returns)}</TableCell>
                  <TableCell className="text-right tabular-nums">{rs(r.credit)}</TableCell>
                  <TableCell className="text-right tabular-nums">{dR ? rs(dR) : "0"}</TableCell>
                  <TableCell className={`whitespace-nowrap ${st.cls}`}>{st.text}</TableCell>
                </TableRow>
              );
            })}
            {!data.ecom.length ? <TableRow><TableCell colSpan={8} className="text-muted-foreground">No e-com invoices and no ledger entries for these dates.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader><TableRow><TableHead>Customer (from the invoices)</TableHead><TableHead className="text-right">Invoices</TableHead><TableHead className="text-right">Sales</TableHead><TableHead className="text-right">Returns</TableHead></TableRow></TableHeader>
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
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        <Link href="/finance/bank" className="underline">Bank reconciliation</Link> checks the money these customers pay in.
      </p>
    </>
  );
}
