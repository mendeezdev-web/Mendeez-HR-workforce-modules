import { Info } from "@/components/info";
import { PERIOD_KEYS, PERIOD_LABELS } from "@/lib/constants";
import type { FinanceSales, PeriodKey } from "@/lib/types";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { LinkTabs } from "@/components/link-tabs";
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
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
        <LinkTabs
          label="Sales views"
          className="mt-0"
          items={(["stores", "categories"] as const).map((v) => ({ href: href(v, period), label: v === "stores" ? "Stores" : "Categories", current: v === view }))}
        />
        <span className="mx-2 text-muted-foreground">·</span>
        {/* six periods wrap on a narrow screen, so the tab strip must grow with them */}
        <LinkTabs
          label="Period"
          className="mt-0 min-w-0"
          items={PERIOD_KEYS.map((k) => ({ href: href(view, k), label: PERIOD_LABELS[k], current: k === period }))}
        />
      </div>

      {error ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">{error}</AlertDescription></Alert> : null}

      {data ? (
        <>
          <p className="mt-4 text-sm text-muted-foreground">{data.period.label}, {data.period.start} to {data.period.end}. Read from GTech at {data.generated} PKT. Cost found for {data.totals.match_pct.toFixed(1)}% of units. <Info>Sales include GST, net of returns and discounts, and include GiftKarte bills. Margin is shop sales without GST, less cost at MasterData prime cost. A unit with no cost in GTech counts as costing nothing, so the more of them, the more the margin is overstated. E-commerce orders carry no GST split, so their margin is blank.</Info></p>
          {data.totals.ex_note ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">{data.totals.ex_note}</AlertDescription></Alert> : null}
          <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label="Sales (with GST)" value={money(data.totals.sales)} />
            <Stat label="Shop sales without GST" value={money(data.totals.retail_ex_gst)} />
            <Stat label="Shop gross profit" value={money(data.totals.retail_gp)} />
            <Stat label="Shop margin" value={pc(data.totals.retail_gm_pct)} sub={`${pkr.format(data.totals.retail_no_cost)} units with no cost`} />
            <Stat label="E-commerce sales" value={money(data.totals.ecom_sales)} />
          </section>

          {view === "stores" ? (
            <Card className="mt-4 py-0">
              <CardContent className="px-0">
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
                    <TableHead className="text-right">Units with no cost</TableHead>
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
                      <TableCell className="text-right tabular-nums">{pkr.format(s.units_no_cost)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {data.stores.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No sales in this period.</p> : null}
              </CardContent>
            </Card>
          ) : (
            <Card className="mt-4 py-0">
              <CardContent className="px-0">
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
                    <TableHead className="text-right">Shop units with no cost</TableHead>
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
                      <TableCell className="text-right tabular-nums">{pkr.format(c.retail_no_cost)}</TableCell>
                      <TableCell>{c.tier}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="p-4 text-xs text-muted-foreground">
                Sales and share include e-commerce. Gross profit and margin are the shop part only, without GST. Tier: Core is the categories
                making the first 60% of sales, Supporting up to 90%, then Long tail.
              </p>
              </CardContent>
            </Card>
          )}
        </>
      ) : null}
    </Shell>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
        {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
      </CardContent>
    </Card>
  );
}
