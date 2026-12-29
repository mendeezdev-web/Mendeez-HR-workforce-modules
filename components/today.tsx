// The views of Today, the home page. Plain props in, so a page, a test and a picture all draw the same thing. Phone first:
// two cards a row, no wide tables. Server components; only the two "in figures" parts that open are not.
import type { CheckLine, TodayBoard, TodayDay, TodayHour, TodayShopLine, Waiting } from "@/lib/types";
import Link from "next/link";
import { cn } from "cn";
import { Disclosure } from "@/components/disclosure";
import { Info } from "@/components/info";
import { dayLabel, k, Pill } from "@/components/sale-board";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
// the space does not break, so an amount is never split over two lines
const money = (value: number) => "Rs\u00a0" + pkr.format(Math.round(value));

function Tile({ label, value, wide, children }: { label: string; value: string; wide?: boolean; children?: React.ReactNode }) {
  return (
    <Card className={cn("py-0", wide && "col-span-2")}>
      <CardContent className="px-3 py-3">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={cn("mt-0.5 font-semibold tabular-nums", wide ? "text-3xl" : "text-lg")}>{value}</p>
        {children ? <div className="mt-1 text-xs text-muted-foreground">{children}</div> : null}
      </CardContent>
    </Card>
  );
}

function Heading({ children, side }: { children: React.ReactNode; side?: React.ReactNode }) {
  return (
    <div className="mt-7 flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-base font-semibold">{children}</h2>
      {side}
    </div>
  );
}

/**
 * "of Rs 1,200,000 82%", or plainly that there is no target. Never a per cent of nothing. Only a finished day is coloured:
 * 40% at 5 pm may be ahead of the pace, and red would say it is not.
 */
function Against({ target, pct, state, finished }: { target: number | null; pct: number | null; state: TodayBoard["targetState"]; finished?: boolean }) {
  if (target == null) return <>{state === "none" ? "No approved target" : state === "unread" ? "Target not read" : "No target"}</>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      of {money(target)} {finished ? <Pill value={pct} /> : <b className="font-semibold text-foreground tabular-nums">{pct}%</b>}
    </span>
  );
}

/** What could not be read, and a month nobody has approved targets for. Nothing when all is well. */
export function TodayNotes({ board }: { board: TodayBoard }) {
  return (
    <>
      {board.targetState === "none" ? (
        <Alert variant="warning" className="mb-3">
          <AlertDescription className="text-inherit">No approved target for {board.monthLabel}. Sales are shown without a target, pace or need a day.</AlertDescription>
        </Alert>
      ) : null}
      {board.unread.length ? (
        <Alert variant="warning" className="mb-3">
          <AlertDescription className="text-inherit">Could not read just now: {board.unread.join(", ")}. Reload in a minute.</AlertDescription>
        </Alert>
      ) : null}
    </>
  );
}

