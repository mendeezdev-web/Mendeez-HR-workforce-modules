import { CMP_LABEL, REPORT_CMPS, REPORT_PERIODS, REPORT_PERIOD_LABEL, REPORT_VIEWS, SHOPS, SLOT_LABEL, VIEW_LABEL } from "@/lib/constants";
import type { CatRow, DayMetrics, DayShop, HourlyRow, KpiRow, ReportCmp, ReportPeriod, ReportView, RetailReportsQuery, ScoreRow, SpaceRow, TargetRow } from "@/lib/types";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConfigured } from "@/lib/api/gtech";
import { getRetailReport, readReportQuery } from "@/lib/live/retail-reports";
import { readTerritories } from "@/lib/live/targets-config";
import { scopedCodes } from "@/lib/access-shops";
import { requireModule } from "@/lib/access";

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

function pct(value: number | null, digits = 1) {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toFixed(digits) + "%";
}

function link(q: RetailReportsQuery, next: { view?: ReportView; period?: ReportPeriod; cmp?: ReportCmp; region?: string; shop?: string }) {
  const view = next.view || q.view;
  const period = next.period || q.period;
  const cmp = next.cmp || q.cmp;
  const region = next.region ?? q.region;
  const shop = next.shop ?? q.shop;
  const params = new URLSearchParams();
  if (view !== "score") params.set("view", view);
  if (period !== "mtd") params.set("period", period);
  if (cmp !== "wday") params.set("cmp", cmp);
  if (region) params.set("region", region);
  if (shop) params.set("shop", shop);
  if (period === "custom") {
    params.set("period", "custom");
    params.set("from", q.from);
    params.set("to", q.to);
  }
  const text = params.toString();
  return text ? `/retail/reports?${text}` : "/retail/reports";
}

function keep(q: RetailReportsQuery) {
  return {
    view: q.view === "score" ? undefined : q.view,
    period: q.period === "mtd" ? undefined : q.period,
    cmp: q.cmp === "wday" ? undefined : q.cmp,
    region: q.region || undefined,
    shop: q.shop || undefined,
    from: q.period === "custom" ? q.from : undefined,
    to: q.period === "custom" ? q.to : undefined,
  };
}

function achClass(value: number | null) {
  if (value == null) return "text-right text-muted-foreground";
  if (value >= 100) return "text-right font-medium text-emerald-700";
  if (value >= 85) return "text-right";
  return "text-right font-medium text-red-700";
}

function Growth({ now, then }: { now: number | null; then: number | null }) {
  if (now == null || then == null || !then) return <TableCell className="text-right text-muted-foreground">—</TableCell>;
  const value = ((now - then) / Math.abs(then)) * 100;
  const up = value >= 0;
  return <TableCell className={`text-right font-medium ${up ? "text-emerald-700" : "text-red-700"}`}>{up ? "+" : ""}{value.toFixed(1)}%</TableCell>;
}

function Trio({ now, then, text }: { now: number | null; then: number | null; text: (value: number | null) => string }) {
  return (
    <>
      <TableCell className="text-right text-muted-foreground">{text(then)}</TableCell>
      <TableCell className="text-right">{text(now)}</TableCell>
      <Growth now={now} then={then} />
    </>
  );
}

