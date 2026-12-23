import { GT_OUTLETS } from "@/lib/constants";
import type { StockSummaryRow } from "@/lib/types";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConfigured } from "@/lib/api/gtech";
import { getGtechStockSummary } from "@/lib/live/gtech-demand";
import { Notice } from "./tabs";
import { DemandPanel } from "./demand-panel";

const num = new Intl.NumberFormat("en-PK");

// G-Tech Data & Demand: live stock per outlet, and the demand generator. Reads GTech only.
export async function GtechTab() {
  if (!dbConfigured()) {
    return <Notice>The GTech SQL login is not set (DB_HOST, DB_USER and DB_PASSWORD in mendeez-live/.env.local). Stock stays blank until it is, then restart.</Notice>;
  }

  let rows: StockSummaryRow[] | null = null;
  let error = "";
  try {
    rows = await getGtechStockSummary();
  } catch {
    error = "GTech did not answer. The SQL port may be blocked from this PC.";
  }
  const byLoc = new Map((rows || []).map((r) => [r.loc, r]));
  const outlets = GT_OUTLETS.map((o) => ({ ...o, data: byLoc.get(o.loc) || { loc: o.loc, skus: 0, inStock: 0, qty: 0 } }));
  const total = outlets.reduce((acc, o) => ({ skus: acc.skus + o.data.skus, inStock: acc.inStock + o.data.inStock, qty: acc.qty + o.data.qty }), { skus: 0, inStock: 0, qty: 0 });

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Live stock, all locations</h2>
          <p className="mt-1 text-xs text-muted-foreground">Read from GTech when this page opens. Units only, no cost.</p>
        </div>
        <Link href="/ecom?tab=gtech" className={buttonVariants({ size: "sm", variant: "outline" })}>Refresh all locations</Link>
      </div>

      {error ? (
        <Card className="mt-4 text-red-700">
          <CardContent>{error}</CardContent>
        </Card>
      ) : null}

      {rows ? (
        <Card className="mt-3 py-0">
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Location</TableHead>
                  <TableHead className="text-right">Total SKUs</TableHead>
                  <TableHead className="text-right">In stock</TableHead>
                  <TableHead className="text-right">Balance qty</TableHead>
                  <TableHead>Location code</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {outlets.map((o) => (
                  <TableRow key={o.loc}>
                    <TableCell className="font-medium">{o.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(o.data.skus)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(o.data.inStock)}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{num.format(o.data.qty)}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{o.loc}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="font-medium">
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right tabular-nums">{num.format(total.skus)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num.format(total.inStock)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num.format(total.qty)}</TableCell>
                  <TableCell />
                </TableRow>
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      <DemandPanel />
    </>
  );
}
