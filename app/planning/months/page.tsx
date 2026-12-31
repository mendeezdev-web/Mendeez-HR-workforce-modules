import { MONTH_CHANNELS, MONTH_MEASURES } from "@/lib/constants";
import type { MonthPair, MonthQuery, MonthToMonth } from "@/lib/types";
import Link from "next/link";
import { Info } from "@/components/info";
import { NavMenu } from "@/components/nav-menu";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule, shopLock } from "@/lib/access";
import { dbConfigured } from "@/lib/api/gtech";
import { getMonthSales } from "@/lib/live/month-to-month";
import { monthToMonth, readMonthQuery } from "@/lib/month-to-month";

export const dynamic = "force-dynamic";

const whole = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const NAMES = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const short = (month: number) => NAMES[month].slice(0, 3);
const monthName = (ym: string) => `${short(Number(ym.slice(5, 7)))} ${ym.slice(0, 4)}`;

function href(q: MonthQuery, next: Partial<MonthQuery>) {
  const all = { ...q, ...next };
  const params = new URLSearchParams({ year: String(all.year), ch: all.channel, m: all.measure, growth: String(all.growth) });
  if (all.month) params.set("month", String(all.month));
  if (all.cat) params.set("cat", all.cat);
  return `/planning/months?${params}`;
}

function Growth({ value }: { value: number | null }) {
  if (value == null) return <span className="text-muted-foreground">—</span>;
  return <span className={value > 0 ? "text-emerald-700" : value < 0 ? "text-red-700" : undefined}>{value > 0 ? "+" : ""}{value.toFixed(1)}%</span>;
}

export default async function MonthToMonthPage({ searchParams }: { searchParams: Promise<Record<"year" | "ch" | "m" | "cat" | "month" | "growth", string | undefined>> }) {
  const email = await requireModule("planning");
  const raw = await searchParams;
  let data: MonthToMonth | null = null;
  let updated = "";
  let error = "";
  // these are the whole company's sales, so a login that is locked to one shop gets none of them
  if (shopLock(email)) error = "This page shows the whole company's sales. It is for head office logins only.";
  else if (!dbConfigured()) error = "The database login is not set.";
  else {
    try {
      const { feed, history } = await getMonthSales();
      data = monthToMonth(feed, history, readMonthQuery(raw, feed));
      updated = feed.generated;
    } catch {
      error = "GTech did not answer. Try again in a minute.";
    }
  }
  return (
    <Shell title="Month to month" email={email}>
      <ReadMore
        className="text-sm text-muted-foreground"
        lines={2}
        text={`The same month in two years, in total and by category. Net sales include GST and returns are taken off. Shops are the nine shops, online is orders booked. Packaging is left out.${updated ? ` Updated ${updated}.` : ""}`}
      />
      {error ? <Card className="mt-4"><CardContent>{error}</CardContent></Card> : null}
      {data && !data.years.length ? <Card className="mt-4"><CardContent>GTech holds no two years to compare yet.</CardContent></Card> : null}
      {data?.years.length ? <Months data={data} /> : null}
    </Shell>
  );
}

