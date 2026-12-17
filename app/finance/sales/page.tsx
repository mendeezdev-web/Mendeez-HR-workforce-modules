import { Info } from "@/components/info";
import { PERIOD_KEYS, PERIOD_LABELS } from "@/lib/constants";
import type { FinanceSales, PeriodKey } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule } from "@/lib/access";
import { isPeriodKey } from "@/lib/finance/periods";
import { getFinanceSales } from "@/lib/live/finance-sales";
import { FinanceNav } from "../_nav";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const money = (n: number) => "Rs " + pkr.format(Math.round(n));
const pc = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);

function href(view: string, period: PeriodKey) {
  return `/finance/sales?view=${view}&period=${period}`;
}

// Sales by store and by category with cost and ex-GST margin. Finance module only (the layout checks it too).
export default async function FinanceSalesPage({ searchParams }: { searchParams: Promise<{ view?: string; period?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const view = q.view === "categories" ? "categories" : "stores";
  const period: PeriodKey = isPeriodKey(q.period) ? q.period : "last30";

  let data: FinanceSales | null = null;
  let error = "";
  try {
    data = await getFinanceSales(period);
  } catch {
    error = "GTech did not answer, so no figures are shown. Try again in a minute.";
  }

  return (
    <Shell title="Finance: sales and margin" email={email}>
      <FinanceNav active="sales" />
      <div className="mt-4 flex flex-wrap gap-2 text-sm">
        {(["stores", "categories"] as const).map((v) => (
          <Link key={v} href={href(v, period)} className={`rounded-md px-3 py-1 ring-1 ring-foreground/10 ${v === view ? "bg-foreground text-background" : ""}`}>
            {v === "stores" ? "Stores" : "Categories"}
          </Link>
        ))}
        <span className="mx-2 text-muted-foreground">·</span>
        {PERIOD_KEYS.map((k) => (
          <Link key={k} href={href(view, k)} className={`rounded-md px-3 py-1 ring-1 ring-foreground/10 ${k === period ? "bg-foreground text-background" : ""}`}>
            {PERIOD_LABELS[k]}
          </Link>
        ))}
      </div>

      {error ? <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}

      {data ? (
        <>
          <p className="mt-4 text-sm text-muted-foreground">{data.period.label}, {data.period.start} to {data.period.end}. Read from GTech at {data.generated} PKT. Cost found for {data.totals.match_pct.toFixed(1)}% of units. <Info>Sales include GST, net of returns and discounts, and include GiftKarte bills. Margin is shop sales without GST, less cost at MasterData prime cost. E-commerce orders carry no GST split, so their margin is blank.</Info></p>
          {data.totals.ex_note ? <p className="mt-4 rounded-xl bg-card p-4 text-sm text-red-700 ring-1 ring-foreground/10">{data.totals.ex_note}</p> : null}
          <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label="Sales (with GST)" value={money(data.totals.sales)} />
            <Stat label="Shop sales without GST" value={money(data.totals.retail_ex_gst)} />
            <Stat label="Shop gross profit" value={money(data.totals.retail_gp)} />
            <Stat label="Shop margin" value={pc(data.totals.retail_gm_pct)} />
            <Stat label="E-commerce sales" value={money(data.totals.ecom_sales)} />
          </section>

          {view === "stores" ? (
            <div className="mt-4 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Store</TableHead>
                    <TableHead className="text-right">Bills</TableHead>
                    <TableHead className="text-right">Units</TableHead>
                    <TableHead className="text-right">Sales</TableHead>
                    <TableHead className="text-right">Share</TableHead>
                    <TableHead className="text-right">Avg price</TableHead>
                    <TableHead className="text-right">Avg bill</TableHead>
                    <TableHead className="text-right">Units per bill</TableHead>
                    <TableHead className="text-right">Without GST</TableHead>
                    <TableHead className="text-right">Cost</TableHead>
                    <TableHead className="text-right">Gross profit</TableHead>
                    <TableHead className="text-right">Margin</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.stores.map((s, i) => (
                    <TableRow key={s.location}>
                      <TableCell>{i + 1}</TableCell>
                      <TableCell>
                        <span className="font-medium">{s.name}</span>
                        <span className="block text-xs text-muted-foreground">{s.location}</span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{pkr.format(s.bills)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pkr.format(s.units)}</TableCell>
                      <TableCell className="text-right tabular-nums font-medium">{money(s.sales)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pc(s.share_pct)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(s.asp)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(s.atv)}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.upt.toFixed(2)}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.ex_gst == null ? "—" : money(s.ex_gst)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(s.cogs)}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.gp == null ? "—" : money(s.gp)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {s.gm_pct == null ? <span title="E-commerce orders have no GST split in GTech">no GST split</span> : pc(s.gm_pct)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {data.stores.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No sales in this period.</p> : null}
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Category</TableHead>
                    <TableHead className="text-right">Bills</TableHead>
                    <TableHead className="text-right">Units</TableHead>
                    <TableHead className="text-right">Avg price</TableHead>
                    <TableHead className="text-right">Sales</TableHead>
                    <TableHead className="text-right">Share</TableHead>
                    <TableHead className="text-right">Running share</TableHead>
                    <TableHead className="text-right">Shop gross profit</TableHead>
                    <TableHead className="text-right">Shop margin</TableHead>
                    <TableHead>Tier</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.categories.map((c) => (
                    <TableRow key={c.category}>
                      <TableCell className="font-medium">{c.category}</TableCell>
                      <TableCell className="text-right tabular-nums">{pkr.format(c.bills)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pkr.format(c.units)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(c.asp)}</TableCell>
                      <TableCell className="text-right tabular-nums font-medium">{money(c.sales)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pc(c.share_pct)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{pc(c.cumulative_share_pct)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(c.retail_gp)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pc(c.retail_gm_pct)}</TableCell>
                      <TableCell>{c.tier}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="p-4 text-xs text-muted-foreground">
                Sales and share include e-commerce. Gross profit and margin are the shop part only, without GST. Tier: Core is the categories
                making the first 60% of sales, Supporting up to 90%, then Long tail.
              </p>
            </div>
          )}
        </>
      ) : null}
    </Shell>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}
