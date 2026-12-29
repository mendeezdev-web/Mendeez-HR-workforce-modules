// The sale scoreboard laid out as the old app's Red November / Winter Sale board (finance-dashboard lib/rednov.js):
// a red banner, compact tiles with coloured percentage pills, South / Central chips with their own tiles, the day-by-day
// bar chart, the By shop table with a zone-split bar, the red-table best and slowest sellers, and the build line.
// SaleShopCard is the old My Outlet card for one shop. Server components only: the chips are link tabs.
import type { CSSProperties } from "react";
import type { RetailSale, SaleShop } from "@/lib/types";
import { LinkTabs } from "@/components/link-tabs";
import { campaignLive } from "@/lib/sale-campaign";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Mon 14 Dec" */
export function dayLabel(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  const x = new Date(day + "T00:00:00Z");
  return `${DOW[x.getUTCDay()]} ${x.getUTCDate()} ${MON[x.getUTCMonth()]}`;
}

/** Rupees in full, as the old board's hover text and design tables */
export function rs(value: number | null | undefined) {
  return value == null ? "—" : "Rs " + Math.round(value).toLocaleString("en-US");
}

/** The old board's compact figure: 5.43M, 182k, 950 */
export function k(value: number | null | undefined) {
  if (value == null) return "—";
  const a = Math.abs(value);
  return a >= 1e6 ? (value / 1e6).toFixed(2) + "M" : a >= 1e3 ? Math.round(value / 1e3) + "k" : String(Math.round(value));
}

function pc(value: number | null | undefined) {
  return value == null ? "—" : `${value}%`;
}

export function Pill({ value }: { value: number | null | undefined }) {
  const tone =
    value == null
      ? "bg-transparent text-muted-foreground"
      : value >= 100
        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
        : value >= 85
          ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
          : "bg-red-500/15 text-red-700 dark:text-red-400";
  return <Badge variant="secondary" className={`min-w-10 rounded-md px-1.5 font-bold tabular-nums ${tone}`}>{pc(value)}</Badge>;
}

/** What is still to sell this month to reach the target, and its share of the target. Null when there is no target. */
function remaining(net: number, target: number | null | undefined) {
  if (!target) return null;
  const left = Math.max(0, target - net);
  return { left, pct: ((100 * left) / target).toFixed(1) + "%" };
}

function Tile({ label, value, children }: { label: string; value: React.ReactNode; children?: React.ReactNode }) {
  return (
    <Card className="py-0">
      <CardContent className="px-3 py-2.5">
        <div className="text-[10.5px] uppercase tracking-wider text-muted-foreground">{label}</div>
        <div className="mt-0.5 text-xl font-extrabold tabular-nums">{value}</div>
        {children ? <div className="mt-0.5 text-xs text-muted-foreground">{children}</div> : null}
      </CardContent>
    </Card>
  );
}

function Panel({ title, sub, children }: { title: string; sub?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-3">
      <Card className="h-full py-0">
        <CardContent className="px-4 py-3.5">
          <div className="text-sm font-bold">{title}</div>
          {sub ? <div className="mb-2.5 mt-0.5 text-xs text-muted-foreground">{sub}</div> : null}
          {children}
        </CardContent>
      </Card>
    </section>
  );
}

const ZONE = { red: "#ff5c5c", b2g1: "#7f9cf5", full: "#8b95a8" };

function ZoneKey({ zones }: { zones?: SaleShop["zones"] }) {
  const item = (color: string, label: string, value?: number) => (
    <span className="whitespace-nowrap">
      <i className="ml-2.5 mr-1 inline-block size-2.5 rounded-sm align-[-1px]" style={{ background: color }} />
      {label}
      {value != null ? ` ${value}%` : ""}
    </span>
  );
  return (
    <span className="text-[11px] text-muted-foreground">
      {item(ZONE.red, "red tables", zones?.red)}
      {item(ZONE.b2g1, "Buy 2 Get 1", zones?.b2g1)}
      {item(ZONE.full, "full price", zones?.full)}
    </span>
  );
}

