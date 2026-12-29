import { Info } from "@/components/info";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Table, TableBody, TableRow, TableCell } from "@/components/ui/table";
import { Card, CardContent } from "@/components/ui/card";
import { Shell } from "@/components/shell";
import { getBillSales } from "@/lib/api/bill-sales";
import { inputsFor } from "@/lib/records/finance-inputs";
import { getGlMonth, glConfigured } from "@/lib/api/gl";
import { requireModule } from "@/lib/access";
import { LedgerWarning } from "@/components/ledger-warning";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
function money(n: number) {
  return "Rs " + pkr.format(Math.round(n));
}

export default async function FinanceReportsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const email = await requireModule("finance");
  const q = await searchParams;
  let error = "";
  let data = null as Awaited<ReturnType<typeof getGlMonth>> | null;
  let sales = null as Awaited<ReturnType<typeof getBillSales>> | null;
  if (!glConfigured()) error = "Add GTECH_API_KEY to mendeez-live/.env.local, then restart.";
  else {
    try {
      data = await getGlMonth();
    } catch (e) {
      error = e instanceof Error && e.message === "missing-gl-key" ? "The ledger key is not set." : "The ledger API did not answer.";
    }
    try {
      sales = await getBillSales();
    } catch {
      sales = null;
    }
  }
  const month = data ? data.from.slice(6, 10) + "-" + data.from.slice(0, 2) : "";
  const typed = month ? await inputsFor(month) : null;
  const pl = slicePage(data?.pl || [], readPage(q.page));

  return (
    <Shell title="Finance reports" email={email}>
      <p className="text-sm text-muted-foreground">{" "}{data ? <a className="underline" href="/finance/reports/export">Download CSV</a> : null} <Info>This month’s ledger, read when the page opens. The download is that same statement, not an old file.</Info></p>
      {error ? <Card className="mt-4"><CardContent>{error}</CardContent></Card> : null}
      {data ? (
        <>
          <p className="mt-4 text-sm text-muted-foreground">{data.from} to {data.to}, from the ledger.</p>
          <LedgerWarning />
          <Card className="mt-4 py-0">
            <CardContent className="px-0">
            <Table>
              <TableBody>
                {pl.rows.map((line) => (
                  <TableRow key={line.label}>
                    <TableCell>{line.label}</TableCell>
                    <TableCell className="text-right">{money(line.amount)}</TableCell>
                  </TableRow>
                ))}
                <TableRow><TableCell>Net before month-end close</TableCell><TableCell className="text-right">{money(data.net)}</TableCell></TableRow>
                {typed?.adjustment != null ? (
                  <TableRow><TableCell>Typed adjustment{typed.note ? ` · ${typed.note}` : ""}</TableCell><TableCell className="text-right">{money(typed.adjustment)}</TableCell></TableRow>
                ) : null}
                <TableRow><TableCell>Assets</TableCell><TableCell className="text-right">{money(data.assets)}</TableCell></TableRow>
                <TableRow><TableCell>Liabilities</TableCell><TableCell className="text-right">{money(data.liabilities)}</TableCell></TableRow>
                <TableRow><TableCell>Equity</TableCell><TableCell className="text-right">{money(data.equity)}</TableCell></TableRow>
                <TableRow><TableCell>Trial-balance gap</TableCell><TableCell className="text-right">{money(data.imbalance)}</TableCell></TableRow>
                {sales ? <TableRow><TableCell>Bill sales, GiftKarte included</TableCell><TableCell className="text-right">{money(sales.total)}</TableCell></TableRow> : null}
              </TableBody>
            </Table>
            </CardContent>
          </Card>
          <Pager {...pl} href={(n) => pageHref("/finance/reports", {}, n)} />
        </>
      ) : null}
    </Shell>
  );
}
