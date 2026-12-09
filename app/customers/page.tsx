import type { Segment } from "@/lib/types";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { getCustomers } from "@/lib/live/customers";
import { dbConfigured } from "@/lib/api/gtech";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");
function money(n: number) {
  return "Rs " + num.format(Math.round(n));
}

function table(rows: Segment[], page: number, param: string, keep: Record<string, string | undefined>) {
  const list = slicePage(rows, page);
  return (
    <div className="mt-2">
    <div className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow><TableHead>Segment</TableHead><TableHead className="text-right">People</TableHead><TableHead className="text-right">Average spend</TableHead><TableHead className="text-right">VIP flag</TableHead></TableRow>
        </TableHeader>
        <TableBody>
          {list.rows.map((r) => (
            <TableRow key={r.key}>
              <TableCell>{r.label}</TableCell>
              <TableCell className="text-right">{num.format(r.size)}</TableCell>
              <TableCell className="text-right">{money(r.avg)}</TableCell>
              <TableCell className="text-right">{num.format(r.vip)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
    <Pager {...list} href={(n) => pageHref("/customers", keep, n, param)} />
    </div>
  );
}

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const email = await requireModule("customers");
  let error = "";
  let data = null as Awaited<ReturnType<typeof getCustomers>> | null;
  if (!dbConfigured()) error = "Add DB_HOST, DB_PORT, DB_USER and DB_PASSWORD to mendeez-live/.env.local, then restart.";
  else {
    try {
      data = await getCustomers();
    } catch (e) {
      error = e instanceof Error && e.message === "missing-db-env" ? "The database login is not set." : "GTech did not answer. The login is saved, but the SQL port may be blocked from this PC.";
    }
  }

  return (
    <Shell title="Customers" email={email}>
      <ReadMore
        text="Counts only. A person is one normalised mobile number on a bill. Phone numbers, names, and birthdays stay in GTech and are not loaded into this page. This page does not send SMS. Online figures are GTech orders that have a phone. Months missing from GTech are not filled from an old file."
        lines={3}
        className="text-sm text-muted-foreground"
      />
      {error ? <ReadMore text={error} lines={2} className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm" /> : null}
      {data ? (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4"><p className="text-xs uppercase tracking-wide text-muted-foreground">Shop customers with a phone</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.customers)}</p></div>
            <div className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4"><p className="text-xs uppercase tracking-wide text-muted-foreground">Bought more than once</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.repeat)}</p></div>
            <div className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4"><p className="text-xs uppercase tracking-wide text-muted-foreground">Spend on those bills</p><p className="mt-1 text-2xl font-semibold tabular-nums">{money(data.captured)}</p></div>
          </div>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Shops</h2>
          <ReadMore text="Factory, e-commerce, inventory, defect, exhibition, photoshoot, and sampling are left out. A VIP flag is lifetime spend of Rs 25,000 or more, or four or more bills." lines={2} className="mt-1 text-sm text-muted-foreground" />
          {table(data.segments, readPage(q.page), "page", q)}
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Lifetime spend</h2>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {slicePage(data.bands, readPage(q.band)).rows.map((b) => (
              <li key={b.label} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 px-4 py-3 text-sm flex justify-between"><span>{b.label}</span><span className="tabular-nums">{num.format(b.size)}</span></li>
            ))}
          </ul>
          <Pager {...slicePage(data.bands, readPage(q.band))} href={(n) => pageHref("/customers", q, n, "band")} />
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Home shop</h2>
          <ul className="mt-2 grid gap-2">
            {slicePage(data.stores, readPage(q.store)).rows.map((s) => (
              <li key={s.name} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 px-4 py-3 text-sm flex justify-between"><span>{s.name}</span><span className="tabular-nums">{num.format(s.customers)}</span></li>
            ))}
          </ul>
          <Pager {...slicePage(data.stores, readPage(q.store))} href={(n) => pageHref("/customers", q, n, "store")} />
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Online orders with a phone</h2>
          <p className="mt-1 text-sm text-muted-foreground">{num.format(data.ecomCustomers)} people · {num.format(data.ecomRepeat)} bought more than once · {money(data.ecomCaptured)} on those orders · {num.format(data.ecomAlsoRetail)} also appear on a shop bill.</p>
          {table(data.ecomSegments, readPage(q.ecom), "ecom", q)}
        </>
      ) : null}
    </Shell>
  );
}
