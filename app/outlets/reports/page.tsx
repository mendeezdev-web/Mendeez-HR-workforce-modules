import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { shopLock, requireModule } from "@/lib/access";
import { pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { CMP_LABEL, OUTLET_VIEWS, OUTLET_VIEW_LABEL, PERIOD_LABEL, getOutletReport, outletReportHref, type OutletView } from "@/lib/live/outlet-reports";
import { REPORT_CMPS, REPORT_PERIODS, type ReportCmp, type ReportPeriod } from "@/lib/live/retail-reports";
import { SHOPS, shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

const SLOT: Record<number, string> = { 14: "2 PM", 16: "4 PM", 18: "6 PM", 20: "8 PM", 24: "Close" };
const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return "Rs " + pkr.format(Math.round(value));
}

function whole(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return num.format(Math.round(value));
}

function dec(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toFixed(2);
}

function pct(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toFixed(1) + "%";
}

function savedLabel(stamp: string) {
  const day = stamp.slice(0, 10);
  if (!day) return stamp;
  const label = new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const time = stamp.slice(11, 16);
  return time ? `${label} ${time}` : label;
}

function growth(now: number, then: number) {
  if (!then) return "—";
  const change = ((now - then) / Math.abs(then)) * 100;
  const up = change >= 0;
  return <span className={up ? "font-medium text-emerald-700" : "font-medium text-red-700"}>{up ? "+" : ""}{change.toFixed(1)}%</span>;
}

export default async function OutletReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; period?: string; cmp?: string; shop?: string; from?: string; to?: string; page?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const data = await getOutletReport(shop.code, raw);
  const q = data.query;
  const view = (OUTLET_VIEWS as readonly string[]).includes(q.view) ? (q.view as OutletView) : "score";
  const cats = slicePage(data.categories, readPage(raw.page));
  const href = (next: { view?: OutletView; period?: ReportPeriod; cmp?: ReportCmp }) => outletReportHref({ ...q, shop: shop.code }, next);

  return (
    <Shell title="Shop reports" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        <NavMenu label="Report" items={OUTLET_VIEWS.map((id) => ({ href: href({ view: id }), label: OUTLET_VIEW_LABEL[id], current: id === view }))} />
        <NavMenu label="Period" items={REPORT_PERIODS.map((id) => ({ href: href({ period: id }), label: PERIOD_LABEL[id], current: id === q.period }))} />
        <NavMenu label="Compare" items={REPORT_CMPS.map((id) => ({ href: href({ cmp: id }), label: CMP_LABEL[id], current: id === q.cmp }))} />
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/reports?shop=${item.code}${view === "score" ? "" : `&view=${view}`}`, label: item.name, current: item.code === shop.code }))} /> : null}
      </div>
      {q.period === "custom" ? (
        <form action="/outlets/reports" className="mt-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="shop" value={shop.code} />
          <input type="hidden" name="view" value={view} />
          <input type="hidden" name="cmp" value={q.cmp} />
          <input type="hidden" name="period" value="custom" />
          <label className="text-sm">From <input type="date" name="from" defaultValue={q.from} className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
          <label className="text-sm">To <input type="date" name="to" defaultValue={q.to} className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
          <Button type="submit" variant="outline">Apply</Button>
        </form>
      ) : null}
      <ReadMore
        text={`${shop.name}. ${q.label}: ${q.from === q.to ? q.from : `${q.from} to ${q.to}`}. Compared with ${q.cfrom === q.cto ? q.cfrom : `${q.cfrom} to ${q.cto}`} (${q.clabel}). Sales include GST and are net of returns. Gift-card bills are out. A return stays with the person who rang it. Paid pieces are lines over Rs 1. Free pieces are Rs 0 to Rs 1, and packaging is not a free piece.${q.beforeData ? " Sales before 15 May 2025 are not in this report, so the comparison is blank for those days." : ""}${data.saved ? ` Saved ${savedLabel(data.saved)}.` : ""}${data.manager ? ` Manager: ${data.manager}.` : ""}`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
      {data.error ? <ReadMore text={data.error} lines={2} className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10" /> : null}

      {data.score ? (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Tile label="Sales" value={money(data.score.sales)} />
            <Tile label="Target for these days" value={data.score.target ? money(data.score.target) : "—"} />
            <Tile label="Of that target" value={pct(data.score.ach)} />
            <Tile label="Over or short" value={data.score.variance == null ? "—" : money(data.score.variance)} />
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            {whole(data.score.bills)} bills · average bill {money(data.score.atv)} · {dec(data.score.upt)} paid pieces per bill · average paid piece {money(data.score.asp)} · {whole(data.score.paid)} paid and {whole(data.score.free)} free pieces · discount {pct(data.score.discountPct)} of the price before discount.
            {" "}Compared sales {money(data.score.compared)} ({growth(data.score.sales, data.score.compared)}).
            {data.score.covered < data.score.days ? ` The target covers ${data.score.covered} of ${data.score.days} days.` : ""}
            {" "}The target for these days is the month target times this shop’s normal share of the week.
          </p>
        </>
      ) : null}

      {data.hourly ? (
        <>
          <ReadMore
            text={`${savedLabel(data.hourly.date)}. Each slot is the sales rung up to that hour. The slot target is the day’s target times this shop’s usual share of the day by then, from the last ${data.hourly.curveDays} same weekdays. The hourly list is the last 70 days${data.asOf ? `, through ${savedLabel(data.asOf)}` : ""}.`}
            lines={3}
            className="mt-3 text-sm text-muted-foreground"
          />
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Slot</TableHead>
                  <TableHead className="text-right">Target</TableHead>
                  <TableHead className="text-right">Actual</TableHead>
                  <TableHead className="text-right">Difference</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.hourly.slots.map((slot) => (
                  <TableRow key={slot.slot}>
                    <TableCell>{SLOT[slot.slot] || slot.slot}</TableCell>
                    <TableCell className="text-right">{money(slot.target)}</TableCell>
                    <TableCell className="text-right">{money(slot.actual)}</TableCell>
                    <TableCell className="text-right">{slot.diff == null ? "—" : money(slot.diff)}</TableCell>
                  </TableRow>
                ))}
                {!data.hourly.slots.some((slot) => slot.actual) ? (
                  <TableRow><TableCell colSpan={4} className="text-muted-foreground">No hourly sales are saved for this day.</TableCell></TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}

      {data.day ? (
        <div className="mt-3 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead></TableHead>
                <TableHead className="text-right">Sales</TableHead>
                <TableHead className="text-right">Bills</TableHead>
                <TableHead className="text-right">Paid pieces</TableHead>
                <TableHead className="text-right">Free pieces</TableHead>
                <TableHead className="text-right">Average bill</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell>This period</TableCell>
                <TableCell className="text-right">{money(data.day.now.s)}</TableCell>
                <TableCell className="text-right">{whole(data.day.now.b)}</TableCell>
                <TableCell className="text-right">{whole(data.day.now.pu)}</TableCell>
                <TableCell className="text-right">{whole(data.day.now.fu)}</TableCell>
                <TableCell className="text-right">{money(data.day.now.b ? data.day.now.s / data.day.now.b : null)}</TableCell>
              </TableRow>
              <TableRow>
                <TableCell>Comparison</TableCell>
                <TableCell className="text-right">{money(data.day.then.s)}</TableCell>
                <TableCell className="text-right">{whole(data.day.then.b)}</TableCell>
                <TableCell className="text-right">{whole(data.day.then.pu)}</TableCell>
                <TableCell className="text-right">{whole(data.day.then.fu)}</TableCell>
                <TableCell className="text-right">{money(data.day.then.b ? data.day.then.s / data.day.then.b : null)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      ) : null}

      {view === "cat" ? (
        <>
          <p className="mt-3 text-sm text-muted-foreground">Pieces are paid pieces. Sorted by sales in this period.</p>
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Pieces then</TableHead>
                  <TableHead className="text-right">Pieces</TableHead>
                  <TableHead className="text-right">Sales then</TableHead>
                  <TableHead className="text-right">Sales</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cats.rows.map((row) => (
                  <TableRow key={row.cat}>
                    <TableCell>{row.cat}{row.group ? <span className="block text-muted-foreground">{row.group}</span> : null}</TableCell>
                    <TableCell className="text-right">{whole(row.thenQty)}</TableCell>
                    <TableCell className="text-right">{whole(row.nowQty)}</TableCell>
                    <TableCell className="text-right">{money(row.thenSales)}</TableCell>
                    <TableCell className="text-right">{money(row.nowSales)}</TableCell>
                  </TableRow>
                ))}
                {!cats.total ? <TableRow><TableCell colSpan={5} className="text-muted-foreground">No category sales in this period.</TableCell></TableRow> : null}
              </TableBody>
            </Table>
          </div>
          <Pager {...cats} href={(n) => pageHref("/outlets/reports", { shop: shop.code, view: "cat", period: q.period === "mtd" ? undefined : q.period, cmp: q.cmp === "wday" ? undefined : q.cmp, from: q.period === "custom" ? q.from : undefined, to: q.period === "custom" ? q.to : undefined }, n)} />
        </>
      ) : null}

      {data.weeks ? (
        <>
          <p className="mt-3 text-sm text-muted-foreground">{data.weeks.month}{data.weeks.through ? `, through ${savedLabel(data.weeks.through)}` : ""}. A full day only, so today is not in the current week.</p>
          <KpiTable rows={data.weeks.rows} flagged={data.weeks.flagged} />
        </>
      ) : null}
      {data.months ? (
        <>
          <p className="mt-3 text-sm text-muted-foreground">{data.months.year}. The current month stops at yesterday.</p>
          <KpiTable rows={data.months.rows} flagged={data.months.flagged} />
        </>
      ) : null}
      {data.targets ? (
        <>
          <ReadMore
            text={`${data.targets.year}. The month-to-date target is the month target times the share of the month that is complete, weighted by this shop’s normal weekday sales. Per day required is what is left divided by the days left, including today. Targets start in June 2026.`}
            lines={3}
            className="mt-3 text-sm text-muted-foreground"
          />
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Month</TableHead>
                  <TableHead className="text-right">Target</TableHead>
                  <TableHead className="text-right">To date</TableHead>
                  <TableHead className="text-right">Sales</TableHead>
                  <TableHead className="text-right">Of month</TableHead>
                  <TableHead className="text-right">Of the days so far</TableHead>
                  <TableHead className="text-right">Still to sell</TableHead>
                  <TableHead className="text-right">Per day needed</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.targets.rows.map((row) => (
                  <TableRow key={row.label}>
                    <TableCell>{row.label}{row.detail ? <span className="block text-muted-foreground">{savedLabel(row.detail)}</span> : null}</TableCell>
                    <TableCell className="text-right">{money(row.target)}</TableCell>
                    <TableCell className="text-right">{money(row.mtd)}</TableCell>
                    <TableCell className="text-right">{row.future ? "—" : money(row.sales)}</TableCell>
                    <TableCell className="text-right">{pct(row.ach)}</TableCell>
                    <TableCell className="text-right">{pct(row.mtdAch)}</TableCell>
                    <TableCell className="text-right">{money(row.remaining)}</TableCell>
                    <TableCell className="text-right">{money(row.perDayRequired)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}
    </Shell>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function KpiTable({ rows, flagged }: { rows: NonNullable<NonNullable<Awaited<ReturnType<typeof getOutletReport>>["weeks"]>>["rows"]; flagged: boolean }) {
  return (
    <>
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead></TableHead>
              <TableHead className="text-right">Sales</TableHead>
              <TableHead className="text-right">Bills</TableHead>
              <TableHead className="text-right">Paid</TableHead>
              <TableHead className="text-right">Free</TableHead>
              <TableHead className="text-right">Per bill</TableHead>
              <TableHead className="text-right">Per day</TableHead>
              <TableHead className="text-right">Staff</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.label}>
                <TableCell>{row.label}{row.detail ? <span className="block text-muted-foreground">{row.detail}</span> : null}{row.empty ? <span className="block text-muted-foreground">{row.empty}</span> : null}</TableCell>
                <TableCell className="text-right">{row.empty ? "—" : money(row.sales)}</TableCell>
                <TableCell className="text-right">{row.empty ? "—" : whole(row.bills)}</TableCell>
                <TableCell className="text-right">{row.empty ? "—" : whole(row.paid)}</TableCell>
                <TableCell className="text-right">{row.empty ? "—" : whole(row.free)}</TableCell>
                <TableCell className="text-right">{money(row.atv)}</TableCell>
                <TableCell className="text-right">{money(row.perDay)}</TableCell>
                <TableCell className="text-right">{row.staff == null ? "—" : whole(row.staff)}{row.flagged ? "*" : ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {flagged ? <ReadMore text="A star means that month has no roster, so staff is the people who made a sale." lines={2} className="mt-2 text-sm text-muted-foreground" /> : null}
    </>
  );
}
