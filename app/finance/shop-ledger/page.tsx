import Link from "next/link";
import { Suspense } from "react";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireUser } from "@/lib/session";
import { addDays, isDay, pktToday } from "@/lib/services/dates";
import { LEDGER_ACCOUNTS, TOLERANCE, daysBetween, summarise, type ReconRow, type Status } from "@/lib/finance/shop-ledger";
import { getShopLedger, type ShopLedger } from "@/lib/live/shop-ledger";
import { FinanceNav } from "../_nav";

export const dynamic = "force-dynamic";

const MAX_DAYS = 31;
const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const rs = (v: number) => (v < 0 ? "-Rs " : "Rs ") + pkr.format(Math.abs(Math.round(v)));
const CARD = "rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4";
const NOTE = "mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm";
const H2 = "mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground";

const STATUS: Record<Exclude<Status, "none">, { text: string; cls: string }> = {
  matched: { text: "Matched", cls: "text-emerald-700" },
  mismatch: { text: "Amount differs", cls: "text-amber-700 font-medium" },
  missing: { text: "Missing in GTech", cls: "text-red-700 font-medium" },
  additional: { text: "Additional in GTech", cls: "text-red-700 font-medium" },
};

const dayLabel = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

type Q = { from?: string; to?: string; shop?: string };

export default async function ShopLedgerPage({ searchParams }: { searchParams: Promise<Q> }) {
  const email = await requireUser();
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
        text={`Each shop's daily sales and returns in its GTech customer ledger, checked against the sales data. GTech posts a shop's day as one entry on its customer (under Trade Debtors - Local Customers, by the shop's sector): the day's sales net of returns, incl. GST. The ledger is read from GTech's trial balance for each single day (GL API); the sales from SalesBI, the cash and card split from the POS bills. Missing in GTech: a day with sales and no ledger entry. Additional in GTech: a ledger entry on a day with no sales. Within Rs ${TOLERANCE} counts as matched. The e-commerce customers (PostEx, Dex, Advance Customer, Staff Sale) are checked together against GTech's e-com invoices, because the ledger holds them in one sector. Up to ${MAX_DAYS} days at a time; each day's ledger takes a few seconds to read the first time.`}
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
      <Suspense key={`${from}:${to}:${shop}`} fallback={<p className={NOTE}>Reading GTech&apos;s ledger for {daysBetween(from, to).length} days…</p>}>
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
    return <p className={`${NOTE} text-red-700`}>The reconciliation could not be built: {e instanceof Error ? e.message : "GTech did not answer"}. Nothing is shown rather than a guess.</p>;
  }
  const rows = data.shops.filter((r) => !shop || r.key === shop);
  const sum = summarise(rows);
  const byStatus = (s: Status) => rows.filter((r) => r.status === s);

  return (
    <>
      {data.failedDays.length ? <p className={`${NOTE} text-red-700`}>GTech&apos;s ledger could not be read for {data.failedDays.map(dayLabel).join(", ")}. Those days are left out, not counted as missing. Reload to try again.</p> : null}
      <section className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className={CARD}><p className="text-xs uppercase tracking-wide text-muted-foreground">Matched</p><p className="mt-1 text-2xl font-semibold text-emerald-700">{sum.matched}</p><p className="text-xs text-muted-foreground">shop-days</p></div>
        <div className={CARD}><p className="text-xs uppercase tracking-wide text-muted-foreground">Missing in GTech</p><p className="mt-1 text-2xl font-semibold text-red-700">{sum.missing}</p><p className="text-xs text-muted-foreground">{rs(sum.missingAmount)} of sales not posted</p></div>
        <div className={CARD}><p className="text-xs uppercase tracking-wide text-muted-foreground">Additional in GTech</p><p className="mt-1 text-2xl font-semibold text-red-700">{sum.additional}</p><p className="text-xs text-muted-foreground">{rs(sum.additionalAmount)} posted with no sales</p></div>
        <div className={CARD}><p className="text-xs uppercase tracking-wide text-muted-foreground">Amount differs</p><p className="mt-1 text-2xl font-semibold text-amber-700">{sum.mismatch}</p><p className="text-xs text-muted-foreground">net {rs(sum.mismatchAmount)} (ledger − sales)</p></div>
      </section>
      <p className="mt-2 text-xs text-muted-foreground">
        {from} to {to} · sales net of returns {rs(sum.net)} · in the ledger {rs(sum.ledger)} · read {data.generated} PKT.
      </p>

      <h2 className={H2}>Missing in GTech ledger ({byStatus("missing").length})</h2>
      <Rows rows={byStatus("missing")} empty="No day with sales is missing from the ledger." />
      <h2 className={H2}>Additional in GTech ledger ({byStatus("additional").length})</h2>
      <Rows rows={byStatus("additional")} empty="No ledger entry on a day without sales." />
      <h2 className={H2}>Amount differs ({byStatus("mismatch").length})</h2>
      <Rows rows={byStatus("mismatch")} empty="No day where both sides have an entry but the amounts differ." />

      <h2 className={H2}>Every shop-day</h2>
      <Rows rows={rows} empty="No sales and no ledger entries for these dates." />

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

function Rows({ rows, empty }: { rows: (ReconRow & { name: string; gtech: string })[]; empty: string }) {
  if (!rows.length) return <p className="mt-2 text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Day</TableHead>
            <TableHead>Shop</TableHead>
            <TableHead className="text-right">Cash</TableHead>
            <TableHead className="text-right">Card</TableHead>
            <TableHead className="text-right">Sales</TableHead>
            <TableHead className="text-right">Returns</TableHead>
            <TableHead className="text-right">Net (sales data)</TableHead>
            <TableHead className="text-right">Ledger debit</TableHead>
            <TableHead className="text-right">Ledger credit</TableHead>
            <TableHead className="text-right">Difference</TableHead>
            <TableHead>Result</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const st = STATUS[r.status as Exclude<Status, "none">];
            return (
              <TableRow key={`${r.day}:${r.key}`}>
                <TableCell className="whitespace-nowrap">{dayLabel(r.day)}</TableCell>
                <TableCell className="whitespace-nowrap">{r.name} <span className="text-xs text-muted-foreground">{r.gtech}</span></TableCell>
                <TableCell className="text-right tabular-nums">{r.cash == null ? "" : rs(r.cash)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.card == null ? "" : rs(r.card)}</TableCell>
                <TableCell className="text-right tabular-nums">{rs(r.sales)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.returns ? rs(r.returns) : ""}</TableCell>
                <TableCell className="text-right tabular-nums font-medium">{rs(r.net)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.debit ? rs(r.debit) : ""}</TableCell>
                <TableCell className="text-right tabular-nums">{r.credit ? rs(r.credit) : ""}</TableCell>
                <TableCell className={`text-right tabular-nums ${r.status === "matched" ? "text-muted-foreground" : ""}`}>{r.difference ? rs(r.difference) : "0"}</TableCell>
                <TableCell className={`whitespace-nowrap ${st.cls}`}>{st.text}</TableCell>
              </TableRow>
            );
          })}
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
        <p className={`${NOTE} text-amber-800`}>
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
              const st = r.status === "missing" || r.status === "additional" ? STATUS[r.status] : ok ? STATUS.matched : STATUS.mismatch;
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