export function ZoneBar({ zones }: { zones: SaleShop["zones"] }) {
  if (!zones) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="chart-wipe flex h-2 min-w-[90px] overflow-hidden rounded bg-muted" title={`red ${zones.red}% · Buy 2 Get 1 ${zones.b2g1}% · full price ${zones.full}%`}>
      <i className="block h-full" style={{ width: `${zones.red || 0}%`, background: ZONE.red }} />
      <i className="block h-full" style={{ width: `${zones.b2g1 || 0}%`, background: ZONE.b2g1 }} />
      <i className="block h-full" style={{ width: `${zones.full || 0}%`, background: ZONE.full }} />
    </div>
  );
}

/** The campaign's banner: only while it is live, and never with its end date. */
export function SaleBanner({ data }: { data: RetailSale }) {
  if (!campaignLive(data)) return null;
  return (
    <Alert className="mb-3 border-red-500/35 bg-red-500/10 px-3">
      <AlertDescription className="text-[13px] text-inherit">
        <b className="text-red-600 dark:text-red-400">{data.name || "The sale"}</b> — {dayLabel(data.today)}
      </AlertDescription>
    </Alert>
  );
}

/** The board holds its day at the setup's last day once that has passed, so the figures under "Today" are not today's. */
export function SaleStopped({ data }: { data: RetailSale }) {
  if (!data.closed) return null;
  return (
    <Alert variant="warning" role="status" className="mt-3 mb-3 px-3">
      <AlertDescription className="text-[13px] text-inherit">These are not today&apos;s figures. The page stands still until head office renews the sale setup.</AlertDescription>
    </Alert>
  );
}

export function SaleNetworkTiles({ data }: { data: RetailSale }) {
  const N = data.network;
  const span = data.preview ? "last 14 days" : "month so far";
  const bills = data.shops.reduce((sum, shop) => sum + shop.month.bills, 0);
  const perDay = data.days.length ? Math.round(bills / data.days.length) : 0;
  const togo = remaining(N.monthNet, N.monthTarget);
  return (
    <div className="mb-3 grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2.5">
      <Tile label="All shops · today" value={k(N.todayNet)}>
        {N.todayTarget ? (
          <>
            of {k(N.todayTarget)} <Pill value={N.todayPct} />
          </>
        ) : (
          "no target yet"
        )}
      </Tile>
      <Tile label="Bills today" value={N.bills}>
        avg bill {rs(N.atv)} · {N.upt == null ? "—" : N.upt} items a bill
      </Tile>
      <Tile label={`Shops · ${span}`} value={k(N.monthNet)}>
        {N.monthTarget ? (
          <>
            of {k(N.monthTarget)} · pace <Pill value={N.pace} />
          </>
        ) : (
          `${perDay} bills a day`
        )}
      </Tile>
      {togo ? (
        <Tile label="Shops · remaining target" value={k(togo.left)}>
          {togo.left ? (
            <>
              <b className="text-foreground tabular-nums">{togo.pct}</b> of {k(N.monthTarget)} still to sell
            </>
          ) : (
            "month target reached"
          )}
        </Tile>
      ) : null}
      {data.scoped ? null : (
        <Tile label={`Online · ${span}`} value={k(N.onlineNet)}>
          {N.onlineTarget ? (
            <>
              of {k(N.onlineTarget)} · pace <Pill value={N.onlinePace} />
            </>
          ) : (
            `${N.onlineOrders} orders`
          )}
        </Tile>
      )}
      {N.need != null ? (
        <Tile label="Shops need a day" value={k(N.need)}>
          for the rest of the month
        </Tile>
      ) : null}
      {!data.scoped && N.totalTarget ? (
        <Tile label="Total month" value={k(N.totalNet)}>
          of {k(N.totalTarget)} shops + online
        </Tile>
      ) : null}
    </div>
  );
}

