import { AUDIT_STATUS } from "@/lib/constants";
import Link from "next/link";
import { Disclosure } from "@/components/disclosure";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CountForm, CountNotice, ReasonBox, ReasonNotice } from "@/components/self-audit-forms";
import { person, requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { countShopFor } from "@/lib/live/self-audit-access";
import { countView, loadCountDay } from "@/lib/live/self-audit-count";
import { getOutletAudit } from "@/lib/live/outlet-audit";
import { pktToday } from "@/lib/services/dates";
import { shopByCode } from "@/lib/shops";
import { AllShopsAudit } from "@/components/all-shops-boards";
import { ArticleThumb } from "@/components/article-thumb";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function money(value: number | null) {
  if (value == null) return "—";
  const body = "Rs " + pkr.format(Math.abs(value));
  if (value < 0) return "−" + body;
  if (value > 0) return "+" + body;
  return body;
}

function dayLabel(iso: string) {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function label(status: string) {
  return AUDIT_STATUS[status] || status;
}

export default async function OutletAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; date?: string; page?: string; saved?: string; e?: string; left?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const who = { email, name: person(email)?.name || email };
  const today = pktToday();
  const asksToday = !raw.date || raw.date === today;
  // The shop types its own count, and head office may type it for a shop it can see (lib/live/self-audit-access.ts);
  // only for today. Opening today's count first builds and saves today's cards, so the summary below reads them on the
  // same load instead of showing an empty day.
  const own = !!locked && locked === shop.code;
  const canCount = (await countShopFor(email, shop.code)) === shop.code;
  // A failure to open today's count (the stock feed or the database did not answer) is shown with its reason instead of
  // taking the page down or silently hiding the Start button.
  let countError = "";
  const count = canCount && asksToday
    ? await countView(shop.code, who).catch((e) => {
        console.error("[outlets/audit] count failed:", e instanceof Error ? e.message.slice(0, 200) : "unknown error");
        countError = "Today's count could not be opened just now: the stock list or the saved counts did not answer. Reload the page in a minute; nothing is lost.";
        return null;
      })
    : null;
  // Anyone else looking at today still opens today's cards, as the finance dashboard did, so the day is not blank.
  // A failure here only leaves the day without cards; the page still shows.
  if (!canCount && asksToday) await loadCountDay(shop.code, who).catch(() => null);
  let data: Awaited<ReturnType<typeof getOutletAudit>>;
  try {
    data = await getOutletAudit(shop.code, raw.date);
  } catch (e) {
    console.error("[outlets/audit] summary failed:", e instanceof Error ? e.message.slice(0, 200) : "unknown error");
    return (
      <Shell title="Stock count" email={email}>
        <div className="flex flex-wrap items-center gap-3">
          {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/audit?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : null}
        </div>
        {count ? <CountNotice flag={raw.e || (raw.saved ? "saved" : undefined)} left={raw.left} /> : null}
        {count ? <CountForm view={count} shop={shop.code} /> : null}
        <Card className="mt-4">
          <CardContent>
            {countError || "The saved counts could not be read just now, so this month's summary is not shown. Reload the page in a minute."}
          </CardContent>
        </Card>
      </Shell>
    );
  }
  const cards = slicePage(data.cards, readPage(raw.page));
  const due = data.deadline === "20:00" ? "8:00 pm" : "4:00 pm";
  const flag = raw.e || (raw.saved ? "saved" : undefined);

  // While today's count is still being typed, every row of the day's table would read "Not started" and "Hidden":
  // the same cards as the form above it. So the table waits until there is something to read.
  const typing = !!count && (count.status === "open" || count.status === "recount") && data.date === data.today;
  const nothingYet = data.cards.every((row) => row.counted == null);
  const notes = [count ? "" : "Today's count is typed in by the shop.", data.workingToday ? "" : "Today is not a count day."].filter(Boolean).join(" ");

  return (
    <Shell
      title="Stock count"
      email={email}
      info={<>Every working day the shop counts about {data.cardsPerDay} colour cards before {due}, one number for all sizes, floor and stock room together. The book quantity stays hidden until that card is finished. A card that is off is counted again by size, then needs a reason. Pieces only, plus the tag price of a finished difference. Cost is not on this page.</>}
    >
      <div className="max-w-screen-2xl">
      <div className="flex flex-wrap items-center gap-3">
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/audit?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : <h2 className="text-base font-semibold">{shop.name}</h2>}
        {notes ? <p className="text-sm text-muted-foreground">{notes}</p> : null}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Tile label={data.date === data.today ? "Today" : dayLabel(data.date)} value={label(data.status)} tone={STATUS_TONE[data.status]} detail={data.hidden ? `${data.hidden} cards still hide the book quantity` : data.cards.length ? "Every card on this day is finished" : ""} />
        <Tile label="On time this month" value={data.compliance == null ? "—" : data.compliance + "%"} bar={data.compliance} detail={`${data.onTime} on time · ${data.late} late · ${data.missed} missed`} />
        <Tile label="First count matched" value={data.accuracy == null ? "—" : data.accuracy + "%"} bar={data.accuracy} detail="Closed days only" />
        <Tile label="Round" value={data.round ? data.round.pct + "%" : "—"} bar={data.round ? data.round.pct : null} detail={data.round ? `Round ${data.round.no} · ${data.round.counted} of ${data.round.of} cards` : "Not started"} />
      </div>
      {data.explain ? <p className="mt-3 text-sm text-amber-700">{data.explain} {data.explain === 1 ? "day still needs" : "days still need"} a recount or a reason.</p> : null}

      {data.error ? <Card className="mt-4"><CardContent><ReadMore text={data.error} lines={2} /></CardContent></Card> : null}
      {countError ? <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">{countError}</AlertDescription></Alert> : null}
      <ReasonNotice flag={raw.e} />
      <ReasonBox shop={shop.code} need={data.needsReason} reasons={data.missedReasons} today={data.today} todayOpen={data.todayOpen} todayRemark={data.todayRemark} />
      {count ? <CountNotice flag={flag} left={raw.left} /> : null}
      {count ? <CountForm view={count} shop={shop.code} /> : null}
      {count && !own ? (
        <p className="mt-2 text-xs text-muted-foreground">You are counting for {shop.name} as head office. The count is saved under your name.</p>
      ) : null}
      {!canCount && data.date === data.today && data.workingToday ? (
        <p className="mt-4 text-sm text-muted-foreground">Only {shop.name}&apos;s own sign-in or head office can start and type today&apos;s count. Here it can only be watched.</p>
      ) : null}

      <h2 className="mt-8 text-base font-semibold">This month</h2>
      <div className="mt-3 flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
        {data.monthDays.map((day) => {
          const on = day.date === data.date;
          return (
            <Link key={day.date} href={`/outlets/audit?shop=${shop.code}&date=${day.date}`} aria-current={on ? "date" : undefined} className={cn(buttonVariants({ variant: on ? "default" : "outline" }), "h-auto min-w-24 flex-col items-start justify-start gap-0 px-3 py-2 text-left font-normal whitespace-normal")}>
              <span className={`block text-xs ${on ? "opacity-80" : "text-muted-foreground"}`}>{dayLabel(day.date)}</span>
              <span className={`block font-medium ${on ? "" : STATUS_TONE[day.status] || ""}`}>{label(day.status)}</span>
              {day.remark ? <span className="block max-w-40 truncate text-xs opacity-80" title={`${day.remark.reason}${day.remark.note ? ": " + day.remark.note : ""} (${day.remark.by})`}>✎ {day.remark.reason}</span> : day.needsReason ? <span className={`block text-xs ${on ? "" : "text-red-700"}`}>no reason yet</span> : null}
            </Link>
          );
        })}
      </div>

      {typing && nothingYet ? null : (
        <>
      <h2 className="mt-6 text-sm font-medium">{dayLabel(data.date)} <span className="font-normal text-muted-foreground">· {data.cards.length} cards</span></h2>
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Design</TableHead>
              <TableHead>Colour</TableHead>
              <TableHead className="text-right">Counted</TableHead>
              <TableHead className="text-right">Book</TableHead>
              <TableHead className="text-right">Difference</TableHead>
              <TableHead>Result</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {cards.rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell><span className="flex items-center gap-3"><ArticleThumb src={row.img} /><span>{row.design}{row.desc ? <span className="block text-muted-foreground">{row.desc}</span> : null}</span></span></TableCell>
                <TableCell>{row.colour}</TableCell>
                <TableCell className="text-right">{row.counted == null ? "—" : row.counted}</TableCell>
                <TableCell className="text-right">{row.expected == null ? "Hidden" : row.expected}</TableCell>
                <TableCell className={`text-right ${row.diff ? "font-medium text-amber-700" : ""}`}>{row.diff == null ? "—" : row.diff > 0 ? "+" + row.diff : row.diff}{row.tag != null ? <span className="block text-muted-foreground">{money(row.tag)}</span> : null}</TableCell>
                <TableCell>{label(row.status)}{row.sizes ? <span className="block text-muted-foreground">{row.sizes}</span> : null}</TableCell>
              </TableRow>
            ))}
            {!cards.total ? <TableRow><TableCell colSpan={6} className="text-muted-foreground">No cards for this day.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...cards} href={(n) => pageHref("/outlets/audit", { shop: shop.code, date: data.date }, n)} />
        </>
      )}
      {shops.length > 1 ? (
        <Disclosure key={String(!typing)} defaultOpen={!typing} className="mt-8" triggerClassName="text-base font-semibold" summary={asksToday ? "All shops today" : "All shops"}>
          <AllShopsAudit codes={shops.map((item) => item.code)} current={shop.code} date={raw.date || ""} />
        </Disclosure>
      ) : null}
      </div>
    </Shell>
  );
}

// Good, watch and bad read at a glance on the day chips and the Today tile.
const STATUS_TONE: Record<string, string> = {
  on_time: "text-emerald-700",
  late: "text-amber-700",
  recount: "text-amber-700",
  explain: "text-amber-700",
  incomplete: "text-amber-700",
  missed: "text-red-700",
};

/** `bar`: a 0 to 100 share, drawn as a thin line under the figure (green from 80, amber from 50, red below). */
function Tile({ label: name, value, detail, tone, bar }: { label: string; value: string; detail?: string; tone?: string; bar?: number | null }) {
  const fill = bar == null ? "" : bar >= 80 ? "bg-emerald-600" : bar >= 50 ? "bg-amber-500" : "bg-red-600";
  return (
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{name}</p>
        <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone || ""}`}>{value}</p>
        {bar == null ? null : (
          <Progress value={Math.max(0, Math.min(100, bar))} className="mt-2" trackClassName="h-1.5" indicatorClassName={`chart-grow-x rounded-full ${fill}`} aria-hidden />
        )}
        {detail ? <p className="mt-2 text-xs text-muted-foreground sm:text-sm">{detail}</p> : null}
      </CardContent>
    </Card>
  );
}