/** The top of head office's page: today against target with shops and online apart, the month, the pace and the need a day. */
export function OfficeTop({ board }: { board: TodayBoard }) {
  const { today, month, targetState: state } = board;
  return (
    <section className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
      {today.total ? (
        <Tile label={`Sales so far, shops and online, ${dayLabel(board.day)}`} value={money(today.total.net)} wide>
          <Against {...today.total} state={state} />
        </Tile>
      ) : null}
      {today.shops ? (
        <Tile label="Shops today" value={money(today.shops.net)} wide={!today.total}>
          <Against {...today.shops} state={state} />
          <div className="mt-0.5">{pkr.format(today.shops.bills)} bills, {pkr.format(today.shops.units)} pieces</div>
          <div>Returns {money(today.shops.returns)}</div>
        </Tile>
      ) : null}
      {today.online ? (
        <Tile label="Online today" value={money(today.online.net)}>
          <Against {...today.online} state={state} />
          <div className="mt-0.5">{pkr.format(today.online.orders)} orders placed</div>
        </Tile>
      ) : null}
      {month.shops ? (
        <Tile label="Shops, month so far" value={money(month.shops.net)}>
          <Against {...month.shops} state={state} />
        </Tile>
      ) : null}
      {month.online ? (
        <Tile label="Online, month so far" value={money(month.online.net)}>
          <Against {...month.online} state={state} />
        </Tile>
      ) : null}
      {month.shops ? (
        <Tile label="Pace, shops" value={month.shops.pace == null ? "No pace yet" : `${month.shops.pace}%`}>
          {month.shops.pace == null ? (month.shops.target ? "Starts after one full day" : "Needs a target") : "of the target up to yesterday"}
          {month.online?.pace != null ? <div className="mt-0.5">Online {month.online.pace}%</div> : null}
        </Tile>
      ) : null}
      {month.shops ? <NeedTile month={month.shops} left={board.left} label="Shops need a day" /> : null}
      {month.total ? (
        <p className="col-span-2 text-xs text-muted-foreground md:col-span-4">
          {board.monthLabel}, shops and online together: {money(month.total.net)}{month.total.target ? ` of ${money(month.total.target)}` : ""}.{" "}
          <Info>Shops are GTech sales with GST, returns taken off, gift cards left out: the same figures as Retail month. Online today is orders placed on the website. Online for the month is orders entered in GTech, as on Retail month; Sunday&apos;s orders are usually entered on Monday.</Info>
        </p>
      ) : null}
    </section>
  );
}

function NeedTile({ month, left, label }: { month: NonNullable<TodayBoard["month"]["shops"]>; left: number; label: string }) {
  if (month.target == null) return <Tile label={label} value="—">Needs a target</Tile>;
  if (month.togo === 0) return <Tile label={label} value="Target reached">for the month</Tile>;
  if (month.need == null) return <Tile label="Left to sell" value={money(month.togo || 0)}>Last day of the month</Tile>;
  return <Tile label={label} value={money(month.need)}>for the {left} {left === 1 ? "day" : "days"} after today</Tile>;
}

/** The top of one shop's page, or of the shops one manager sees, added up. */
export function ShopTop({ board, name }: { board: TodayBoard; name: string }) {
  const { today, month, yesterday, targetState: state } = board;
  const rank = board.shops?.length === 1 ? board.shops[0].rank : null;
  return (
    <section className="grid grid-cols-2 gap-2.5 md:grid-cols-4 lg:grid-cols-6">
      {today.shops ? (
        <Tile label={`${name}, sales so far today`} value={money(today.shops.net)} wide>
          <Against {...today.shops} state={state} />
          <div className="mt-0.5">{pkr.format(today.shops.bills)} bills, {pkr.format(today.shops.units)} pieces. Returns {money(today.shops.returns)}</div>
        </Tile>
      ) : null}
      {yesterday ? (
        <Tile label="Yesterday" value={money(yesterday.net)}>
          {yesterday.target == null ? null : <Against {...yesterday} state={state} finished />}
        </Tile>
      ) : null}
      {month.shops ? (
        <>
          <Tile label="Month so far" value={money(month.shops.net)}>
            <Against {...month.shops} state={state} />
          </Tile>
          <Tile label="Pace" value={month.shops.pace == null ? "No pace yet" : `${month.shops.pace}%`}>
            {month.shops.pace == null ? (month.shops.target ? "Starts after one full day" : "Needs a target") : `of the target up to yesterday${rank ? `. Place ${rank} of all shops` : ""}`}
          </Tile>
          <NeedTile month={month.shops} left={board.left} label="Need a day" />
        </>
      ) : null}
    </section>
  );
}

const CHECK: Record<CheckLine["state"], [label: string, mark: string, tone: string]> = {
  done: ["Done", "✓", "bg-emerald-50 text-emerald-700"],
  todo: ["To do", "", "bg-amber-50 text-amber-700"],
  late: ["Late", "!", "bg-red-50 text-red-700"],
  none: ["Nothing due", "", "bg-muted text-muted-foreground"],
  unknown: ["Not read", "?", "bg-muted text-foreground"],
};

