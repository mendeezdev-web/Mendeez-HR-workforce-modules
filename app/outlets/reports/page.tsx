import Link from "next/link";
import { Info } from "@/components/info";
import { OUTLET_VIEWS, OUTLET_VIEW_LABEL, REPORTS_SLOT, REPORT_CMPS, REPORT_PERIODS } from "@/lib/constants";
import type { OutletReportView, ReportCmp, ReportPeriod } from "@/lib/types";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { shopLock, requireModule } from "@/lib/access";
import { pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { CMP_LABEL, REPORT_PERIOD_LABEL, getOutletReport, outletReportHref } from "@/lib/live/outlet-reports";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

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

/** achievement as the old app coloured it: 100% or more green, under 85% red */
function ach(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  const tone = value >= 100 ? "font-medium text-emerald-700" : value >= 85 ? undefined : "font-medium text-red-700";
  return <span className={tone}>{value.toFixed(1)}%</span>;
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
  const view = (OUTLET_VIEWS as readonly string[]).includes(q.view) ? (q.view as OutletReportView) : "score";
  const cats = slicePage(data.categories, readPage(raw.page));
  const href = (next: { view?: OutletReportView; period?: ReportPeriod; cmp?: ReportCmp }) => outletReportHref({ ...q, shop: shop.code }, next);

  return (
    <Shell title="Shop reports" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        <NavMenu label="Report" items={OUTLET_VIEWS.map((id) => ({ href: href({ view: id }), label: OUTLET_VIEW_LABEL[id], current: id === view }))} />
        <NavMenu label="Period" items={REPORT_PERIODS.map((id) => ({ href: href({ period: id }), label: REPORT_PERIOD_LABEL[id], current: id === q.period }))} />
        <NavMenu label="Compare" items={REPORT_CMPS.map((id) => ({ href: href({ cmp: id }), label: CMP_LABEL[id], current: id === q.cmp }))} />
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/reports?shop=${item.code}${view === "score" ? "" : `&view=${view}`}`, label: item.name, current: item.code === shop.code }))} /> : null}
      </div>
      {q.period === "custom" ? (
        <form action="/outlets/reports" className="mt-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="shop" value={shop.code} />
          <input type="hidden" name="view" value={view} />
          <input type="hidden" name="cmp" value={q.cmp} />
          <input type="hidden" name="period" value="custom" />
          <Label className="leading-normal font-normal">From <Input type="date" name="from" defaultValue={q.from} className="w-auto" /></Label>
          <Label className="leading-normal font-normal">To <Input type="date" name="to" defaultValue={q.to} className="w-auto" /></Label>
          <Button type="submit" variant="outline">Apply</Button>
        </form>
      ) : null}
      <ReadMore
        text={`${shop.name}. ${q.label}: ${q.from === q.to ? q.from : `${q.from} to ${q.to}`}. Compared with ${q.cfrom === q.cto ? q.cfrom : `${q.cfrom} to ${q.cto}`} (${q.clabel}). Sales include GST and are net of returns. Gift-card bills are out. A return stays with the person who rang it. Paid pieces are lines over Rs 1. Free pieces are Rs 0 to Rs 1, and packaging is not a free piece.${q.beforeData ? " Sales before 15 May 2025 are not in this report, so the comparison is blank for those days." : ""}${data.saved ? ` Saved ${savedLabel(data.saved)}.` : ""}${data.manager ? ` Manager: ${data.manager}.` : ""}`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
      <p className="mt-2 text-sm"><Link href={`/outlets/bonus?shop=${shop.code}`} className="underline">Old bonus stock list</Link></p>
      {data.error ? <Card className="mt-4"><CardContent><ReadMore text={data.error} lines={2} /></CardContent></Card> : null}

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
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Tile label="Day target" value={money(data.hourly.dayTarget)} />
            <Tile label="Of day target" value={pct(data.hourly.ach)} tone={data.hourly.ach == null ? undefined : data.hourly.ach >= 100 ? "text-emerald-700" : data.hourly.ach < 85 ? "text-red-700" : undefined} />
            <Tile label="Still to sell" value={money(data.hourly.remaining)} />
          </div>
          <ReadMore
            text={`${savedLabel(data.hourly.date)}${data.hourly.today ? ", today so far" : ""}. Each slot’s target is the day target times this shop’s normal share of the day by that hour, from its last ${data.hourly.curveDays} same weekdays with sales${data.hourly.curveDays < 4 ? " (few past days, so read it with care)" : ""}. Close is the whole day target. Actual is the sales rung before that hour. In the slot is what was sold inside it. Difference is actual minus the target to that hour. A slot stays pending until the data has passed that hour (the data runs to the last bill rung at any shop${data.asOf ? `, now ${savedLabel(data.asOf)}` : ""}), so Close can show pending until the next morning. Of day target is the last slot reached against the day target.${data.hourly.single ? "" : " The hourly view shows one day: pick Today, Yesterday or one custom date. Showing today."} The hourly list is the last 70 days${data.asOf ? `, through ${savedLabel(data.asOf)}` : ""}.`}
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
                  <TableHead className="text-right">In the slot</TableHead>
                  <TableHead className="text-right">Difference</TableHead>
                  <TableHead className="text-right">Of day target</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.hourly.slots.map((slot) => (
                  <TableRow key={slot.slot}>
                    <TableCell>{REPORTS_SLOT[slot.slot] || slot.slot}</TableCell>
                    <TableCell className="text-right">{money(slot.target)}</TableCell>
                    <TableCell className="text-right">{slot.reached ? money(slot.actual) : <span className="text-muted-foreground">pending</span>}</TableCell>
                    <TableCell className="text-right">{slot.reached ? money(slot.gain) : "—"}</TableCell>
                    <TableCell className="text-right">{slot.diff == null ? "—" : <span className={slot.diff >= 0 ? "font-medium text-emerald-700" : "font-medium text-red-700"}>{slot.diff >= 0 ? "+" : ""}{money(slot.diff)}</span>}</TableCell>
                    <TableCell className="text-right">{slot.reached && data.hourly?.dayTarget ? ach((slot.actual / data.hourly.dayTarget) * 100) : "—"}</TableCell>
                  </TableRow>
                ))}
                {!data.hourly.slots.some((slot) => slot.actual) ? (
                  <TableRow><TableCell colSpan={6} className="text-muted-foreground">No hourly sales are saved for this day.</TableCell></TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}

      {data.day ? (
        <>
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead></TableHead>
                  <TableHead className="text-right">Compared</TableHead>
                  <TableHead className="text-right">This period</TableHead>
                  <TableHead className="text-right">Growth</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {([
                  ["Sales", data.day.now.sales, data.day.then.sales, money],
                  ["Bills", data.day.now.bills, data.day.then.bills, whole],
                  ["Paid pieces sold", data.day.now.paid, data.day.then.paid, whole],
                  ["Free pieces", data.day.now.free, data.day.then.free, whole],
                  ["Average bill (sales ÷ bills)", data.day.now.atv, data.day.then.atv, money],
                  ["Paid pieces per bill", data.day.now.upt, data.day.then.upt, dec],
                  ["Pieces per bill with free pieces", data.day.now.uptFree, data.day.then.uptFree, dec],
                ] as const).map(([label, now, then, fmt]) => (
                  <TableRow key={label}>
                    <TableCell>{label}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{fmt(then)}</TableCell>
                    <TableCell className="text-right">{fmt(now)}</TableCell>
                    <TableCell className="text-right">{now == null || then == null ? "—" : growth(now, then)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ReadMore
            text={`Compared is ${q.cfrom === q.cto ? q.cfrom : `${q.cfrom} to ${q.cto}`} (${q.clabel}). Pieces per bill is shown both ways: paid pieces only, and with the free Buy-2-Get-1 pieces added. Paper bags and hangers are never counted.${q.cmp === "lym" ? " Full month last year is a whole month against the days so far, so read it as the size of last year’s month, not as growth." : ""}${q.to === q.today ? " Today is still trading, so it is part of a day against a full day." : ""}`}
            lines={2}
            className="mt-2 text-sm text-muted-foreground"
          />
        </>
      ) : null}

      {view === "cat" ? (
        <>
          <p className="mt-3 text-sm text-muted-foreground"><Info label="How this works">Pieces are paid pieces. Sales are net of returns and include GST. Sorted by sales in this period. The total is every category, on all pages.</Info></p>
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Category</TableHead>
                  <TableHead>Group</TableHead>
                  <TableHead className="text-right">Pieces then</TableHead>
                  <TableHead className="text-right">Pieces</TableHead>
                  <TableHead className="text-right">Sales then</TableHead>
                  <TableHead className="text-right">Sales</TableHead>
                  <TableHead className="text-right">Pieces difference</TableHead>
                  <TableHead className="text-right">Sales difference</TableHead>
                  <TableHead className="text-right">Pieces growth</TableHead>
                  <TableHead className="text-right">Sales growth</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cats.rows.map((row) => (
                  <CatLine key={row.cat} label={row.cat} group={row.group} row={row} />
                ))}
                {data.catTotal && cats.total ? <CatLine label="Total" group="" row={data.catTotal} bold /> : null}
                {!cats.total ? <TableRow><TableCell colSpan={10} className="text-muted-foreground">No category sales in this period.</TableCell></TableRow> : null}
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
            text={`${data.targets.year}. The month-to-date target is the month target times the share of the month that is complete, weighted by this shop’s normal weekday sales. Per day needed is what is left divided by the days left, including today. Per day so far is sales divided by the days with sales. Targets start in June 2026.`}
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
                  <TableHead className="text-right">Per day so far</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.targets.rows.map((row) => (
                  <TableRow key={row.label}>
                    <TableCell>{row.label}{row.detail ? <span className="block text-muted-foreground">{savedLabel(row.detail)}</span> : null}</TableCell>
                    <TableCell className="text-right">{money(row.target)}</TableCell>
                    <TableCell className="text-right">{money(row.mtd)}</TableCell>
                    <TableCell className="text-right">{row.future ? "—" : money(row.sales)}</TableCell>
                    <TableCell className="text-right">{ach(row.ach)}</TableCell>
                    <TableCell className="text-right">{ach(row.mtdAch)}</TableCell>
                    <TableCell className="text-right">{money(row.remaining)}</TableCell>
                    <TableCell className="text-right">{money(row.perDayRequired)}</TableCell>
                    <TableCell className="text-right">{money(row.perDayGoing)}</TableCell>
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

function Tile({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone || ""}`}>{value}</p>
      </CardContent>
    </Card>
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
              <TableHead className="text-right">Paid pieces per bill</TableHead>
              <TableHead className="text-right">Average paid piece</TableHead>
              <TableHead className="text-right">Staff</TableHead>
              <TableHead className="text-right">Per day</TableHead>
              <TableHead className="text-right">Per staff per day</TableHead>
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
                <TableCell className="text-right">{dec(row.upt)}</TableCell>
                <TableCell className="text-right">{money(row.asp)}</TableCell>
                <TableCell className="text-right">{row.staff == null ? "—" : whole(row.staff)}{row.flagged ? "*" : ""}</TableCell>
                <TableCell className="text-right">{money(row.perDay)}</TableCell>
                <TableCell className="text-right">{money(row.perStaff)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ReadMore
        text={`Paid pieces per bill and the average paid piece use paid pieces only. Buy-2-Get-1 free pieces and Rs 1 gifts are counted apart. Per day and per staff per day use the days with sales.${flagged ? " A star means that month has no roster, so staff is the people who made a sale." : ""}`}
        lines={2}
        className="mt-2 text-sm text-muted-foreground"
      />
    </>
  );
}

function signed(value: number, format: (value: number | null) => string) {
  return (value > 0 ? "+" : "") + format(value);
}

function CatLine({ label, group, row, bold = false }: { label: string; group: string; row: { nowQty: number; nowSales: number; thenQty: number; thenSales: number }; bold?: boolean }) {
  return (
    <TableRow className={bold ? "font-semibold" : undefined}>
      <TableCell>{label}</TableCell>
      <TableCell className="font-normal text-muted-foreground">{group}</TableCell>
      <TableCell className="text-right">{whole(row.thenQty)}</TableCell>
      <TableCell className="text-right">{whole(row.nowQty)}</TableCell>
      <TableCell className="text-right">{money(row.thenSales)}</TableCell>
      <TableCell className="text-right">{money(row.nowSales)}</TableCell>
      <TableCell className="text-right">{signed(row.nowQty - row.thenQty, whole)}</TableCell>
      <TableCell className="text-right">{signed(row.nowSales - row.thenSales, money)}</TableCell>
      <TableCell className="text-right">{growth(row.nowQty, row.thenQty)}</TableCell>
      <TableCell className="text-right">{growth(row.nowSales, row.thenSales)}</TableCell>
    </TableRow>
  );
}
