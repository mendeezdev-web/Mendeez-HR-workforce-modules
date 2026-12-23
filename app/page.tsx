import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { dbConfigured } from "@/lib/api/gtech";
import { getRetailToday } from "@/lib/live/retail-today";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(n: number) {
  return "Rs " + pkr.format(Math.round(n));
}

export default async function Home({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const email = await requireModule("today");
  const q = await searchParams;
  let error = "";
  let data = null as Awaited<ReturnType<typeof getRetailToday>> | null;
  if (!dbConfigured()) {
    error = "Add DB_HOST, DB_PORT, DB_USER and DB_PASSWORD to mendeez-live/.env.local, then restart.";
  } else {
    try {
      data = await getRetailToday();
    } catch (e) {
      const missing = e instanceof Error && e.message === "missing-db-env";
      error = missing
        ? "The database login is not set."
        : "GTech did not answer. The login is saved, but the SQL port may be blocked from this PC.";
    }
  }

  const shops = slicePage(data?.shops || [], readPage(q.page));

  return (
    <Shell title="Retail today" email={email}>
        {error ? (
          <Card>
            <CardContent>{error}</CardContent>
          </Card>
        ) : null}
        {data ? (
          <>
            <p className="text-sm text-muted-foreground">
              {data.day}. Sales include GST. Returns are netted.
            </p>
            <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
              <Stat label="Net sales" value={money(data.net)} />
              <Stat label="Bills" value={num.format(data.bills)} />
              <Stat label="Units" value={num.format(data.units)} />
              <Stat label="Returns" value={money(data.returns)} />
            </section>
            <Card className="mt-4 py-0">
              <CardContent className="px-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Shop</TableHead>
                      <TableHead className="text-right">Bills</TableHead>
                      <TableHead className="text-right">Units</TableHead>
                      <TableHead className="text-right">Net sales</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shops.rows.map((s) => (
                      <TableRow key={s.loc}>
                        <TableCell>{s.name}</TableCell>
                        <TableCell className="text-right">{num.format(s.bills)}</TableCell>
                        <TableCell className="text-right">{num.format(s.units)}</TableCell>
                        <TableCell className="text-right">{money(s.net)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
            <Pager {...shops} href={(n) => pageHref("/", {}, n)} />
          </>
        ) : null}
    </Shell>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="text-xl font-semibold mt-1 tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}