export default async function RetailReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; period?: string; cmp?: string; region?: string; shop?: string; from?: string; to?: string; page?: string }>;
}) {
  const email = await requireModule("retail");
  const raw = await searchParams;
  // sales figures: a regional manager sees both territories (South and Central), as in the old app
  const within = await scopedCodes(email, true);
  const territories = await readTerritories().catch(() => null);
  // Each region holds only the shops this person may see, so picking one can narrow the report but never widen it.
  const regions = Object.entries(territories ?? {})
    .map(([key, area]) => ({ key, label: area.label || key, codes: SHOPS.map((shop) => shop.code).filter((code) => area.shops?.includes(code) && (!within || within.includes(code))) }))
    .filter((area) => area.codes.length);
  const region = regions.find((area) => area.key === raw.region);
  const q: RetailReportsQuery = { ...readReportQuery(raw, region?.codes ?? within ?? null), region: region?.key ?? "" };
  let error = "";
  let data: Awaited<ReturnType<typeof getRetailReport>> | null = null;
  if (!dbConfigured()) error = "The database login is not set.";
  else {
    try {
      data = await getRetailReport(q);
    } catch (e) {
      error = e instanceof Error && e.message === "missing-db-env" ? "The database login is not set." : "GTech did not answer.";
    }
  }
  const cats = data && "category" in data ? slicePage(data.category.rows, readPage(raw.page)) : null;

  return (
    <Shell title="Retail reports" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        <NavMenu label="Report" items={REPORT_VIEWS.map((id) => ({ href: link(q, { view: id }), label: VIEW_LABEL[id], current: id === q.view }))} />
        <NavMenu label="Period" items={REPORT_PERIODS.map((id) => ({ href: link(q, { period: id }), label: REPORT_PERIOD_LABEL[id], current: id === q.period }))} />
        <NavMenu label="Compare" items={REPORT_CMPS.map((id) => ({ href: link(q, { cmp: id }), label: CMP_LABEL[id], current: id === q.cmp }))} />
        {regions.length > 1 ? (
          <NavMenu
            label="Region"
            items={[
              { href: link(q, { region: "", shop: "" }), label: "All regions", current: !region },
              ...regions.map((area) => ({ href: link(q, { region: area.key, shop: "" }), label: area.label, current: area.key === q.region })),
            ]}
          />
        ) : null}
        <NavMenu
          label="Shop"
          items={[
            { href: link(q, { shop: "" }), label: "All shops", current: !q.shop },
            ...SHOPS.filter((shop) => !q.within || q.within.includes(shop.code)).map((shop) => ({ href: link(q, { shop: shop.code }), label: shop.name, current: q.shop === shop.code })),
          ]}
        />
      </div>
      {q.period === "custom" ? (
        <form action="/retail/reports" className="mt-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="view" value={q.view} />
          <input type="hidden" name="cmp" value={q.cmp} />
          <input type="hidden" name="period" value="custom" />
          {q.region ? <input type="hidden" name="region" value={q.region} /> : null}
          {q.shop ? <input type="hidden" name="shop" value={q.shop} /> : null}
          <Label className="leading-normal font-normal">
            From <Input type="date" name="from" defaultValue={q.from} className="w-auto" />
          </Label>
          <Label className="leading-normal font-normal">
            To <Input type="date" name="to" defaultValue={q.to} className="w-auto" />
          </Label>
          <Button type="submit" variant="outline">
            Apply
          </Button>
        </form>
      ) : null}
      <ReadMore
        text={`${q.label}: ${q.from === q.to ? q.from : `${q.from} to ${q.to}`}. Compared with ${q.cfrom === q.cto ? q.cfrom : `${q.cfrom} to ${q.cto}`} (${q.clabel}). Sales include GST. GiftKarte is out.${q.beforeData ? " Sales before 15 May 2025 are not in this report, so the comparison is blank for those days." : ""}`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
      {error ? (
        <Card className="mt-4">
          <CardContent>{error}</CardContent>
        </Card>
      ) : null}
      {data && "score" in data ? <Score data={data.score} many={data.score.many} period={q.period} clabel={q.clabel} /> : null}
      {data && "hourly" in data ? <Hourly hourly={data.hourly} /> : null}
      {data && "days" in data ? <Days rows={data.days} total={data.dayTotal} clabel={q.clabel} today={data.includesToday} fullMonth={q.cmp === "lym"} /> : null}
      {data && "category" in data && cats ? <Categories rows={cats.rows} total={data.category.total} page={cats} q={q} rawPage={raw.page} /> : null}
      {data && "week" in data ? <Weeks week={data.week} /> : null}
      {data && "months" in data ? <Months months={data.months} /> : null}
      {data && "targets" in data ? <Targets targets={data.targets} /> : null}
      {data && "space" in data ? <Space space={data.space} /> : null}
    </Shell>
  );
}

function Score({
  data,
  many,
  period,
  clabel,
}: {
  data: Awaited<ReturnType<typeof getRetailReport>> extends infer T ? T extends { score: infer S } ? S : never : never;
  many: boolean;
  period: ReportPeriod;
  clabel: string;
}) {
  const rows = data.total ? [...data.rows, data.total] : data.rows;
  return (
    <>
      <p className="mt-4 text-sm">
        Sales <b>{money(data.sales)}</b>
        {data.dayTarget ? (
          <>
            {" "}
            · target for these days {money(data.dayTarget)} (<b>{data.ach == null ? "—" : Math.round(data.ach) + "%"}</b>)
          </>
        ) : null}
        {data.pace != null ? (
          <>
            {" "}
            · on pace for <b>{money(data.pace)}</b> of the {money(data.monthTarget)} month target
          </>
        ) : null}
        {many && data.unnamed ? <span className="text-red-700"> · {data.unnamed} shop{data.unnamed === 1 ? "" : "s"} with no manager named</span> : null}
      </p>
      <Card className="mt-2 py-0"><CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              {many ? <TableHead className="text-right">Rank</TableHead> : null}
              <TableHead>Store</TableHead>
              <TableHead>Manager</TableHead>
              {["Month target", "Of month %", "Target to date", "Sales", "Target ach %", "Over / short", ...(many ? ["Share of sales"] : []), "Invoices", "Qty", "ATV", "UPT", "ASP", "Discount %", clabel, "Growth"].map((head) => (
                <TableHead key={head} className="text-right">
                  {head}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => (
              <ScoreLine key={row.total ? "total" : row.name} row={row} rank={row.total ? null : index + 1} many={many} />
            ))}
          </TableBody>
        </Table>
      </CardContent></Card>
      <ReadMore
        text={`${many ? "Ranked by target achievement. " : ""}Month target is the branch's whole target for ${period === "mtd" ? "this month" : "every month in this period"}, and Of month % is the sales so far against it. Target to date is each month's target for the days in this period, weighted by the shop's usual weekday. Achievement and over / short use the sales and the target for those same days. Discount is the discount given divided by sales before discount. 30% or more is marked. Qty, UPT, and ASP use paid units.${data.partial ? " Some days in this period have no target, so they are left out of the target and the achievement." : ""}${period === "ytd" ? ` Financial year runs from 1 July. Year target set so far: ${money(data.fySet)}${data.fyMonths.length ? ` (${data.fyMonths.join(", ")})` : ""}. The other months have no target yet.` : ""}${data.includesToday ? " Today is still trading, so its sales are part of a day against a full-day target." : ""}`}
        lines={3}
        className="mt-2 text-sm text-muted-foreground"
      />
    </>
  );
}

function ScoreLine({ row, rank, many }: { row: ScoreRow; rank: number | null; many: boolean }) {
  const variance = row.variance;
  return (
    <TableRow className={row.total ? "font-medium" : undefined}>
      {many ? <TableCell className="text-right text-muted-foreground">{rank ?? ""}</TableCell> : null}
      <TableCell>{row.name}</TableCell>
      <TableCell className={row.manager ? undefined : "text-muted-foreground"}>{row.total ? "" : row.manager || "Not named"}</TableCell>
      <TableCell className="text-right">{row.fullTarget ? money(row.fullTarget) : "No target"}</TableCell>
      <TableCell className="text-right">{pct(row.fullAch)}</TableCell>
      <TableCell className="text-right">{row.hasTarget ? money(row.target) : "No target"}</TableCell>
      <TableCell className="text-right">{money(row.sales)}</TableCell>
      <TableCell className={achClass(row.ach)}>{pct(row.ach)}</TableCell>
      <TableCell className={variance == null ? "text-right text-muted-foreground" : variance >= 0 ? "text-right text-emerald-700" : "text-right text-red-700"}>
        {variance == null ? "—" : signedMoney(variance)}
      </TableCell>
      {many ? <TableCell className="text-right">{row.share == null ? "—" : pct(row.share * 100)}</TableCell> : null}
      <TableCell className="text-right">{whole(row.bills)}</TableCell>
      <TableCell className="text-right">{whole(row.qty)}</TableCell>
      <TableCell className="text-right">{money(row.atv)}</TableCell>
      <TableCell className="text-right">{dec(row.upt)}</TableCell>
      <TableCell className="text-right">{money(row.asp)}</TableCell>
      <TableCell className={row.discountPct != null && row.discountPct >= 30 ? "text-right font-medium text-red-700" : "text-right"}>{pct(row.discountPct)}</TableCell>
      <TableCell className="text-right">{money(row.compared)}</TableCell>
      <Growth now={row.sales} then={row.compared} />
    </TableRow>
  );
}

function Hourly({ hourly }: { hourly: { date: string; single: boolean; rows: HourlyRow[]; total: HourlyRow | null } }) {
  const rows = hourly.total ? [...hourly.rows, hourly.total] : hourly.rows;
  return (
    <>
      <ReadMore
        text={`${hourly.date}. Each slot's target is the shop's day target times its usual share of the day by that hour, from its last 8 same weekdays. Diff is actual minus that target. A shop with fewer than 4 past days is marked.${hourly.single ? "" : " This period is longer than one day, so the table is today."}`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
      <Card className="mt-2 py-0"><CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead rowSpan={2}>Store</TableHead>
              <TableHead rowSpan={2} className="text-right">Day target</TableHead>
              {[14, 16, 18, 20, 24].map((slot) => (
                <TableHead key={slot} colSpan={3} className="text-center">
                  {SLOT_LABEL[slot]}
                </TableHead>
              ))}
              <TableHead rowSpan={2} className="text-right">Ach %</TableHead>
              <TableHead rowSpan={2} className="text-right">Remaining</TableHead>
            </TableRow>
            <TableRow>
              {[14, 16, 18, 20, 24].map((slot) => (
                <SlotHeads key={slot} />
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.total ? "total" : row.name} className={row.total ? "font-medium" : undefined}>
                <TableCell>
                  {row.name}
                  {!row.total && row.curveDays < 4 ? <span className="text-muted-foreground"> (few past days)</span> : null}
                </TableCell>
                <TableCell className="text-right">{money(row.dayTarget)}</TableCell>
                {row.slots.map((slot) => (
                  <SlotCells key={slot.slot} slot={slot} />
                ))}
                <TableCell className={achClass(row.ach)}>{pct(row.ach)}</TableCell>
                <TableCell className="text-right">{money(row.remaining)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent></Card>
    </>
  );
}

function SlotHeads() {
  return (
    <>
      <TableHead className="text-right">Target</TableHead>
      <TableHead className="text-right">Actual</TableHead>
      <TableHead className="text-right">Diff</TableHead>
    </>
  );
}

function signedMoney(value: number) {
  const text = money(Math.abs(value));
  if (value > 0) return "+" + text;
  if (value < 0) return "−" + text;
  return text;
}

function SlotCells({ slot }: { slot: HourlyRow["slots"][number] }) {
  if (!slot.reached) {
    return (
      <>
        <TableCell className="text-right text-muted-foreground">{money(slot.target)}</TableCell>
        <TableCell className="text-right text-muted-foreground">Pending</TableCell>
        <TableCell />
      </>
    );
  }
  const diff = slot.diff;
  return (
    <>
      <TableCell className="text-right">{money(slot.target)}</TableCell>
      <TableCell className="text-right">
        {money(slot.actual)}
        <div className="text-xs text-muted-foreground">+{money(slot.gain)} in slot</div>
      </TableCell>
      <TableCell className={diff == null ? "text-right text-muted-foreground" : diff >= 0 ? "text-right text-emerald-700" : "text-right text-red-700"}>
        {diff == null ? "—" : signedMoney(diff)}
      </TableCell>
    </>
  );
}

function Days({ rows, total, clabel, today, fullMonth }: { rows: DayShop[]; total: DayShop | null; clabel: string; today: boolean; fullMonth: boolean }) {
  const all = total ? [...rows, total] : rows;
  const groups = ["Sales", "Invoices", "Units sold (paid)", "ATV", "UPT", "UPT incl. free pieces"];
  return (
    <>
      <Card className="mt-4 py-0"><CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead rowSpan={2}>Store</TableHead>
              {groups.map((group) => (
                <TableHead key={group} colSpan={3} className="text-center">
                  {group}
                </TableHead>
              ))}
            </TableRow>
            <TableRow>
              {groups.map((group) => (
                <GroupHeads key={group} />
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {all.map((row) => (
              <TableRow key={row.total ? "total" : row.name} className={row.total ? "font-medium" : undefined}>
                <TableCell>{row.name}</TableCell>
                <MetricCells now={row.now} then={row.then} />
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent></Card>
      <ReadMore
        text={`Compared is ${clabel}. UPT is shown on paid units, and again with the free pieces added. Paper bags and hangers are not counted.${fullMonth ? " Full month last year is a whole month against the days so far, so read it as the size of last year's month." : ""}${today ? " Today is still trading, so it is part of a day against a full day." : ""}`}
        lines={3}
        className="mt-2 text-sm text-muted-foreground"
      />
    </>
  );
}

function GroupHeads() {
  return (
    <>
      <TableHead className="text-right">Compared</TableHead>
      <TableHead className="text-right">This period</TableHead>
      <TableHead className="text-right">Growth</TableHead>
    </>
  );
}

function MetricCells({ now, then }: { now: DayMetrics; then: DayMetrics }) {
  return (
    <>
      <Trio now={now.sales} then={then.sales} text={money} />
      <Trio now={now.bills} then={then.bills} text={whole} />
      <Trio now={now.paid} then={then.paid} text={whole} />
      <Trio now={now.atv} then={then.atv} text={money} />
      <Trio now={now.upt} then={then.upt} text={dec} />
      <Trio now={now.uptFree} then={then.uptFree} text={dec} />
    </>
  );
}

function Categories({
  rows,
  total,
  page,
  q,
  rawPage,
}: {
  rows: CatRow[];
  total: { nowQty: number; nowSales: number; thenQty: number; thenSales: number };
  page: { page: number; pages: number; total: number; from: number; to: number };
  q: RetailReportsQuery;
  rawPage?: string;
}) {
  return (
    <>
      <Card className="mt-4 py-0"><CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Category</TableHead>
              <TableHead>Group</TableHead>
              <TableHead className="text-right">Compared qty</TableHead>
              <TableHead className="text-right">Compared value</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead className="text-right">Value</TableHead>
              <TableHead className="text-right">Qty diff</TableHead>
              <TableHead className="text-right">Value diff</TableHead>
              <TableHead className="text-right">Qty %</TableHead>
              <TableHead className="text-right">Value %</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.cat}>
                <TableCell>{row.cat}</TableCell>
                <TableCell className="text-muted-foreground">{row.group}</TableCell>
                <TableCell className="text-right">{whole(row.thenQty)}</TableCell>
                <TableCell className="text-right">{money(row.thenSales)}</TableCell>
                <TableCell className="text-right">{whole(row.nowQty)}</TableCell>
                <TableCell className="text-right">{money(row.nowSales)}</TableCell>
                <TableCell className="text-right">{whole(row.nowQty - row.thenQty)}</TableCell>
                <TableCell className="text-right">{money(row.nowSales - row.thenSales)}</TableCell>
                <Growth now={row.nowQty} then={row.thenQty} />
                <Growth now={row.nowSales} then={row.thenSales} />
              </TableRow>
            ))}
            <TableRow className="font-medium">
              <TableCell>Total</TableCell>
              <TableCell />
              <TableCell className="text-right">{whole(total.thenQty)}</TableCell>
              <TableCell className="text-right">{money(total.thenSales)}</TableCell>
              <TableCell className="text-right">{whole(total.nowQty)}</TableCell>
              <TableCell className="text-right">{money(total.nowSales)}</TableCell>
              <TableCell className="text-right">{whole(total.nowQty - total.thenQty)}</TableCell>
              <TableCell className="text-right">{money(total.nowSales - total.thenSales)}</TableCell>
              <Growth now={total.nowQty} then={total.thenQty} />
              <Growth now={total.nowSales} then={total.thenSales} />
            </TableRow>
          </TableBody>
        </Table>
      </CardContent></Card>
      <Pager {...page} href={(n) => pageHref("/retail/reports", { ...keep(q), page: rawPage }, n)} />
      <p className="mt-2 text-sm text-muted-foreground">Qty is paid units. Value is sales net of returns, including GST.</p>
    </>
  );
}

function Weeks({ week }: { week: { month: string; through: string; rows: KpiRow[]; flagged: boolean } }) {
  return (
    <>
      <ReadMore
        text={`${week.month}${week.through ? `, complete days through ${week.through}` : ""}. Per day and per staff per day use the days with sales.`}
        lines={2}
        className="mt-4 text-sm text-muted-foreground"
      />
      <KpiTable rows={week.rows} first="Week" />
      {week.flagged ? <ReadMore text="A star means that month has no roster, so staff is the people who made a sale." lines={2} className="mt-2 text-sm text-muted-foreground" /> : null}
    </>
  );
}

function Months({ months }: { months: { year: number; rows: KpiRow[]; flagged: boolean } }) {
  return (
    <>
      <KpiTable rows={months.rows} first={String(months.year)} />
      {months.flagged ? <ReadMore text="A star means that month has no roster, so staff is the people who made a sale. Rosters start in June 2026." lines={2} className="mt-2 text-sm text-muted-foreground" /> : null}
    </>
  );
}

function KpiTable({ rows, first }: { rows: KpiRow[]; first: string }) {
  return (
    <Card className="mt-2 py-0"><CardContent className="px-0">
      <Table>
        <TableHeader>
          <TableRow>
            {["", "Qty sold", "Value sold", "Invoices", "ATV", "UPT", "ASP", "Staff", "Per day", "Per staff per day"].map((head, index) => (
              <TableHead key={head || first} className={index ? "text-right" : undefined}>
                {index ? head : first}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.label} className={row.label === "Month so far" ? "font-medium" : undefined}>
              <TableCell>
                {row.label}
                {row.detail ? <span className="text-muted-foreground"> {row.detail}</span> : null}
              </TableCell>
              {row.empty ? (
                <TableCell colSpan={9} className="text-muted-foreground">
                  {row.empty}
                </TableCell>
              ) : (
                <>
                  <TableCell className="text-right">
                    {whole(row.paid)}
                    {row.free ? <div className="text-xs text-muted-foreground">+{whole(row.free)} free</div> : null}
                  </TableCell>
                  <TableCell className="text-right">{money(row.sales)}</TableCell>
                  <TableCell className="text-right">{whole(row.bills)}</TableCell>
                  <TableCell className="text-right">{money(row.atv)}</TableCell>
                  <TableCell className="text-right">{dec(row.upt)}</TableCell>
                  <TableCell className="text-right">{money(row.asp)}</TableCell>
                  <TableCell className="text-right">
                    {row.staff ?? "—"}
                    {row.flagged ? "*" : ""}
                  </TableCell>
                  <TableCell className="text-right">{money(row.perDay)}</TableCell>
                  <TableCell className="text-right">{money(row.perStaff)}</TableCell>
                </>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </CardContent></Card>
  );
}

function Targets({ targets }: { targets: { year: number; rows: TargetRow[] } }) {
  return (
    <>
      <Card className="mt-4 py-0"><CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              {["", "Target", "MTD target", "Sales", "Target ach %", "MTD target ach %", "Remaining", "Per day required", "Per day going"].map((head, index) => (
                <TableHead key={head || "year"} className={index ? "text-right" : undefined}>
                  {index ? head : targets.year}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {targets.rows.map((row) => (
              <TableRow key={row.label} className={row.current ? "font-medium" : undefined}>
                <TableCell>
                  {row.label}
                  {row.detail ? <span className="text-muted-foreground"> through {row.detail}</span> : null}
                </TableCell>
                <TableCell className="text-right">{row.target == null ? "No target" : money(row.target)}</TableCell>
                {row.future ? (
                  <TableCell colSpan={7} />
                ) : (
                  <>
                    <TableCell className="text-right">{money(row.mtd)}</TableCell>
                    <TableCell className="text-right">{money(row.sales)}</TableCell>
                    <TableCell className={achClass(row.ach)}>{pct(row.ach)}</TableCell>
                    <TableCell className={achClass(row.mtdAch)}>{pct(row.mtdAch)}</TableCell>
                    <TableCell className="text-right">{money(row.remaining)}</TableCell>
                    <TableCell className="text-right">{money(row.perDayRequired)}</TableCell>
                    <TableCell className="text-right">{money(row.perDayGoing)}</TableCell>
                  </>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent></Card>
      <ReadMore text="The month-to-date target is the month target times the share of the month that is complete, weighted by each shop's usual weekday. Per day required is what is left divided by the days left, including today. Per day going is sales divided by the days with sales. Targets start in June 2026." lines={3} className="mt-2 text-sm text-muted-foreground" />
    </>
  );
}

function Space({ space }: { space: { rows: SpaceRow[]; total: SpaceRow | null; flagged: boolean; longEnough: boolean } }) {
  const rows = space.total ? [...space.rows, space.total] : space.rows;
  return (
    <>
      <Card className="mt-4 py-0"><CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              {["Store", "Area (sq ft)", "Frontage (ft)", "Staff", "Sales in period", "Sales per sq ft", "Target per sq ft", "Sales per staff", "Monthly rent", "Mall charges", "Rent + charges per sq ft", "Rent + charges as % of sales"].map((head, index) => (
                <TableHead key={head} className={index ? "text-right" : undefined}>
                  {head}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.total ? "total" : row.name} className={row.total ? "font-medium" : undefined}>
                <TableCell>{row.name}</TableCell>
                <TableCell className="text-right">{whole(row.sqft)}</TableCell>
                <TableCell className="text-right">{row.frontage == null ? "—" : whole(row.frontage)}</TableCell>
                <TableCell className="text-right">{row.staff ?? "—"}</TableCell>
                <TableCell className="text-right">{money(row.sales)}</TableCell>
                <TableCell className="text-right">{money(row.perSqft)}</TableCell>
                <TableCell className="text-right">{money(row.targetPerSqft)}</TableCell>
                <TableCell className="text-right">{money(row.perStaff)}</TableCell>
                <TableCell className="text-right">{money(row.rent)}</TableCell>
                <TableCell className="text-right">{row.cam ? money(row.cam) : "—"}</TableCell>
                <TableCell className="text-right">{money(row.occPerSqft)}</TableCell>
                <TableCell className="text-right">{pct(row.occPct)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent></Card>
      <ReadMore
        text={`Sales and target per sq ft follow the period above. Frontage is blank. Staff is the shop roster${space.flagged ? "; a shop without a roster this month counts the people who made a sale" : ""}. Rent plus mall charges as a percent of sales is the rent for the days in the period divided by sales in those days.${space.longEnough ? "" : " Choose 7 days or more to see that percent."}`}
        lines={3}
        className="mt-2 text-sm text-muted-foreground"
      />
    </>
  );
}
