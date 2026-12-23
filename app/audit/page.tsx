import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Card, CardContent } from "@/components/ui/card";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { auditLocations, getAuditLoc, getAuditStart } from "@/lib/live/audit";
import { dbConfigured } from "@/lib/api/gtech";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");
const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ loc?: string; page?: string; move?: string }> }) {
  const email = await requireModule("audit");
  const q = await searchParams;
  const loc = auditLocations().find((l) => l.code === q.loc);
  let error = "";
  let start = null as Awaited<ReturnType<typeof getAuditStart>> | null;
  let detail = null as Awaited<ReturnType<typeof getAuditLoc>> | null;
  if (!dbConfigured()) error = "Add DB_HOST, DB_PORT, DB_USER and DB_PASSWORD to mendeez-live/.env.local, then restart.";
  else {
    try {
      start = await getAuditStart();
      if (loc) detail = await getAuditLoc(loc.code);
    } catch (e) {
      error = e instanceof Error && e.message === "missing-db-env" ? "The database login is not set." : "GTech did not answer. The login is saved, but the SQL port may be blocked from this PC.";
    }
  }

  const cards = slicePage(detail?.cards || [], readPage(q.page));
  const moves = slicePage(detail?.moves || [], readPage(q.move));

  return (
    <Shell title="Audit" email={email}>
      <ReadMore
        text="Read only. Nine Karachi shops, the central warehouse, and e-commerce. A card is one design in one colour; each size has its own barcode. Prime cost is quantity times PrimeCost. The tag price is the label price. This page does not write to GTech, and it does not show the shop’s blind count."
        lines={3}
        className="text-sm text-muted-foreground"
      />
      {error ? <Card className="mt-4"><CardContent><ReadMore text={error} lines={2} /></CardContent></Card> : null}
      {start ? (
        <div className="mt-4">
          <NavMenu
            label="Location"
            items={start.map((l) => ({
              href: `/audit?loc=${l.code}`,
              label: l.name,
              current: loc?.code === l.code,
              detail: `${num.format(l.units)} pcs${l.negative ? ` · ${l.negative} negative` : ""}`,
            }))}
          />
        </div>
      ) : null}
      {detail && loc ? (
        <>
          <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">{loc.name} · stock by size</h2>
          <Card className="mt-2 py-0">
            <CardContent className="px-0">
              <Table>
                <TableHeader>
                  <TableRow><TableHead>Design</TableHead><TableHead>Colour</TableHead><TableHead>Size</TableHead><TableHead className="text-right">Pieces</TableHead><TableHead className="text-right">Prime cost</TableHead><TableHead className="text-right">Tag price</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {cards.rows.map((c) => (
                    <TableRow key={c.design + c.colour + c.size}>
                      <TableCell>{c.design}</TableCell>
                      <TableCell>{c.colour}</TableCell>
                      <TableCell>{c.size}</TableCell>
                      <TableCell className="text-right">{num.format(c.units)}</TableCell>
                      <TableCell className="text-right">{pkr.format(Math.round(c.prime))}</TableCell>
                      <TableCell className="text-right">{c.price ? pkr.format(c.price) : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <Pager {...cards} href={(n) => pageHref("/audit", { loc: loc.code, move: q.move }, n)} />
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Transfers in the air</h2>
          <ReadMore text="Issued and not received. A box that has arrived but is not received in GTech still sits here." lines={2} className="mt-1 text-sm text-muted-foreground" />
          <Card className="mt-2 py-0">
            <CardContent className="px-0">
              <Table>
                <TableHeader><TableRow><TableHead>Issue</TableHead><TableHead>Date</TableHead><TableHead>From</TableHead><TableHead>To</TableHead><TableHead className="text-right">Pieces</TableHead></TableRow></TableHeader>
                <TableBody>
                  {moves.total === 0 ? <TableRow><TableCell className="text-muted-foreground" colSpan={5}>None.</TableCell></TableRow> : moves.rows.map((m) => (
                    <TableRow key={m.no}>
                      <TableCell>{m.no}</TableCell>
                      <TableCell>{m.date}</TableCell>
                      <TableCell>{m.from}</TableCell>
                      <TableCell>{m.to}</TableCell>
                      <TableCell className="text-right">{num.format(m.units)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <Pager {...moves} href={(n) => pageHref("/audit", { loc: loc.code, page: q.page }, n, "move")} />
        </>
      ) : null}
    </Shell>
  );
}
