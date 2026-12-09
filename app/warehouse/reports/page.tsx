import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Shell } from "@/components/shell";
import { dbConfigured } from "@/lib/api/gtech";
import { getWarehouse } from "@/lib/live/warehouse";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");

export default async function WarehouseReportsPage({ searchParams }: { searchParams: Promise<{ page?: string; loc?: string }> }) {
  const email = await requireModule("warehouse");
  const q = await searchParams;
  let error = "";
  let data = null as Awaited<ReturnType<typeof getWarehouse>> | null;
  if (!dbConfigured()) {
    error = "Add DB_HOST, DB_PORT, DB_USER and DB_PASSWORD to mendeez-live/.env.local, then restart.";
  } else {
    try {
      data = await getWarehouse();
    } catch (e) {
      const missing = e instanceof Error && e.message === "missing-db-env";
      error = missing
        ? "The database login is not set."
        : "GTech did not answer. The login is saved, but the SQL port may be blocked from this PC.";
    }
  }

  return (
    <Shell title="Warehouse reports" email={email}>
      <p className="text-sm text-muted-foreground">
        Units only, same live read as the desk.
      </p>
      {error ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">{error}</p> : null}
      {data ? (
        <>
          <p className="mt-4 text-sm text-muted-foreground">
            {data.through} · {num.format(data.in14)} in and {num.format(data.out14)} out over 14 days.
          </p>
          <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Last 14 days</h2>
          <div className="mt-2 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Day</TableHead>
                  <TableHead className="text-right">In</TableHead>
                  <TableHead className="text-right">Out</TableHead>
                  <TableHead className="text-right">Net</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {slicePage(data.days, readPage(q.page)).rows.map((d) => (
                  <TableRow key={d.day}>
                    <TableCell>{d.day}</TableCell>
                    <TableCell className="text-right">{num.format(d.inn)}</TableCell>
                    <TableCell className="text-right">{num.format(d.out)}</TableCell>
                    <TableCell className="text-right">{num.format(d.inn - d.out)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pager {...slicePage(data.days, readPage(q.page))} href={(n) => pageHref("/warehouse/reports", { loc: q.loc }, n)} />
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">On hand</h2>
          <div className="mt-2 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Location</TableHead>
                  <TableHead className="text-right">Units</TableHead>
                  <TableHead className="text-right">Barcodes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {slicePage(data.locations, readPage(q.loc)).rows.map((r) => (
                  <TableRow key={r.code}>
                    <TableCell>
                      {r.name}
                      {r.note ? <span className="block text-neutral-400">{r.note}</span> : null}
                    </TableCell>
                    <TableCell className="text-right">{num.format(r.units)}</TableCell>
                    <TableCell className="text-right">{num.format(r.skus)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pager {...slicePage(data.locations, readPage(q.loc))} href={(n) => pageHref("/warehouse/reports", { page: q.page }, n, "loc")} />
        </>
      ) : null}
    </Shell>
  );
}
