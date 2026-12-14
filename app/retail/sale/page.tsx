import type { RetailSale, SaleShop } from "@/lib/types";
import { requireModule } from "@/lib/access";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConfigured } from "@/lib/api/gtech";
import { getRetailSale } from "@/lib/live/retail-sale";
import { scopedCodes } from "@/lib/access-shops";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(value: number | null) {
  if (value == null) return "—";
  return "Rs " + pkr.format(Math.round(value));
}

function rate(value: number | null) {
  return value == null ? "—" : value + "%";
}

function tone(value: number | null) {
  if (value == null) return "";
  return value >= 100 ? "text-emerald-700" : value >= 85 ? "text-amber-700" : "text-red-700";
}

export default async function RetailSalePage({
  searchParams,
}: {
  searchParams: Promise<{ area?: string; day?: string }>;
}) {
  const email = await requireModule("retail");
  const q = await searchParams;
  let error = "";
  let data: RetailSale | null = null;
  if (!dbConfigured()) error = "The database login is not set.";
  else {
    try {
      data = await getRetailSale(await scopedCodes(email));
      if (!data) error = "The sale setup is missing.";
    } catch (e) {
      error = e instanceof Error && e.message === "missing-db-env" ? "The database login is not set." : "GTech did not answer.";
    }
  }
  const area = data?.territories.some((row) => row.key === q.area) ? String(q.area) : "";
  const href = (next: string) => (next ? `/retail/sale?area=${next}` : "/retail/sale");

  return (
    <Shell title={data?.name || "Red November"} email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {data ? (
          <NavMenu
            label="Area"
            items={[
              { href: href(""), label: "All shops", current: !area },
              ...data.territories.map((row) => ({ href: href(row.key), label: row.label, current: area === row.key })),
            ]}
          />
        ) : null}
      </div>
      {error ? <p className="mt-4 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10">{error}</p> : null}
      {data ? <Board data={data} area={area} dayPage={readPage(q.day)} /> : null}
    </Shell>
  );
}