function Months({ data }: { data: MonthToMonth }) {
  const q = data.query;
  const last = q.year - 1;
  const next = q.year + 1;
  const money = q.measure === "net";
  const show = (value: number | null) => (value == null ? <span className="text-muted-foreground">n/a</span> : whole.format(value));
  const pairCells = (row: MonthPair) => (
    <>
      <TableCell className="text-right tabular-nums">{show(row.before)}</TableCell>
      <TableCell className="text-right tabular-nums">{show(row.now)}</TableCell>
      <TableCell className="text-right tabular-nums"><Growth value={row.growth} /></TableCell>
    </>
  );
  const unit = money ? "Rs" : "Pieces";
  const toDate = data.done ? (data.done === 1 ? "January" : `January to ${NAMES[data.done]}`) : "No finished month yet";
  const period = q.month ? NAMES[q.month] : toDate;
  const online = q.channel !== "shops";
  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Years" items={data.years.map((year) => ({ href: href(q, { year }), label: `${year} against ${year - 1}`, current: year === q.year }))} />
        <NavMenu label="Sales" items={MONTH_CHANNELS.map(([id, label]) => ({ href: href(q, { channel: id }), label, current: id === q.channel }))} />
        <NavMenu label="Figure" items={MONTH_MEASURES.map(([id, label]) => ({ href: href(q, { measure: id }), label, current: id === q.measure }))} />
      </div>

      {online && data.shopifyMonths.length ? (
        <Alert className="mt-4">
          <AlertDescription>
            GTech holds almost no online orders for {data.shopifyMonths.map(monthName).join(", ")}. The total for those months is Shopify&apos;s (sales less discounts). Pieces and categories are not known for them and show n/a. For a full comparison by category, choose Shops.
          </AlertDescription>
        </Alert>
      ) : null}
      {online && data.unknownMonths.length ? (
        <Alert className="mt-4">
          <AlertDescription>Online sales could not be confirmed for {data.unknownMonths.map(monthName).join(", ")}, so they show n/a.</AlertDescription>
        </Alert>
      ) : null}

      <h2 className="mt-6 text-base font-semibold">{q.cat || "All categories"}, month by month</h2>
      {q.cat ? <p className="mt-1 text-sm"><Link href={href(q, { cat: "" })} className="underline">Show all categories</Link></p> : null}
      <form action="/planning/months" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="year" value={q.year} />
        <input type="hidden" name="ch" value={q.channel} />
        <input type="hidden" name="m" value={q.measure} />
        {q.month ? <input type="hidden" name="month" value={q.month} /> : null}
        {q.cat ? <input type="hidden" name="cat" value={q.cat} /> : null}
        <Label className="leading-normal font-normal">Growth wanted in {next}, % <Input key={q.growth} name="growth" type="number" step="0.5" min={-90} max={500} defaultValue={q.growth} className="w-24" /></Label>
        <Button type="submit" variant="outline">Show</Button>
      </form>
      <Card className="mt-3 py-0"><CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead className="text-right">{last}, {unit}</TableHead>
              <TableHead className="text-right">{q.year}, {unit}</TableHead>
              <TableHead className="text-right">Growth</TableHead>
              <TableHead className="text-right">{next} at {q.growth > 0 ? "+" : ""}{q.growth}%</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.lines.map((line) => (
              <TableRow key={line.month}>
                <TableCell>{NAMES[line.month]}{line.state === "running" ? <span className="text-muted-foreground"> to date</span> : null}</TableCell>
                <TableCell className="text-right tabular-nums">{show(line.before)}</TableCell>
                <TableCell className="text-right tabular-nums">{line.state === "ahead" ? "—" : show(line.now)}</TableCell>
                <TableCell className="text-right tabular-nums"><Growth value={line.growth} /></TableCell>
                <TableCell className="text-right tabular-nums">{show(line.plan)}{line.plan != null && line.planOnLastYear ? "*" : ""}</TableCell>
              </TableRow>
            ))}
            <TableRow className="font-medium">
              <TableCell className="whitespace-normal">{toDate}</TableCell>
              {pairCells(data.toDate)}
              <TableCell className="text-right tabular-nums">{show(data.planYear)}<span className="block text-xs font-normal text-muted-foreground">full year</span></TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </CardContent></Card>
      <p className="mt-2 text-sm text-muted-foreground">
        The {next} column is only arithmetic: {q.year} with your growth added. It is not an approved target.{data.lines.some((line) => line.planOnLastYear && line.plan != null) ? ` * This month of ${q.year} is not finished, so ${last} is used.` : ""}
      </p>

      <h2 className="mt-8 text-base font-semibold">By category{" "}<Info>Tap a category to see it month by month in the table above.</Info></h2>
      <div className="mt-3">
        <NavMenu
          label="Month"
          items={[{ href: href(q, { month: 0 }), label: "Year to date", current: !q.month }, ...NAMES.slice(1).map((label, i) => ({ href: href(q, { month: i + 1 }), label, current: q.month === i + 1 }))]}
        />
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {period}, both years.{data.period === "running" ? ` ${q.year} is to date and ${last} is the whole month, so no growth is shown.` : ""}{data.period === "ahead" && q.month ? ` This month of ${q.year} has not started.` : ""}
      </p>
      <Card className="mt-3 py-0"><CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">{last}, {unit}</TableHead>
              <TableHead className="text-right">{q.year}, {unit}</TableHead>
              <TableHead className="text-right">Growth</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.categories.map((row) => (
              <TableRow key={row.cat}>
                <TableCell><Link href={href(q, { cat: row.cat })} className="underline">{row.cat}</Link></TableCell>
                {pairCells(row)}
              </TableRow>
            ))}
            {!data.categories.length ? <TableRow><TableCell colSpan={4} className="whitespace-normal text-muted-foreground">No figures by category for this choice.{online ? " Choose Shops, or another month." : ""}</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </CardContent></Card>
    </>
  );
}
