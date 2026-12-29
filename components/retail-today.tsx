// The top of the Retail page, as on the finance dashboard's retail page: today against the day's target, the month's
// pace by territory, each shop today with its zone split, the red-table best sellers, and where the ASM goes today.
// Server component. The numbers come from the sale board (lib/live/retail-sale.ts) and the store visits
// (lib/live/retail-visits.ts); the full views stay on /retail/sale and /retail/visits.
import { Info } from "@/components/info";
import type { AreaLink, RetailSale, SaleShop, VisitShop } from "@/lib/types";
import Link from "next/link";
import { ReadMore } from "@/components/read-more";
import { DayChart } from "@/components/retail-day-chart";
import { LinkTabs } from "@/components/link-tabs";
import { SaleStopped } from "@/components/sale-board";
import { campaignLive } from "@/lib/sale-campaign";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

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

function pctOf(part: number, whole: number | null) {
  return whole != null && whole > 0 ? Math.round((100 * part) / whole) : null;
}

function zoneText(shop: SaleShop) {
  if (!shop.zones) return "—";
  return `Red ${shop.zones.red}% · Buy 2 Get 1 ${shop.zones.b2g1}% · Full ${shop.zones.full}%${shop.zones.other ? ` · Other ${shop.zones.other}%` : ""}`;
}

/** Today's sales board. `sale` is null when the board could not be read (the reason is in `error`). `areas` are the
 *  All shops / territory links (empty when the viewer has one territory or fewer). */
