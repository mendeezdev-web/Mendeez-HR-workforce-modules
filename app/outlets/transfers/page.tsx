import { DIR_LABEL, SHOPS, TRANSFER_DIRS, TRANSFER_PERIODS, TRANSFER_PERIOD_LABEL } from "@/lib/constants";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { getOutletTransfers, transferHref } from "@/lib/live/outlet-transfers";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");

function when(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day || "—";
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function savedLabel(stamp: string) {
  const day = stamp.slice(0, 10);
  if (!day) return "";
  const label = new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const time = stamp.slice(11, 16);
  return time ? `${label} ${time}` : label;
}

function flagLabel(flag: string) {
  if (flag === "stuck") return "Stuck";
  if (flag === "watch") return "Watch";
  return "In transit";
}

export default async function OutletTransfersPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; dir?: string; period?: string; page?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const data = await getOutletTransfers(shop.code, raw);
  const closed = slicePage(data.closed, readPage(raw.page));
  const query = { shop: shop.code, dir: data.dir === "both" ? undefined : data.dir, period: data.period === "this" ? undefined : data.period };
  const diff = data.received - data.issued;

  return (
    <Shell title="Transfers" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/transfers?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : null}
      </div>
      <ReadMore
        text={`${shop.name}. Stock that has been issued and not received yet, then the transfers that have already been received. Pieces only. Coming in should be received in GTech. Sent out should be confirmed with the other location. Stuck means 15 days or more. Watch means 4 to 14 days.${data.airSaved ? ` In transit as of ${savedLabel(data.airSaved)}.` : ""}${data.closedSaved ? ` Closed transfers as of ${savedLabel(data.closedSaved)}, the last ${data.lookback} days.` : ""}`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
      {data.error ? <ReadMore text={data.error} lines={2} className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10" /> : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Direction" items={TRANSFER_DIRS.map((dir) => ({ href: transferHref(shop.code, { dir, period: data.period }), label: DIR_LABEL[dir], current: data.dir === dir }))} />
      </div>

      <h2 className="mt-6 text-base font-medium">In transit</h2>
      <p className="mt-1 text-sm text-muted-foreground">{data.air.length} transfers · {num.format(data.airPieces)} pieces · {data.stuck} stuck · {data.watch} to watch.</p>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {data.air.map((row) => (
          <div key={row.issue + row.dir} className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-medium">{row.issue} · {num.format(row.units)} pieces</p>
                <p className="text-sm text-muted-foreground">{row.dir === "in" ? `From ${row.from}` : `To ${row.to}`} · issued {when(row.date)}</p>
              </div>
              <p className={`text-right text-sm font-medium ${row.flag === "stuck" ? "text-red-700" : row.flag === "watch" ? "text-amber-700" : "text-muted-foreground"}`}>{row.age} days<br />{flagLabel(row.flag)}</p>
            </div>
          </div>
        ))}
        {!data.air.length ? <p className="rounded-xl bg-card p-4 text-sm text-muted-foreground ring-1 ring-foreground/10">Nothing is in transit for this shop in this direction.</p> : null}
      </div>

      <h2 className="mt-8 text-base font-medium">Closed</h2>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <NavMenu label="Period" items={TRANSFER_PERIODS.map((period) => ({ href: transferHref(shop.code, { dir: data.dir, period }), label: TRANSFER_PERIOD_LABEL[period], current: data.period === period }))} />
      </div>
      <ReadMore text={`${when(data.from)} – ${when(data.to)}. Received minus issued is the difference. A short delivery should be raised with the sender.`} lines={2} className="mt-3 text-sm text-muted-foreground" />
      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Closed</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.closed.length)}</p></div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Issued</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.issued)}</p></div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Received</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.received)}</p></div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Difference</p><p className={`mt-1 text-2xl font-semibold tabular-nums ${diff < 0 ? "text-red-700" : ""}`}>{diff > 0 ? "+" : ""}{num.format(diff)}</p><p className="mt-1 text-sm text-muted-foreground">{data.short} short · {data.over} over · {data.avgDays} days average</p></div>
      </div>

      <div className="mt-4 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Transfer</TableHead>
              <TableHead>From</TableHead>
              <TableHead>To</TableHead>
              <TableHead className="text-right">Issued</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead className="text-right">Difference</TableHead>
              <TableHead>Receipt</TableHead>
              <TableHead className="text-right">Days</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {closed.rows.map((row) => {
              const odd = row.lines.filter((line) => line.got !== line.sent);
              const shown = row.lines.length <= 8 ? row.lines : odd;
              return (
                <TableRow key={row.issue}>
                  <TableCell>
                    <span className="font-medium">{row.issue}</span>
                    <span className="block text-muted-foreground">Issued {when(row.issueDate)} · received {when(row.receivedOn)}</span>
                    {row.diff < 0 ? <span className="text-red-700">Short {num.format(-row.diff)}</span> : row.diff > 0 ? <span className="text-amber-700">Over {num.format(row.diff)}</span> : <span className="text-emerald-700">Complete</span>}
                    {shown.length ? <span className="mt-1 block text-xs text-muted-foreground">{shown.map((line) => `${line.name || line.design} ${line.size} ${line.sent}→${line.got}`).join(" · ")}{row.lines.length > shown.length ? ` · ${row.lines.length - shown.length} sizes matched` : ""}</span> : null}
                    {row.by || row.remarks ? <span className="mt-1 block text-xs text-muted-foreground">{row.by ? `Issued by ${row.by}` : ""}{row.by && row.remarks ? " · " : ""}{row.remarks}</span> : null}
                  </TableCell>
                  <TableCell>{row.from}</TableCell>
                  <TableCell>{row.to}</TableCell>
                  <TableCell className="text-right">{num.format(row.issued)}</TableCell>
                  <TableCell className="text-right">{num.format(row.received)}</TableCell>
                  <TableCell className={`text-right ${row.diff < 0 ? "text-red-700" : row.diff > 0 ? "text-amber-700" : ""}`}>{row.diff > 0 ? "+" : ""}{num.format(row.diff)}</TableCell>
                  <TableCell>{row.receipt || "—"}{row.receipts > 1 ? ` +${row.receipts - 1}` : ""}</TableCell>
                  <TableCell className="text-right">{row.days == null ? "—" : row.days}</TableCell>
                </TableRow>
              );
            })}
            {!closed.total ? <TableRow><TableCell colSpan={8} className="text-muted-foreground">No closed transfer in this period.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...closed} href={(n) => pageHref("/outlets/transfers", query, n)} />
    </Shell>
  );
}
