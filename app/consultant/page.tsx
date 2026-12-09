import Link from "next/link";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { consultantWork, getConsultantOps } from "@/lib/live/consultant";
import { dbConfigured } from "@/lib/api/gtech";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

export default async function ConsultantPage({ searchParams }: { searchParams: Promise<{ page?: string; work?: string; leak?: string }> }) {
  const email = await requireModule("consultant");
  const q = await searchParams;
  const work = await consultantWork();
  let error = "";
  let ops = null as Awaited<ReturnType<typeof getConsultantOps>> | null;
  if (!dbConfigured()) error = "Add DB_HOST, DB_PORT, DB_USER and DB_PASSWORD to mendeez-live/.env.local, then restart. The work list below does not need the database.";
  else {
    try {
      ops = await getConsultantOps();
    } catch (e) {
      error = e instanceof Error && e.message === "missing-db-env" ? "The database login is not set." : "GTech did not answer. The login is saved, but the SQL port may be blocked from this PC.";
    }
  }

  const dead = slicePage(ops?.dead || [], readPage(q.page));
  const open = slicePage(work, readPage(q.work));
  const leaks = slicePage(ops?.leak || [], readPage(q.leak));

  return (
    <Shell title="Consultant" email={email}>
      <p className="text-sm text-muted-foreground">
        Overdue work, stock with no sale in 90 days, and the last 30 days of discounts and returns. This page does not show profit or shop sales. GiftKarte is left out. Overdue and blocked items come from the <Link className="underline" href="/tasks">task list</Link>, plus approvals waiting more than seven days, open warehouse demands, and open complaints.
      </p>
      <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Work still open · {open.total}</h2>
      <ul className="mt-2 grid gap-2">
        {open.total === 0 ? <li className="text-sm text-muted-foreground">Nothing overdue in approvals, and no open demand or complaint.</li> : open.rows.map((w, i) => (
          <li key={w.kind + w.title + i} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 px-4 py-3 text-sm">
            <span className="text-muted-foreground">{w.kind}</span> · {w.title}{w.since ? ` · since ${w.since}` : ""}
          </li>
        ))}
      </ul>
      <Pager {...open} href={(n) => pageHref("/consultant", { page: q.page, leak: q.leak }, n, "work")} />
      {error ? <ReadMore text={error} lines={2} className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm" /> : null}
      {ops ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Leakage, last 30 days</h2>
          <div className="mt-2 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Shop</TableHead><TableHead className="text-right">Discount</TableHead><TableHead className="text-right">Returns</TableHead></TableRow></TableHeader>
              <TableBody>
                {leaks.rows.map((r) => (
                  <TableRow key={r.name}>
                    <TableCell>{r.name}</TableCell>
                    <TableCell className="text-right">{pkr.format(r.discount)}</TableCell>
                    <TableCell className="text-right">{pkr.format(r.returns)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pager {...leaks} href={(n) => pageHref("/consultant", { page: q.page, work: q.work }, n, "leak")} />
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">No sale in 90 days</h2>
          <p className="mt-1 text-sm text-muted-foreground">Sellable colours still on a shop floor. Value is prime cost.</p>
          <div className="mt-2 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Shop</TableHead><TableHead>Design</TableHead><TableHead>Colour</TableHead><TableHead className="text-right">Pieces</TableHead><TableHead className="text-right">Prime cost</TableHead></TableRow></TableHeader>
              <TableBody>
                {dead.total === 0 ? <TableRow><TableCell className="text-muted-foreground" colSpan={5}>None.</TableCell></TableRow> : dead.rows.map((r) => (
                  <TableRow key={r.shop + r.design + r.colour}>
                    <TableCell>{r.shop}</TableCell>
                    <TableCell>{r.design}</TableCell>
                    <TableCell>{r.colour}</TableCell>
                    <TableCell className="text-right">{r.units}</TableCell>
                    <TableCell className="text-right">{pkr.format(r.prime)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pager {...dead} href={(n) => pageHref("/consultant", { work: q.work, leak: q.leak }, n)} />
        </>
      ) : null}
    </Shell>
  );
}
