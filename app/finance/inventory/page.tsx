import { Info } from "@/components/info";
import { COVER_POLICY_MONTHS } from "@/lib/constants";
import type { FinanceInventory } from "@/lib/types";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule } from "@/lib/access";
import { getFinanceInventory } from "@/lib/live/finance-inventory";
import { FinanceNav } from "../_nav";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const money = (n: number) => "Rs " + pkr.format(Math.round(n));
const months = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)} mo`);
const coverTone = (n: number | null) => (n == null ? "" : n > COVER_POLICY_MONTHS * 2 ? "text-red-700 font-medium" : n > COVER_POLICY_MONTHS ? "text-amber-700" : "text-emerald-700");

// Inventory at cost and months of cover by category, and stock by location. Finance module only.
export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  const view = q.view === "locations" ? "locations" : "categories";
  let data: FinanceInventory | null = null;
  try {
    data = await getFinanceInventory();
  } catch {
    data = null;
  }
  const t = data?.total;
  const over = data?.categories.filter((c) => c.over_policy) ?? [];
  const overValue = over.reduce((s, c) => s + c.value, 0);

  return (
    <Shell title="Finance: inventory" email={email}>
      <FinanceNav active="inventory" />
      <p className="mt-3 text-sm text-muted-foreground">{data ? ` Read from GTech at ${data.generated} PKT.` : ""} <Info>Stock in hand at cost (MasterData prime cost) and how many months it would last at the current cost of goods sold. Cover is stock at cost ÷ monthly cost of goods sold, never retail sales. Policy: at most {COVER_POLICY_MONTHS} months.</Info></p>
      {!data ? <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">GTech did not answer, so no figures are shown. Try again in a minute.</p> : null}

      {data && t ? (
        <>
          <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Stock at cost" value={money(t.value)} sub={`${pkr.format(t.units)} units · ${pkr.format(t.skus)} barcodes`} />
            <Kpi
              label="Months of cover, 30-day cost"
              value={months(t.cover30)}
              sub={`cost of goods sold ${money(t.cogs30)} in the last 30 days`}
              cls={coverTone(t.cover30)}
            />
            <Kpi
              label="Months of cover, 90-day cost"
              value={months(t.cover90)}
              sub={`${money(t.cogs90_per_month)} a month over the last 90 days`}
              cls={coverTone(t.cover90)}
            />
            <Kpi
              label={`Over the ${COVER_POLICY_MONTHS}-month policy`}
              value={money(overValue)}
              sub={`${over.length} categories, on 30-day cost (or 90-day where 30 days had none)`}
              cls={over.length ? "text-amber-700" : "text-emerald-700"}
            />
          </section>

          <div className="mt-4 flex gap-2 text-sm">
            {(["categories", "locations"] as const).map((v) => (
              <Link key={v} href={`/finance/inventory?view=${v}`} className={`rounded-md px-3 py-1 ring-1 ring-foreground/10 ${v === view ? "bg-foreground text-background" : ""}`}>
                {v === "categories" ? "By category" : "By location"}
              </Link>
            ))}
          </div>

          {view === "categories" ? (
            <div className="mt-3 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Category</TableHead>
                    <TableHead className="text-right">Barcodes</TableHead>
                    <TableHead className="text-right">Units</TableHead>
                    <TableHead className="text-right">Stock at cost</TableHead>
                    <TableHead className="text-right">Share</TableHead>
                    <TableHead className="text-right">Cost sold, 30 days</TableHead>
                    <TableHead className="text-right">Cover, 30-day</TableHead>
                    <TableHead className="text-right">Cover, 90-day</TableHead>
                    <TableHead>Note</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.categories.map((c) => (
                    <TableRow key={c.category}>
                      <TableCell className="font-medium">{c.category}</TableCell>
                      <TableCell className="text-right tabular-nums">{pkr.format(c.skus)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pkr.format(c.units)}</TableCell>
                      <TableCell className="text-right tabular-nums font-medium">{money(c.value)}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.share_pct.toFixed(1)}%</TableCell>
                      <TableCell className="text-right tabular-nums">{money(c.cogs30)}</TableCell>
                      <TableCell className={`text-right tabular-nums ${coverTone(c.cover30)}`}>{months(c.cover30)}</TableCell>
                      <TableCell className={`text-right tabular-nums ${coverTone(c.cover90)}`}>{months(c.cover90)}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {c.no_sales ? "no sales in 90 days" : c.cover30 == null ? "no sales in 30 days" : c.over_policy ? "over policy" : ""}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="p-3 text-xs text-muted-foreground">
                Stock from GTech&apos;s barcode stock summary (all locations). Cost sold is shops and e-commerce on the same basis as Stores and
                categories. Amber over {COVER_POLICY_MONTHS} months, red over {COVER_POLICY_MONTHS * 2}.
              </p>
            </div>
          ) : (
            <div className="mt-3 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Location</TableHead>
                    <TableHead className="text-right">Barcodes</TableHead>
                    <TableHead className="text-right">Units</TableHead>
                    <TableHead className="text-right">Stock at cost</TableHead>
                    <TableHead className="text-right">Share</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.locations.map((l) => (
                    <TableRow key={l.code}>
                      <TableCell>
                        <span className="font-medium">{l.name}</span>
                        <span className="block text-xs text-muted-foreground">{l.code}</span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{pkr.format(l.skus)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pkr.format(l.units)}</TableCell>
                      <TableCell className="text-right tabular-nums font-medium">{money(l.value)}</TableCell>
                      <TableCell className="text-right tabular-nums">{l.share_pct.toFixed(1)}%</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="p-3 text-xs text-muted-foreground">
                From GTech&apos;s finished-goods stock balance by location, {money(data.locations_total)} in all. It is a different GTech table from the
                category view, so the two totals can differ; the gap is itself worth checking. Internal locations (factory, defect stock, sampling)
                are listed, not hidden.
              </p>
            </div>
          )}
        </>
      ) : null}
    </Shell>
  );
}

function Kpi({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${cls}`}>{value}</p>
      {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}