export function RetailTodayBoard({ sale, error, areas = [] }: { sale: RetailSale | null; error: string; areas?: AreaLink[] }) {
  if (!sale) {
    return (
      <section className="mt-4">
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Today</h2>
        <Card className="mt-2">
          <CardContent>
            {error || "Today's sales board is not available."} <Link href="/retail/sale" className="underline">Open the sale board</Link>
          </CardContent>
        </Card>
      </section>
    );
  }
  const network = sale.network;
  // the zone split and the red tables belong to the campaign: they go when none is live
  const live = campaignLive(sale);
  const span = sale.preview ? "last 14 days" : "month so far";
  const lastDays = sale.days.slice(-7).reverse();
  return (
    <section className="mt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Today · {sale.today}</h2>
        <Link href="/retail/sale" className="text-sm underline">Full sale board</Link>
      </div>
      <ReadMore text="Sales are after returns and include GST. Gift-card redemptions are out. Pace is the month so far against the target up to yesterday." lines={2} className="mt-1 text-sm text-muted-foreground" />
      <SaleStopped data={sale} />
      {areas.length ? <LinkTabs label="Area" items={areas} className="mt-3" /> : null}
      <div className="mt-3 grid grid-cols-2 gap-3 xl:grid-cols-3">
        <Tile label="All shops · today" value={money(network.todayNet)} detail={network.todayTarget == null ? "No target yet" : `of ${money(network.todayTarget)} · ${rate(network.todayPct)}`} tone={tone(network.todayPct)} />
        <Tile label="Bills today" value={num.format(network.bills)} detail={`Average bill ${money(network.atv)} · ${network.upt == null ? "—" : network.upt} items a bill`} />
        <Tile label={`Shops · ${span}`} value={money(network.monthNet)} detail={network.monthTarget == null ? "No target yet" : `of ${money(network.monthTarget)} · pace ${rate(network.pace)}`} tone={tone(network.pace)} />
        {sale.scoped ? null : <Tile label={`Online · ${span}`} value={money(network.onlineNet)} detail={network.onlineTarget == null ? `${num.format(network.onlineOrders)} orders` : `of ${money(network.onlineTarget)} · pace ${rate(network.onlinePace)}`} tone={tone(network.onlinePace)} />}
        {network.need != null ? <Tile label="Shops need a day" value={money(network.need)} detail="For the rest of the month" /> : null}
        {!sale.scoped && network.totalTarget != null ? <Tile label="Total month" value={money(network.totalNet)} detail={`of ${money(network.totalTarget)} shops and online`} /> : null}
      </div>
      {sale.territories.length ? (
        <div className="mt-3 grid grid-cols-2 gap-3">
          {sale.territories.map((row) => (
            <Tile key={row.key} label={`${row.label} · ${span}`} value={money(row.monthNet)} detail={row.monthTarget == null ? `${row.shops} shops` : `of ${money(row.monthTarget)} · pace ${rate(row.pace)}`} tone={tone(row.pace)} />
          ))}
        </div>
      ) : null}

      <h3 className="mt-6 text-sm font-medium">Each shop today</h3>
      <ReadMore text={`Today's sales against the shop's day target.${live ? " The zone split is the share of the shop's sales from the red tables, Buy 2 Get 1 and full price." : ""}`} lines={2} className="mt-1 text-sm text-muted-foreground" />
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                {["Shop", "Today", "Target", "Of target", "Bills", "Month", "Pace", ...(live ? ["Zone split"] : [])].map((head, index) => (
                  <TableHead key={head} className={index ? "text-right" : undefined}>{head}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {sale.shops.map((shop) => (
                <TableRow key={shop.code}>
                  <TableCell>{shop.name}</TableCell>
                  <TableCell className="text-right">{money(shop.today.net)}</TableCell>
                  <TableCell className="text-right">{money(shop.today.target)}</TableCell>
                  <TableCell className={`text-right ${tone(shop.today.pct)}`}>{rate(shop.today.pct)}</TableCell>
                  <TableCell className="text-right">{num.format(shop.today.bills)}</TableCell>
                  <TableCell className="text-right">{money(shop.month.net)}</TableCell>
                  <TableCell className={`text-right ${tone(shop.month.pace)}`}>{rate(shop.month.pace)}</TableCell>
                  {live ? <TableCell className="text-right">{zoneText(shop)}</TableCell> : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className={cn("mt-6 grid gap-6", live && "lg:grid-cols-2")}>
        <div>
          <h3 className="text-sm font-medium">{sale.scoped && areas.some((item) => item.current && item.label !== "All shops") ? `${areas.find((item) => item.current)?.label}, day by day` : "All shops, day by day"}</h3>
          <ReadMore text={`Sales after returns, incl. GST, each day of the ${span}. The line on a bar is that day's target. The table is the last seven days: green is on target, amber within 15%, red below.`} lines={2} className="mt-1 text-sm text-muted-foreground" />
          <DayChart days={sale.days} />
          <Card className="mt-2 py-0">
            <CardContent className="px-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    {["Day", "Sales", "Target", "Of target", "Bills"].map((head, index) => (
                      <TableHead key={head} className={index ? "text-right" : undefined}>{head}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lastDays.map((row) => {
                    const hit = pctOf(row.net, row.target);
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
                  {!lastDays.length ? <TableRow><TableCell colSpan={5} className="text-muted-foreground">No days yet.</TableCell></TableRow> : null}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
        {live ? (
          <div>
            <h3 className="text-sm font-medium">Red tables · best sellers</h3>
            <ReadMore text={`Units sold since launch.${sale.scoped ? "" : ` Red stock at the central warehouse ${num.format(sale.redCentral)}, online ${num.format(sale.redEcom)}.`}`} lines={2} className="mt-1 text-sm text-muted-foreground" />
            <Card className="mt-2 py-0">
              <CardContent className="px-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {["Design", "Product", "Table price", "Sold", "Left"].map((head, index) => (
                        <TableHead key={head} className={index > 1 ? "text-right" : undefined}>{head}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sale.top.slice(0, 10).map((row) => (
                      <TableRow key={row.design}>
                        <TableCell>{row.design}</TableCell>
                        <TableCell>{row.name || "—"}</TableCell>
                        <TableCell className="text-right">{row.price ? money(row.price) : "—"}</TableCell>
                        <TableCell className="text-right">{num.format(row.sold)}</TableCell>
                        <TableCell className="text-right">{num.format(row.onhand)}</TableCell>
                      </TableRow>
                    ))}
                    {!sale.top.length ? <TableRow><TableCell colSpan={5} className="text-muted-foreground">Nothing yet.</TableCell></TableRow> : null}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** The shop checks, as the finance dashboard's Retail → Shop checks tab: each one is its own page here. */
export function ShopChecks() {
  const links = [
    { href: "/retail/visits", label: "Store visits" },
    { href: "/retail/requests", label: "Requests" },
    { href: "/retail/audit", label: "Stock audit" },
    { href: "/retail/ops", label: "Daily ops" },
    { href: "/retail/moves", label: "Stock moves" },
  ];
  return (
    <nav aria-label="Shop checks" className="mt-4 flex flex-wrap items-center gap-2">
      <span className="text-sm text-muted-foreground">Shop checks:</span>
      {links.map((item) => (
        <Link key={item.href} href={item.href} className={cn(buttonVariants({ variant: "outline" }), "rounded-full px-3 font-normal")}>
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * "Where to go today": every shop the ASM may visit, most in need first, with the link that starts the visit on the
 * shop's walk page. `shops` is null when the visit board could not be read; `error` then says why, and each shop's walk
 * page is still linked so the visit can go ahead.
 */
export function WhereToGo({ shops, today, error, fallback }: { shops: VisitShop[] | null; today: string; error: string; fallback: { code: string; name: string }[] }) {
  if (!shops) {
    return (
      <section className="mt-6">
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Where to go today</h2>
        <Card className="mt-2">
          <CardContent>
            {error || "The store visits are not available just now."} Start a visit from the shop&apos;s walk page:
          </CardContent>
        </Card>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-sm">
          {fallback.map((item) => (
            <Link key={item.code} href={`/outlets/walk?shop=${item.code}#asm-visit`} className="underline">{item.name}</Link>
          ))}
        </div>
      </section>
    );
  }
  if (!shops.length) return null;
  const visited = shops.filter((row) => !row.due).length;
  return (
    <section className="mt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Where to go today</h2>
        <Link href="/retail/visits" className="text-sm underline">All store visits</Link>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">This week {visited} of {shops.length} visited. <Info>Every shop at least once a week. Ranked by what needs a visit most. The visit runs on the shop&apos;s walk page, with the phone&apos;s location on, inside the shop.</Info></p>
      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shops.map((row) => {
          const state = row.week.find((cell) => cell.date === today)?.state || "none";
          return (
            <Card key={row.code} className={row.due ? "ring-red-300" : undefined}>
              <CardContent>
                <div className="flex items-start justify-between gap-3">
                  <p className="text-base font-medium">{row.name}</p>
                  <span className={row.due ? "text-sm text-red-700" : "text-sm text-emerald-700"}>{row.due ? "Due" : "Visited this week"}</span>
                </div>
                <ReadMore text={row.why} lines={2} className="mt-2 text-sm text-muted-foreground" />
                <div className="mt-3">
                  {state === "done" ? (
                    <p className="text-sm font-medium text-emerald-700">Visited today ✓</p>
                  ) : (
                    <Link href={`/outlets/walk?shop=${row.code}#asm-visit`} className={cn(buttonVariants({ size: "lg" }), "px-3")}>
                      {state === "started" ? "Continue the visit" : "Start the visit here"}
                    </Link>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </section>
  );
}

function Tile({ label, value, detail, tone: toneClass }: { label: string; value: string; detail: string; tone?: string }) {
  return (
    <Card>
      <CardContent>
        <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className="mt-1 text-lg font-medium tabular-nums">{value}</div>
        <div className={`mt-1 text-sm text-muted-foreground ${toneClass || ""}`}>{detail}</div>
      </CardContent>
    </Card>
  );
}
