import { AIR_FLAGS, AIR_FLAG_LABEL } from "@/lib/constants";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { airHref, getWarehouseAir } from "@/lib/live/warehouse-air";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");

function when(stamp: string) {
  const day = stamp.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function tone(flag: string) {
  if (flag === "stuck") return "text-red-700";
  if (flag === "watch") return "text-amber-700";
  return "text-muted-foreground";
}

export default async function WarehouseAirPage({
  searchParams,
}: {
  searchParams: Promise<{ flag?: string; from?: string; to?: string; q?: string; page?: string }>;
}) {
  const email = await requireModule("warehouse");
  const raw = await searchParams;
  const data = await getWarehouseAir(raw);
  const rows = slicePage(data.rows, readPage(raw.page));
  const query = { flag: data.flag === "all" ? undefined : data.flag, from: data.from || undefined, to: data.to || undefined, q: data.q || undefined };

  return (
    <Shell title="STIs in the air" email={email}>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`Transfers issued in the last ${num.format(data.lookback)} days and not marked received. The sender’s count has already dropped. The receiver still shows the old quantity until someone receives the transfer in GTech. Oldest first. In transit is 3 days or less, watch is 4 to 14, and stuck is 15 or more. Pieces only.${data.refreshed ? ` Saved ${when(data.refreshed)}. Age is counted to today.` : ""}`}
      />
      {data.error ? (
        <Card className="mt-4">
          <CardContent>{data.error}</CardContent>
        </Card>
      ) : null}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">In the air</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.count)}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Stuck</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.stuck)}</p><p className="mt-1 text-xs text-muted-foreground">Rs {num.format(data.stuckCost)} at cost</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Pieces</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.pieces)}</p><p className="mt-1 text-xs text-muted-foreground">Rs {num.format(data.cost)} at cost</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Oldest</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.oldest)}<span className="ml-1 text-base font-normal text-muted-foreground">days</span></p></CardContent></Card>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Flag" items={AIR_FLAGS.map((flag) => ({ href: airHref({ flag, from: data.from, to: data.to, q: data.q }), label: AIR_FLAG_LABEL[flag], current: data.flag === flag }))} />
        <NavMenu label="From" items={[{ href: airHref({ flag: data.flag, to: data.to, q: data.q }), label: "All locations", current: !data.from }, ...data.froms.map((place) => ({ href: airHref({ flag: data.flag, from: place.code, to: data.to, q: data.q }), label: place.name, current: data.from === place.code }))]} />
        <NavMenu label="To" items={[{ href: airHref({ flag: data.flag, from: data.from, q: data.q }), label: "All locations", current: !data.to }, ...data.tos.map((place) => ({ href: airHref({ flag: data.flag, from: data.from, to: place.code, q: data.q }), label: place.name, current: data.to === place.code }))]} />
      </div>
      <form action="/warehouse/air" className="mt-3 flex flex-wrap items-end gap-2">
        {data.flag !== "all" ? <input type="hidden" name="flag" value={data.flag} /> : null}
        {data.from ? <input type="hidden" name="from" value={data.from} /> : null}
        {data.to ? <input type="hidden" name="to" value={data.to} /> : null}
        <Label className="leading-normal font-normal">Search <Input name="q" defaultValue={data.q} placeholder="Issue number or location" className="w-auto" /></Label>
        <Button type="submit" variant="outline">Search</Button>
      </form>
      <p className="mt-3 text-sm text-muted-foreground">{num.format(rows.total)} in this view · {num.format(data.rows.reduce((sum, row) => sum + row.units, 0))} pieces. Watch {num.format(data.watch)}, in transit {num.format(data.transit)}.</p>
      <Card className="mt-3 py-0"><CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Issue</TableHead>
              <TableHead>Issued</TableHead>
              <TableHead className="text-right">Age</TableHead>
              <TableHead>From</TableHead>
              <TableHead>To</TableHead>
              <TableHead className="text-right">Pieces</TableHead>
              <TableHead className="text-right">At cost (Rs)</TableHead>
              <TableHead>Flag</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.issue}>
                <TableCell className="font-medium">{row.issue}</TableCell>
                <TableCell>{when(row.date)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.age)}</TableCell>
                <TableCell>{row.from}</TableCell>
                <TableCell>
                  {row.to}
                  {row.note ? <span className="block text-muted-foreground">{row.note}</span> : null}
                </TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.units)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.cost ? num.format(row.cost) : "—"}</TableCell>
                <TableCell className={tone(row.flag)}>{row.flag === "stuck" ? "Stuck" : row.flag === "watch" ? "Watch" : "In transit"}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? (
              <TableRow>
                <TableCell colSpan={7} className="text-muted-foreground">Nothing in this view.</TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </CardContent></Card>
      <Pager {...rows} href={(n) => pageHref("/warehouse/air", query, n)} />
    </Shell>
  );
}
