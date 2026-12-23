import Link from "next/link";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { dbConfigured } from "@/lib/api/gtech";
import { getWarehouse } from "@/lib/live/warehouse";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");

export default async function WarehousePage({ searchParams }: { searchParams: Promise<{ e?: string; page?: string; air?: string; loc?: string }> }) {
  const email = await requireModule("warehouse");
  const q = await searchParams;

  let error = "";
  let data = null as Awaited<ReturnType<typeof getWarehouse>> | null;
  if (!dbConfigured()) {
    error = "The database login is not set. Live receipts and the stock by location are waiting.";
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

  const air = slicePage(data?.air || [], readPage(q.air));
  const places = slicePage(data?.locations || [], readPage(q.loc));

  const notice =
    q.e === "reason"
      ? "A decline needs a reason the shop can read."
      : q.e === "demand" || q.e === "shop"
        ? "Pick one of the nine shops and enter what is needed and how many."
        : q.e === "status"
          ? "That demand is already closed."
          : "";

  return (
    <Shell title="Warehouse" email={email}>
      <p className="text-sm text-muted-foreground">
        Units only. Nothing on this page writes to GTech.{" "}
      </p>
      {notice ? (
        <Card className="mt-4">
          <CardContent>{notice}</CardContent>
        </Card>
      ) : null}
      {error ? (
        <Card className="mt-4">
          <CardContent>{error}</CardContent>
        </Card>
      ) : null}

      {data ? (
        <>
          <p className="mt-4 text-sm text-muted-foreground">
            In is receipts. Out is issues that were not cancelled.
          </p>
          <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
            <Stat label="In today" value={num.format(data.inToday)} />
            <Stat label="Out today" value={num.format(data.outToday)} />
            <Stat label="In the air" value={num.format(data.airUnits)} />
            <Stat label="Stuck 15 days+" value={num.format(data.stuck)} />
          </section>

          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">In the air</h2>
          <ReadMore
            className="mt-1 text-sm text-muted-foreground"
            lines={2}
            text={`${num.format(data.airCount)} transfers issued in the last year and not received. Oldest first.${data.airCount > data.air.length ? ` Showing ${data.air.length}.` : ""} Receiving them is still done in GTech.`}
          />
          <Card className="mt-2 py-0"><CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Issue</TableHead>
                  <TableHead>From</TableHead>
                  <TableHead>To</TableHead>
                  <TableHead className="text-right">Units</TableHead>
                  <TableHead className="text-right">Age</TableHead>
                  <TableHead>Note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {air.rows.map((r) => (
                  <TableRow key={r.issue}>
                    <TableCell>{r.issue}</TableCell>
                    <TableCell>{r.from}</TableCell>
                    <TableCell>{r.to}</TableCell>
                    <TableCell className="text-right">{num.format(r.units)}</TableCell>
                    <TableCell className="text-right">
                      {r.age}d{r.flag === "stuck" ? " · stuck" : r.flag === "watch" ? " · watch" : ""}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{r.note}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>
          <Pager {...air} href={(n) => pageHref("/warehouse", { e: q.e, page: q.page }, n, "air")} />

          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Where stock sits</h2>
          <Card className="mt-2 py-0"><CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Location</TableHead>
                  <TableHead className="text-right">Units</TableHead>
                  <TableHead className="text-right">Barcodes</TableHead>
                  <TableHead>Note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {places.rows.map((r) => (
                  <TableRow key={r.code}>
                    <TableCell>{r.name}</TableCell>
                    <TableCell className="text-right">{num.format(r.units)}</TableCell>
                    <TableCell className="text-right">{num.format(r.skus)}</TableCell>
                    <TableCell className="text-muted-foreground">{r.note}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>
          <Pager {...places} href={(n) => pageHref("/warehouse", { e: q.e, page: q.page, air: q.air }, n, "loc")} />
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