export function Checklist({ lines }: { lines: CheckLine[] }) {
  const open = lines.filter((line) => line.state === "todo" || line.state === "late").length;
  const unknown = lines.filter((line) => line.state === "unknown").length;
  return (
    <section>
      <Heading side={<span className="text-sm text-muted-foreground">{open ? `${open} to do` : unknown ? "" : "All done"}{unknown ? `${open ? ", " : ""}${unknown} not read` : ""}</span>}>Today&apos;s checklist</Heading>
      <ul className="mt-2 grid gap-2 md:grid-cols-2">
        {lines.map((line) => {
          const [label, mark, tone] = CHECK[line.state];
          return (
            <li key={line.key}>
              <Link href={line.href} className="flex min-h-16 items-center justify-between gap-3 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/10 hover:bg-muted/50">
                <span>
                  <span className="block font-medium">{line.title}</span>
                  <span className="block text-sm text-muted-foreground">{line.detail}</span>
                </span>
                <Badge variant="secondary" className={cn("shrink-0 font-semibold", tone)}>{mark ? `${mark} ` : ""}{label}</Badge>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** One column of a bar chart: the bar, a paler one beside it to compare with, and a line at the target. */
function Column({ value, beside, target, max, label, title }: { value: number | null; beside?: number; target: number | null; max: number; label: string; title: string }) {
  const height = (v: number) => `${Math.min(100, (100 * Math.max(0, v)) / max)}%`;
  return (
    <div className="flex h-full max-w-24 min-w-0 flex-1 flex-col" title={title}>
      <div className="relative flex min-h-0 flex-1 items-end justify-center gap-px border-b border-foreground/20">
        {beside == null ? null : <i className="block w-2/5 rounded-t-sm bg-foreground/20" style={{ height: height(beside) }} />}
        <i className={cn("block rounded-t-sm bg-primary", beside == null ? "w-4/5" : "w-2/5")} style={{ height: height(value || 0) }} />
        {target == null ? null : <i className="absolute inset-x-0 h-0.5 bg-amber-500" style={{ bottom: height(target) }} />}
      </div>
      <span className="mt-1 h-4 overflow-visible text-center text-[10px] whitespace-nowrap text-muted-foreground">{label}</span>
    </div>
  );
}

function Key({ items }: { items: [tone: string, label: string][] }) {
  return (
    <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map(([tone, label]) => (
        <span key={label} className="inline-flex items-center gap-1.5"><i className={cn("inline-block w-3", tone)} />{label}</span>
      ))}
    </p>
  );
}

/** Three or four narrow columns, so the figures behind a chart fit a phone. */
function Figures({ heads, rows }: { heads: string[]; rows: string[][] }) {
  return (
    <Disclosure summary="In figures" className="mt-1" triggerClassName="py-2 text-sm">
      <Table>
        <TableHeader>
          <TableRow>{heads.map((head, i) => <TableHead key={head} className={cn("px-1", i > 0 && "text-right")}>{head}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row[0]}>{row.map((cell, i) => <TableCell key={i} className={cn("px-1 tabular-nums", i > 0 && "text-right")}>{cell}</TableCell>)}</TableRow>
          ))}
        </TableBody>
      </Table>
    </Disclosure>
  );
}

const weekday = (day: string) => new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });

export function HourBars({ hours, now }: { hours: NonNullable<TodayBoard["hours"]>; now: number }) {
  const rows: TodayHour[] = hours.rows;
  const last = `Last ${weekday(hours.lastWeekDay)}`;
  const hasTarget = rows.some((row) => row.target != null);
  const max = Math.max(1, ...rows.flatMap((row) => [row.shops + row.online, row.lastWeek, row.target || 0]));
  const sold = (row: TodayHour) => row.shops + row.online;
  return (
    <section>
      <Heading>Sales by the hour</Heading>
      <p className="mt-1 text-sm text-muted-foreground">
        By now: {hours.targetNow == null ? "" : `target pace ${money(hours.targetNow)}, `}{last.toLowerCase().replace(/^last (\w)/, (_, c: string) => `last ${c.toUpperCase()}`)} {money(hours.lastWeekNow)}.{hours.withOnline ? "" : " Shops only."}
      </p>
      <Card className="mt-2 py-0">
        <CardContent className="px-3 py-3">
          <p className="text-[10px] text-muted-foreground">Rs {k(max)}</p>
          <div className="flex h-44 gap-0.5" role="img" aria-label="Sales by the hour against last week and the target pace">
            {rows.map((row, i) => (
              <Column
                key={row.hour}
                value={row.hour <= now ? sold(row) : null}
                beside={row.lastWeek}
                target={row.target}
                max={max}
                // every third hour, from 11 am: 15 labels do not fit a phone
                label={i % 3 === 1 ? row.label : ""}
                title={`${row.label}: ${row.hour <= now ? money(sold(row)) : "not yet"}. ${last} ${money(row.lastWeek)}${row.target == null ? "" : `. Target pace ${money(row.target)}`}`}
              />
            ))}
          </div>
          <Key items={[["h-2.5 rounded-sm bg-primary", "Today"], ["h-2.5 rounded-sm bg-foreground/20", last], ...(hasTarget ? [["h-0.5 bg-amber-500", "Target pace"] as [string, string]] : [])]} />
          <Figures
            heads={["Hour", "Today", last.replace(/(\w{3})\w*$/, "$1"), ...(hasTarget ? ["Target"] : [])]}
            rows={rows.map((row) => [row.label, row.hour <= now ? pkr.format(sold(row)) : "", pkr.format(row.lastWeek), ...(hasTarget ? [pkr.format(row.target || 0)] : [])])}
          />
        </CardContent>
      </Card>
    </section>
  );
}

export function WaitingList({ waiting }: { waiting: Waiting }) {
  return (
    <section>
      <Heading side={waiting.ceo ? <Link href="/ceo" className="text-sm underline underline-offset-4">All of it on the CEO page</Link> : null}>Waiting for you</Heading>
      {waiting.lines.length ? (
        <ul className="mt-2 grid gap-2 md:grid-cols-2">
          {waiting.lines.map((line) => (
            <li key={line.key}>
              <Link href={line.href} className="flex min-h-14 items-center justify-between gap-3 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/10 hover:bg-muted/50">
                <span className="min-w-0">
                  <span className="block font-medium">{line.title}</span>
                  <span className="line-clamp-2 text-sm text-muted-foreground">{line.detail}</span>
                </span>
                <span aria-hidden className="text-muted-foreground">›</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : waiting.unread.length ? null : (
        <p className="mt-2 text-sm text-muted-foreground">Nothing is waiting for you.</p>
      )}
      {waiting.more ? <p className="mt-2 text-sm text-muted-foreground">{waiting.more} more on the CEO page.</p> : null}
      {waiting.unread.length ? <p className="mt-2 text-sm text-amber-700">Could not read: {waiting.unread.join(", ")}. Something there may be waiting too.</p> : null}
    </section>
  );
}

export function DayBars({ days, monthLabel, name }: { days: TodayDay[]; monthLabel: string; name: string }) {
  const hasTarget = days.some((row) => row.target != null);
  const max = Math.max(1, ...days.flatMap((row) => [row.net, row.target || 0]));
  return (
    <section>
      <Heading>{name}, day by day</Heading>
      <Card className="mt-2 py-0">
        <CardContent className="px-3 py-3">
          <p className="text-[10px] text-muted-foreground">Rs {k(max)}</p>
          <div className="flex h-40 gap-0.5" role="img" aria-label={`Sales by day in ${monthLabel} against the day's target`}>
            {days.map((row, i) => (
              <Column key={row.day} value={row.net} target={row.target} max={max} label={i % 5 === 0 ? String(Number(row.day.slice(8))) : ""} title={`${dayLabel(row.day)}: ${money(row.net)}${row.target == null ? "" : ` of ${money(row.target)}`}, ${pkr.format(row.bills)} bills`} />
            ))}
          </div>
          <Key items={[["h-2.5 rounded-sm bg-primary", "Sales"], ...(hasTarget ? [["h-0.5 bg-amber-500", "Day's target"] as [string, string]] : [])]} />
          <Figures
            heads={["Day", "Sales", ...(hasTarget ? ["Target"] : []), "Bills"]}
            rows={[...days].reverse().map((row) => [dayLabel(row.day), pkr.format(row.net), ...(hasTarget ? [row.target == null ? "" : pkr.format(row.target)] : []), pkr.format(row.bills)])}
          />
        </CardContent>
      </Card>
    </section>
  );
}

/** Every shop, today's best first. A shop that has not sold is here with 0. */
export function ShopCards({ shops, state, href }: { shops: TodayShopLine[]; state: TodayBoard["targetState"]; href: (code: string) => string }) {
  return (
    <section>
      <Heading>Shops today</Heading>
      <div className="mt-2 grid grid-cols-2 gap-2.5 md:grid-cols-3">
        {shops.map((shop) => (
          <Link key={shop.code} href={href(shop.code)} className="rounded-xl bg-card px-3 py-3 ring-1 ring-foreground/10 hover:bg-muted/50">
            <span className="block text-sm font-medium">{shop.name}</span>
            <span className="mt-0.5 block text-lg font-semibold tabular-nums">{money(shop.today.net)}</span>
            <span className="block text-xs text-muted-foreground"><Against {...shop.today} state={state} /></span>
            <span className="mt-1 block text-xs text-muted-foreground">{pkr.format(shop.today.bills)} bills. Month {money(shop.month.net)}{shop.month.pace == null ? "" : `, pace ${shop.month.pace}%`}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

const BIG = cn(buttonVariants({ variant: "outline" }), "h-11 px-4 text-base");

export function BigLinks({ links }: { links: { href: string; label: string }[] }) {
  return (
    <nav aria-label="More pages" className="mt-6 grid grid-cols-2 gap-2.5 md:flex">
      {links.map((link) => <Link key={link.href} href={link.href} className={BIG}>{link.label}</Link>)}
    </nav>
  );
}

/** Head office's page, in the order asked for: figures, hours, what waits, then the days and the shops. */
export function OfficeToday({ board, waiting }: { board: TodayBoard; waiting: React.ReactNode }) {
  return (
    <>
      <TodayNotes board={board} />
      <OfficeTop board={board} />
      {board.hours ? <HourBars hours={board.hours} now={board.now} /> : null}
      {waiting}
      {board.days ? <DayBars days={board.days} monthLabel={board.monthLabel} name="All shops" /> : null}
      {board.shops ? <ShopCards shops={board.shops} state={board.targetState} href={(code) => `/retail?period=today&shop=${code}`} /> : null}
      <BigLinks links={[{ href: "/retail", label: "Retail month" }, { href: "/retail/reports?view=hourly&period=today", label: "Hourly report" }]} />
    </>
  );
}

/** A shop's page: its board, then the checklist, then its hours and days. With several shops in view, those shops instead of a checklist. */
export function ShopToday({ board, name, checklist, shopHref }: { board: TodayBoard; name: string; checklist: React.ReactNode; shopHref: (code: string) => string }) {
  return (
    <>
      <TodayNotes board={board} />
      <ShopTop board={board} name={name} />
      {checklist}
      {board.shops && board.shops.length > 1 ? <ShopCards shops={board.shops} state={board.targetState} href={shopHref} /> : null}
      {board.hours ? <HourBars hours={board.hours} now={board.now} /> : null}
      {board.days ? <DayBars days={board.days} monthLabel={board.monthLabel} name={name} /> : null}
    </>
  );
}