function Board({ data, area, dayPage }: { data: RetailSale; area: string; dayPage: number }) {
  const shops = area ? data.shops.filter((shop) => shop.territory === area) : data.shops;
  const days = slicePage(data.days, dayPage);
  const network = data.network;
  const banner = data.preview
    ? `Preview. The sale starts ${data.launch}. Targets begin ${data.from}. Until then this is the last two weeks of sales, with no targets.`
    : data.closed
      ? `${data.name} ended ${data.to}.`
      : data.daysToLaunch > 0
        ? `${data.name} starts ${data.launch}. ${data.daysToLaunch} ${data.daysToLaunch === 1 ? "day" : "days"} to go. Days before launch count at three quarters of that weekday’s weight.`
        : `${data.name} · ${data.today}${data.daysLeft != null ? ` · ${data.daysLeft} ${data.daysLeft === 1 ? "day" : "days"} left in the month` : ""}. Days before ${data.launch} count at three quarters of that weekday’s weight.`;
  return (
    <>
      <ReadMore text={`${banner} Sales are after returns and include GST. Gift-card redemptions are out.`} lines={2} className="mt-4 text-sm text-muted-foreground" />
      <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="All shops · today" value={money(network.todayNet)} detail={network.todayTarget == null ? "No target yet" : `of ${money(network.todayTarget)} · ${rate(network.todayPct)}`} tone={tone(network.todayPct)} />
        <Stat label="Bills today" value={num.format(network.bills)} detail={`Average bill ${money(network.atv)} · ${network.upt == null ? "—" : network.upt} items a bill`} />
        <Stat label={data.preview ? "Shops · last 14 days" : "Shops · month so far"} value={money(network.monthNet)} detail={network.monthTarget == null ? `${num.format(data.shops.reduce((sum, shop) => sum + shop.month.bills, 0))} bills` : `of ${money(network.monthTarget)} · pace ${rate(network.pace)}`} tone={tone(network.pace)} />
        {data.scoped ? null : <Stat label={data.preview ? "Online · last 14 days" : "Online · month so far"} value={money(network.onlineNet)} detail={network.onlineTarget == null ? `${num.format(network.onlineOrders)} orders` : `of ${money(network.onlineTarget)} · pace ${rate(network.onlinePace)}`} tone={tone(network.onlinePace)} />}
        {network.need != null ? <Stat label="Shops need a day" value={money(network.need)} detail="For the rest of this month" /> : null}
        {!data.scoped && network.totalTarget != null ? <Stat label="Shops and online" value={money(network.totalNet)} detail={`of ${money(network.totalTarget)}`} /> : null}
      </section>
      {data.territories.length ? (
        <section className="mt-4 grid gap-3 sm:grid-cols-2">
          {data.territories.map((row) => (
            <Stat key={row.key} label={`${row.label} · ${data.preview ? "last 14 days" : "month so far"}`} value={money(row.monthNet)} detail={row.monthTarget == null ? `${row.shops} shops` : `of ${money(row.monthTarget)} · pace ${rate(row.pace)}`} tone={tone(row.pace)} />
          ))}
        </section>
      ) : null}
      <Morning shops={shops} preview={data.preview} />
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">All shops, day by day</h2>
      <ReadMore text="Green is on the day’s target, amber is within 15%, red is below. The day list is every shop, even when an area is selected." lines={2} className="mt-1 text-sm text-muted-foreground" />
      <DayBars days={data.days} />
      <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Day", "Sales", "Target", "Of target", "Bills"].map((head, index) => (
                <TableHead key={head} className={index ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {days.rows.map((row) => {
              const hit = row.target ? pctOf(row.net, row.target) : null;
              return (
                <TableRow key={row.day}>
                  <TableCell>{row.day}</TableCell>
                  <TableCell className="text-right">{money(row.net)}</TableCell>
                  <TableCell className="text-right">{money(row.target)}</TableCell>
                  <TableCell className={`text-right ${tone(hit)}`}>{rate(hit)}</TableCell>
                  <TableCell className="text-right">{num.format(row.bills)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <Pager {...days} href={(n) => pageHref("/retail/sale", { area: area || undefined }, n, "day")} />
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">By shop</h2>
      <ReadMore text="Sorted by pace: the month so far against the target up to yesterday. The zone split is that shop’s sales. Red sold is units since launch. Red left is pieces still in the shop." lines={2} className="mt-1 text-sm text-muted-foreground" />
      <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Shop", "Today", "Target", "Of target", "Bills", "Avg bill", "Items", "Month", "Pace", "Need a day", "Zone split", "Red sold", "Red left", "Red sold %"].map((head, index) => (
                <TableHead key={head} className={index ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shops.map((shop) => <ShopRow key={shop.code} shop={shop} />)}
          </TableBody>
        </Table>
      </div>
      <section className="mt-8 grid gap-6 lg:grid-cols-2">
        <div>
          <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Red tables · best sellers</h2>
          <ReadMore text={`Units sold since launch. ${data.scoped ? "" : `Red stock at the central warehouse ${num.format(data.redCentral)}, online ${num.format(data.redEcom)}.`}`} lines={2} className="mt-1 text-sm text-muted-foreground" />
          <Designs rows={data.top} />
        </div>
        <div>
          <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Red tables · slowest</h2>
          <ReadMore text="Thirty or more pieces left, and the lowest share sold. Candidates to swap on Monday or move to the accessory bins." lines={2} className="mt-1 text-sm text-muted-foreground" />
          <Designs rows={data.slow} />
        </div>
      </section>
      {data.visits.length ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">This week’s visits</h2>
          <ReadMore text={`Every shop at least once. The shops furthest behind their pace get a second visit${data.preview ? ", and before launch the biggest targets do" : ""}. A second visit is not the next day.`} lines={2} className="mt-1 text-sm text-muted-foreground" />
          <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  {["Area", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((head, index) => (
                    <TableHead key={head} className={index ? undefined : undefined}>{head}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.visits.map((row) => (
                  <TableRow key={row.area}>
                    <TableCell>{row.area}</TableCell>
                    {row.days.map((name, index) => <TableCell key={row.area + index}>{name}</TableCell>)}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}
      <ReadMore text="Online is orders typed into the till system. Sunday’s orders are usually entered on Monday, so one online day can look empty while the month total holds. The online page is the Shopify total." lines={3} className="mt-4 text-sm text-muted-foreground" />
    </>
  );
}

function Morning({ shops, preview }: { shops: SaleShop[]; preview: boolean }) {
  if (preview) return null;
  const lines: { weight: number; text: string }[] = [];
  for (const shop of shops) {
    if (shop.yesterday.pct != null && shop.yesterday.pct < 85) {
      lines.push({ weight: 3, text: `${shop.name}: yesterday ${money(shop.yesterday.net)} against ${money(shop.yesterday.target)} (${shop.yesterday.pct}%). Call the manager about what went wrong and the plan for today.` });
    }
    if (shop.month.pace != null && shop.month.pace < 90) {
      lines.push({ weight: 2, text: `${shop.name}: ${shop.month.pace}% of the month’s pace. Needs ${money(shop.month.need)} a day from here.` });
    }
  }
  lines.sort((a, b) => b.weight - a.weight);
  return (
    <>
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">This morning</h2>
      {lines.length ? (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          {lines.slice(0, 12).map((line) => <li key={line.text}>{line.text}</li>)}
        </ul>
      ) : <p className="mt-2 text-sm text-emerald-700">Nothing urgent on pace.</p>}
    </>
  );
}

/** Bars for every day of the sale, as on the old board: green on the day's target, amber within 15%, red below, a tick at the target. */
function DayBars({ days }: { days: { day: string; net: number; target: number | null }[] }) {
  const top = Math.max(1, ...days.map((row) => Math.max(row.net, row.target ?? 0)));
  return (
    <div className="mt-2 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <div className="flex h-44 items-end gap-1">
        {days.map((row) => {
          const hit = row.target ? row.net / row.target : null;
          const color = hit == null ? "bg-muted-foreground/40" : hit >= 1 ? "bg-emerald-600" : hit >= 0.85 ? "bg-amber-500" : "bg-red-600";
          return (
            <div key={row.day} className="relative flex h-full flex-1 items-end" title={`${row.day}: ${money(row.net)}${row.target ? ` of ${money(row.target)}` : ""}`}>
              <div className={`w-full rounded-t ${color}`} style={{ height: `${Math.max(1, (row.net / top) * 100)}%` }} />
              {row.target ? <div className="absolute inset-x-0 h-px bg-foreground" style={{ bottom: `${(row.target / top) * 100}%` }} /> : null}
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex gap-1 text-[10px] text-muted-foreground">
        {days.map((row) => <span key={row.day} className="flex-1 text-center">{row.day.slice(8, 10)}</span>)}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Bars = sales of each day. Green on or above the day&apos;s target, amber within 15%, red below. The line is the day&apos;s target.</p>
    </div>
  );
}

function ShopRow({ shop }: { shop: SaleShop }) {
  const zones = shop.zones ? `Red ${shop.zones.red}% · Buy 2 Get 1 ${shop.zones.b2g1}% · Full ${shop.zones.full}%${shop.zones.other ? ` · Other ${shop.zones.other}%` : ""}` : "—";
  return (
    <TableRow>
      <TableCell>
        {shop.name}
        {shop.rank ? <div className="text-xs text-muted-foreground">#{shop.rank} by pace</div> : null}
      </TableCell>
      <TableCell className="text-right">{money(shop.today.net)}</TableCell>
      <TableCell className="text-right">{money(shop.today.target)}</TableCell>
      <TableCell className={`text-right ${tone(shop.today.pct)}`}>{rate(shop.today.pct)}</TableCell>
      <TableCell className="text-right">{num.format(shop.today.bills)}</TableCell>
      <TableCell className="text-right">{money(shop.today.atv)}</TableCell>
      <TableCell className="text-right">{shop.today.upt == null ? "—" : shop.today.upt}</TableCell>
      <TableCell className="text-right">{money(shop.month.net)}</TableCell>
      <TableCell className={`text-right ${tone(shop.month.pace)}`}>{rate(shop.month.pace)}</TableCell>
      <TableCell className="text-right">{money(shop.month.need)}</TableCell>
      <TableCell className="text-right">{zones}</TableCell>
      <TableCell className="text-right">{num.format(shop.redSold)}</TableCell>
      <TableCell className="text-right">{num.format(shop.redLeft)}</TableCell>
      <TableCell className="text-right">{rate(shop.sellThrough)}</TableCell>
    </TableRow>
  );
}

function Designs({ rows }: { rows: RetailSale["top"] }) {
  return (
    <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
      <Table>
        <TableHeader>
          <TableRow>
            {["Design", "Product", "Table price", "Sold", "Left"].map((head, index) => (
              <TableHead key={head} className={index > 1 ? "text-right" : undefined}>{head}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length ? rows.map((row) => (
            <TableRow key={row.design}>
              <TableCell>{row.design}</TableCell>
              <TableCell>{row.name || "—"}</TableCell>
              <TableCell className="text-right">{row.price ? money(row.price) : "—"}</TableCell>
              <TableCell className="text-right">{num.format(row.sold)}</TableCell>
              <TableCell className="text-right">{num.format(row.onhand)}</TableCell>
            </TableRow>
          )) : (
            <TableRow><TableCell colSpan={5} className="text-muted-foreground">Nothing yet.</TableCell></TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}

function Stat({ label, value, detail, tone: toneClass }: { label: string; value: string; detail: string; tone?: string }) {
  return (
    <div className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-medium">{value}</div>
      <div className={`mt-1 text-sm text-muted-foreground ${toneClass || ""}`}>{detail}</div>
    </div>
  );
}

function pctOf(part: number, whole: number) {
  return whole > 0 ? Math.round((100 * part) / whole) : null;
}
