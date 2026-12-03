import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { uploadCourier } from "@/lib/actions/courier";
import { Shell } from "@/components/shell";
import { courierRows } from "@/lib/records/courier-file";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function CourierPage({ searchParams }: { searchParams: Promise<{ e?: string; added?: string; page?: string }> }) {
  const email = await requireUser();
  const q = await searchParams;
  const rows = await courierRows();
  const page = slicePage(rows, readPage(q.page));
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.kind, (counts.get(row.kind) || 0) + 1);
  const postex = Boolean(process.env.POSTEX_API_TOKEN?.trim());

  return (
    <Shell title="Finance courier" email={email}>
      <p className="text-sm text-muted-foreground">
        Courier cash against orders. A pasted file is counted here. It is not matched to a GTech challan until the SQL login is set, and PostEx settlement is not read until the token is set.
      </p>
      {postex ? null : <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">POSTEX_API_TOKEN is not set. Live parcel status and settlement stay blank. They are not filled from an old file.</p>}
      {q.e ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">Paste lines as consignment, status, order number.</p> : null}
      {q.added ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">{q.added} rows replaced the previous file.</p> : null}
      <form action={uploadCourier} className="mt-4">
        <Textarea name="csv" rows={6} placeholder={"CN123,Delivered,#10421\nCN124,Return in transit,#10422"} />
        <Button className="mt-2" type="submit">Save file</Button>
      </form>
      <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
        {[...counts.entries()].map(([kind, n]) => (
          <div key={kind} className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{kind}</p>
            <p className="text-xl font-semibold mt-1 tabular-nums">{n}</p>
          </div>
        ))}
      </section>
      <div className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
        <Table>
          <TableHeader><TableRow><TableHead>CN</TableHead><TableHead>Status</TableHead><TableHead>Order</TableHead><TableHead>Kind</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.length === 0 ? <TableRow><TableCell className="text-muted-foreground" colSpan={4}>No courier file yet.</TableCell></TableRow> : page.rows.map((r) => (
              <TableRow key={r.cn + r.order}>
                <TableCell>{r.cn}</TableCell>
                <TableCell>{r.status}</TableCell>
                <TableCell>{r.order}</TableCell>
                <TableCell>{r.kind}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <Pager {...page} href={(n) => pageHref("/finance/courier", {}, n)} />
    </Shell>
  );
}
