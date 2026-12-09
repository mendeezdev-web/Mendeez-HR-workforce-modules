import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Shell } from "@/components/shell";
import { dbConfigured } from "@/lib/api/gtech";
import { getProduction } from "@/lib/live/production";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");

export default async function ProductionReportsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const email = await requireModule("production");
  const q = await searchParams;
  let error = "";
  let data = null as Awaited<ReturnType<typeof getProduction>> | null;
  if (!dbConfigured()) error = "Add DB_HOST, DB_PORT, DB_USER and DB_PASSWORD to mendeez-live/.env.local, then restart.";
  else {
    try {
      data = await getProduction();
    } catch (e) {
      error = e instanceof Error && e.message === "missing-db-env"
        ? "The database login is not set."
        : "GTech did not answer. The login is saved, but the SQL port may be blocked from this PC.";
    }
  }

  return (
    <Shell title="Production reports" email={email}>
      <p className="text-sm text-muted-foreground">
        Pieces still to come, and sellable stock by category.
      </p>
      {error ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">{error}</p> : null}
      {data ? (
        <>
          <p className="mt-4 text-sm text-muted-foreground">{num.format(data.toCome)} pieces still to come on {num.format(data.openCount)} open orders.</p>
          <div className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>PO</TableHead>
                  <TableHead>Vendor</TableHead>
                  <TableHead className="text-right">To come</TableHead>
                  <TableHead>ETA</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {slicePage(data.orders, readPage(q.page)).rows.map((p) => (
                  <TableRow key={p.po}>
                    <TableCell>{p.po}</TableCell>
                    <TableCell>{p.supplier}</TableCell>
                    <TableCell className="text-right">{num.format(p.remaining)}</TableCell>
                    <TableCell>{p.eta || "—"}{p.overdue ? " · overdue" : ""}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pager {...slicePage(data.orders, readPage(q.page))} href={(n) => pageHref("/production/reports", {}, n)} />
        </>
      ) : null}
    </Shell>
  );
}