/** The South / Central chips and one tile per territory. `href(key)` builds the link; "" is All shops. */
export function SaleTerritories({ data, current, href }: { data: RetailSale; current: string; href: (key: string) => string }) {
  if (!data.territories.length) return null;
  const chips = [{ key: "", label: "All shops" }, ...data.territories.map((row) => ({ key: row.key, label: row.label }))];
  return (
    <>
      <LinkTabs label="Territory" className="mt-0 mb-2.5" items={chips.map((chip) => ({ href: href(chip.key), label: chip.label, current: current === chip.key }))} />
      <div className="mb-3 grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2.5">
        {data.territories.map((row) => {
          const togo = remaining(row.monthNet, row.monthTarget);
          return (
          <Tile key={row.key} label={`${row.label} · ${data.preview ? "last 14 days" : "month so far"}`} value={k(row.monthNet)}>
            {row.monthTarget ? (
              <>
                of {k(row.monthTarget)} · pace <Pill value={row.pace} />
              </>
            ) : (
              `${row.shops} shops`
            )}
            {togo ? (
              <div className="mt-0.5">
                {togo.left ? <>Remaining <b className="text-foreground tabular-nums">{k(togo.left)} · {togo.pct}</b></> : "Month target reached"}
              </div>
            ) : null}
            {data.territories.length > 1 && data.network.monthNet > 0 ? (
              <div className="mt-0.5">
                <b className="text-foreground tabular-nums">{((100 * row.monthNet) / data.network.monthNet).toFixed(1)}%</b> of all shops&apos; sales
              </div>
            ) : null}
          </Tile>
          );
        })}
      </div>
    </>
  );
}

