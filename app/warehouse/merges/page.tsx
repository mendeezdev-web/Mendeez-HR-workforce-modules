import { Info } from "@/components/info";
import { MERGE_KINDS, MERGE_KIND_LABEL } from "@/lib/constants";
import { requireModule } from "@/lib/access";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getWarehouseMerges, mergeHref } from "@/lib/live/warehouse-merges";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");

function when(stamp: string) {
  const day = stamp.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export default async function WarehouseMergesPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; from?: string; to?: string; q?: string; page?: string }>;
}) {
  const email = await requireModule("warehouse");
  const raw = await searchParams;
  const data = await getWarehouseMerges(raw);
  const rows = slicePage(data.rows, readPage(raw.page));
  const query = { kind: data.kind === "all" ? undefined : data.kind, from: data.from || undefined, to: data.to || undefined, q: data.q || undefined };
  const csv = mergeHref({ kind: data.kind, from: data.from, to: data.to, q: data.q }).replace("/warehouse/merges", "/warehouse/merges/export");

  return (
    <Shell title="Merges to execute" email={email}>
      <p className="mt-4 text-sm text-muted-foreground">{data.refreshed ? ` Saved ${when(data.refreshed)}.` : ""} <Info>Stock to move from a central location to a shop. A fill is a shop running short of something it sells. A clear sends stuck central stock to a shop that sells that product. Pieces only. Download the list and a person uploads it into GTech. This page does not create the transfer.</Info></p>
      {data.error ? (
        <Card className="mt-4">
          <CardContent>{data.error}</CardContent>
        </Card>
      ) : null}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Moves</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.moves)}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Pieces</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.pieces)}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Fill a short shop</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.fill)}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Clear stuck stock</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.clear)}</p></CardContent></Card>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Why" items={MERGE_KINDS.map((kind) => ({ href: mergeHref({ kind, from: data.from, to: data.to, q: data.q }), label: MERGE_KIND_LABEL[kind], current: data.kind === kind }))} />
        <NavMenu label="From" items={[{ href: mergeHref({ kind: data.kind, to: data.to, q: data.q }), label: "All locations", current: !data.from }, ...data.froms.map((place) => ({ href: mergeHref({ kind: data.kind, from: place.code, to: data.to, q: data.q }), label: place.name, current: data.from === place.code }))]} />
        <NavMenu label="To" items={[{ href: mergeHref({ kind: data.kind, from: data.from, q: data.q }), label: "All shops", current: !data.to }, ...data.tos.map((place) => ({ href: mergeHref({ kind: data.kind, from: data.from, to: place.code, q: data.q }), label: place.name, current: data.to === place.code }))]} />
        {data.rows.length ? <a href={csv} className="text-sm underline">Download this list</a> : null}
      </div>
      <form action="/warehouse/merges" className="mt-3 flex flex-wrap items-end gap-2">
        {data.kind !== "all" ? <input type="hidden" name="kind" value={data.kind} /> : null}
        {data.from ? <input type="hidden" name="from" value={data.from} /> : null}
        {data.to ? <input type="hidden" name="to" value={data.to} /> : null}
        <Label className="leading-normal font-normal">Search <Input name="q" defaultValue={data.q} placeholder="Design, barcode, shop" className="w-auto" /></Label>
        <Button type="submit" variant="outline">Search</Button>
      </form>
      <p className="mt-3 text-sm text-muted-foreground">{num.format(rows.total)} in this view · {num.format(data.rows.reduce((sum, row) => sum + row.units, 0))} pieces.</p>
      <Card className="mt-3 py-0"><CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Design</TableHead>
              <TableHead>From</TableHead>
              <TableHead className="text-right">There</TableHead>
              <TableHead className="text-right">30 days</TableHead>
              <TableHead>To</TableHead>
              <TableHead className="text-right">There</TableHead>
              <TableHead className="text-right">30 days</TableHead>
              <TableHead className="text-right">Move</TableHead>
              <TableHead>Why</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row, index) => (
              <TableRow key={`${row.barcode}-${row.fromCode}-${row.toCode}-${index}`}>
                <TableCell>
                  <span className="font-medium">{row.design || "—"}</span>
                  <span className="block text-muted-foreground">{row.category}{row.barcode ? ` · ${row.barcode}` : ""}</span>
                </TableCell>
                <TableCell>{row.from}{row.warehouse ? <span className="block text-muted-foreground">Central</span> : null}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.fromStock)}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{num.format(row.fromSold)}</TableCell>
                <TableCell>{row.to}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.toStock)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.toSold)}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{num.format(row.units)}</TableCell>
                <TableCell>{row.kind === "replenish" ? "Fill a short shop" : row.kind === "destock" ? "Clear stuck stock" : "—"}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? (
              <TableRow>
                <TableCell colSpan={9} className="text-muted-foreground">No moves in this view.</TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </CardContent></Card>
      <Pager {...rows} href={(n) => pageHref("/warehouse/merges", query, n)} />
    </Shell>
  );
}