/** The old board's bar chart: a bar a day (green at or above target, amber within 15%, red below), a tick at the target. */
export function SaleChart({ series }: { series: { day: string; net: number; target: number | null }[] }) {
  if (!series.length) return null;
  const W = 680;
  const H = 150;
  const P = 26;
  const n = series.length;
  const bw = Math.max(4, Math.floor((W - P) / n) - 3);
  const max = Math.max(1, ...series.map((s) => Math.max(s.net || 0, s.target || 0)));
  const y = (v: number) => H - 18 - (v / max) * (H - 30);
  const every = Math.ceil(n / 10);
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Daily sales against target" className="text-muted-foreground">
        <text x="0" y="12" fill="currentColor" fontSize="10">{k(max)}</text>
        {series.map((s, i) => {
          const x = P + i * ((W - P) / n);
          const color = s.target ? (s.net >= s.target ? "#00d4aa" : s.net >= 0.85 * s.target ? "#ffb547" : "#ff5c5c") : "#7f9cf5";
          const top = y(Math.max(0, s.net || 0));
          return (
            <g key={s.day}>
              <rect x={x.toFixed(1)} y={top.toFixed(1)} width={bw} height={Math.max(0, H - 18 - top).toFixed(1)} rx="2" fill={color} opacity=".85" className="chart-grow-y" style={{ "--i": i } as CSSProperties}>
                <title>{`${dayLabel(s.day)}: ${rs(s.net)}${s.target ? ` of ${rs(s.target)}` : ""}`}</title>
              </rect>
              {s.target ? <line x1={x.toFixed(1)} x2={(x + bw).toFixed(1)} y1={y(s.target).toFixed(1)} y2={y(s.target).toFixed(1)} stroke="currentColor" className="chart-fade text-foreground" strokeWidth="2" /> : null}
              {i % every === 0 ? (
                <text x={(x + bw / 2).toFixed(1)} y={H - 4} textAnchor="middle" fill="currentColor" fontSize="10">
                  {Number(s.day.slice(8, 10))}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <div className="text-[11px] text-muted-foreground">Bars = sales a day (green at or above target, amber within 15%, red below) · tick = that day&apos;s target</div>
    </>
  );
}

export function SaleDayPanel({ data }: { data: RetailSale }) {
  return (
    <Panel title="All shops, day by day" sub="Sales after returns, incl. GST.">
      <SaleChart series={[...data.days].reverse()} />
    </Panel>
  );
}

const TH = "h-auto whitespace-nowrap border-b border-foreground/10 px-1.5 py-1.5 text-right text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground";
const TD = "whitespace-nowrap border-b border-foreground/10 px-1.5 py-1 text-right tabular-nums";

/** `live`: a campaign is running, so the zone split and the red-table columns are shown. */
export function SaleByShop({ shops, live, highlight }: { shops: SaleShop[]; live: boolean; highlight?: string }) {
  return (
    <Panel
      title="By shop"
      sub={
        <>
          Sorted by pace (month so far against the target up to yesterday). Month includes today; My month counts full days only. Avg/day is the month&apos;s average sale a full day, today left out. Remaining is what is left of the month target, and its share of that target.
          {live ? <> Zone split = share of the shop&apos;s sales: <ZoneKey /></> : null}
        </>
      }
    >
      <Table className="border-collapse text-[12.5px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className={`${TH} text-left`}>Shop</TableHead>
            <TableHead className={TH}>Today</TableHead>
            <TableHead className={TH}>Target</TableHead>
            <TableHead className={TH} />
            <TableHead className={TH} title="Left of the month target, and its share of that target">Remaining</TableHead>
            <TableHead className={TH}>Bills</TableHead>
            <TableHead className={TH}>Avg bill</TableHead>
            <TableHead className={TH}>Items</TableHead>
            <TableHead className={TH}>Month</TableHead>
            <TableHead className={TH} title="Average sale a full day this month, today left out">Avg/day</TableHead>
            <TableHead className={TH}>Pace</TableHead>
            <TableHead className={TH}>Need/day</TableHead>
            {live ? (
              <>
                <TableHead className={`${TH} text-left`}>Zone split</TableHead>
                <TableHead className={TH}>Red sold</TableHead>
                <TableHead className={TH}>Red left</TableHead>
                <TableHead className={TH}>Red sold %</TableHead>
              </>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {shops.map((s) => {
            const togo = remaining(s.month.net, s.month.target);
            return (
            <TableRow key={s.code} className={s.code === highlight ? "bg-amber-500/10 hover:bg-amber-500/10" : undefined}>
              <TableCell className={`${TD} text-left`}>
                <b>{s.name}</b>
              </TableCell>
              <TableCell className={TD}>{k(s.today.net)}</TableCell>
              <TableCell className={TD}>{k(s.today.target)}</TableCell>
              <TableCell className={TD}>
                <Pill value={s.today.pct} />
              </TableCell>
              <TableCell className={TD}>{togo ? <><b>{k(togo.left)}</b> <span className="text-muted-foreground">{togo.pct}</span></> : "—"}</TableCell>
              <TableCell className={TD}>{s.today.bills}</TableCell>
              <TableCell className={TD}>{s.today.atv ? k(s.today.atv) : "—"}</TableCell>
              <TableCell className={TD}>{s.today.upt == null ? "—" : s.today.upt}</TableCell>
              <TableCell className={TD}>{k(s.month.net)}</TableCell>
              <TableCell className={TD}>{s.month.perDay == null ? "—" : k(s.month.perDay)}</TableCell>
              <TableCell className={TD}>
                <Pill value={s.month.pace} />
              </TableCell>
              <TableCell className={TD}>{k(s.month.need)}</TableCell>
              {live ? (
                <>
                  <TableCell className={`${TD} text-left`}>
                    <ZoneBar zones={s.zones} />
                  </TableCell>
                  <TableCell className={TD}>{s.redSold}</TableCell>
                  <TableCell className={TD}>{s.redLeft}</TableCell>
                  <TableCell className={TD}>{pc(s.sellThrough)}</TableCell>
                </>
              ) : null}
            </TableRow>
          );
          })}
        </TableBody>
      </Table>
    </Panel>
  );
}

function DesignTable({ rows }: { rows: RetailSale["top"] }) {
  if (!rows.length) return <div className="text-sm text-muted-foreground">Nothing yet.</div>;
  return (
    <Table className="border-collapse text-[12.5px]">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className={`${TH} text-left`}>Design</TableHead>
          <TableHead className={`${TH} text-left`}>Product</TableHead>
          <TableHead className={TH}>Table price</TableHead>
          <TableHead className={TH}>Sold</TableHead>
          <TableHead className={TH}>Left</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.design}>
            <TableCell className={`${TD} text-left`}>{r.design}</TableCell>
            <TableCell className={`${TD} text-left`}>{r.name || ""}</TableCell>
            <TableCell className={TD}>{r.price ? rs(r.price) : "—"}</TableCell>
            <TableCell className={TD}>{r.sold}</TableCell>
            <TableCell className={TD}>{r.onhand}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function SaleRedTables({ data }: { data: RetailSale }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-3">
      <Panel title="Red tables · best sellers" sub={`Units sold since launch.${data.scoped ? "" : ` Red stock at central ${data.redCentral}, online ${data.redEcom}.`}`}>
        <DesignTable rows={data.top} />
      </Panel>
      <Panel title="Red tables · slowest" sub="30+ units left and the lowest share sold. Candidates for the Monday swap or the accessory bins.">
        <DesignTable rows={data.slow} />
      </Panel>
    </div>
  );
}

export function SaleFooter({ data }: { data: RetailSale }) {
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      Built {data.generated || "—"} · sales and online read from GTech. Online books Sunday orders on Monday.
    </p>
  );
}

/** The whole head-office board, as the old Red November tab. */
export function SaleBoard({ data, area, href }: { data: RetailSale; area: string; href: (key: string) => string }) {
  const shops = area ? data.shops.filter((shop) => shop.territory === area) : data.shops;
  const live = campaignLive(data);
  return (
    <div className="text-[13px]">
      <SaleStopped data={data} />
      <SaleBanner data={data} />
      <SaleNetworkTiles data={data} />
      <SaleTerritories data={data} current={area} href={href} />
      <SaleDayPanel data={data} />
      <SaleByShop shops={shops} live={live} />
      {live ? <SaleRedTables data={data} /> : null}
      <SaleFooter data={data} />
    </div>
  );
}

/** The old My Outlet card for one shop (or "All shops" added up): tiles, the zone split, the red tables line, its chart. */
export function SaleShopCard({ data, shop, ranked }: { data: RetailSale; shop: SaleShop; ranked: number }) {
  const live = campaignLive(data);
  return (
    <div className="text-[13px]">
      <section className="mt-3">
        <Card className="py-0">
          <CardContent className="px-4 py-3.5">
            <div className="mb-2 text-sm font-bold">
              {live ? `🔴 ${data.name ? `${data.name} · ` : ""}` : ""}{shop.name}
            </div>
            <SaleBanner data={data} />
            <div className="mb-3 grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2.5">
              <Tile label="Today" value={k(shop.today.net)}>
                {shop.today.target ? (
                  <>
                    target {k(shop.today.target)} <Pill value={shop.today.pct} />
                  </>
                ) : (
                  "no target yet"
                )}
              </Tile>
              <Tile label="Bills today" value={shop.today.bills}>
                avg bill {rs(shop.today.atv)} · {shop.today.upt == null ? "—" : shop.today.upt} items
              </Tile>
              <Tile label="Yesterday" value={k(shop.yesterday.net)}>
                {shop.yesterday.target ? (
                  <>
                    target {k(shop.yesterday.target)} <Pill value={shop.yesterday.pct} />
                  </>
                ) : (
                  `${shop.yesterday.bills} bills`
                )}
              </Tile>
              <Tile label="Month so far" value={k(shop.month.net)}>
                {shop.month.target ? (
                  <>
                    of {k(shop.month.target)} · pace <Pill value={shop.month.pace} />
                  </>
                ) : (
                  `${shop.month.bills} bills`
                )}
              </Tile>
              {shop.rank ? (
                <Tile
                  label="Rank"
                  value={
                    <>
                      #{shop.rank} <span className="text-[13px] font-semibold">of {ranked}</span>
                    </>
                  }
                >
                  by pace
                </Tile>
              ) : null}
              {shop.month.need != null ? (
                <Tile label="Need a day" value={k(shop.month.need)}>
                  to finish the month on target
                </Tile>
              ) : null}
            </div>
            {live ? (
              <>
                <div className="mb-1.5 text-xs text-muted-foreground">
                  What sold this month: <ZoneKey zones={shop.zones} />
                </div>
                <ZoneBar zones={shop.zones} />
                <div className="mb-2.5 mt-2.5 text-xs text-muted-foreground">
                  Red tables: {shop.redSold} sold since launch, {shop.redLeft} left in the shop. Refill the tables at opening and at 4 pm; ask for sizes through Demand before 6 pm.
                </div>
              </>
            ) : null}
            <SaleChart series={shop.series || []} />
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
