// The sale scoreboard laid out as the old app's Red November / Winter Sale board (finance-dashboard lib/rednov.js):
// a red banner, compact tiles with coloured percentage pills, South / Central chips with their own tiles, the day-by-day
// bar chart, the By shop table with a zone-split bar, the red-table best and slowest sellers, and the build line.
// SaleShopCard is the old My Outlet card for one shop. Server components only: the chips are plain links.
import Link from "next/link";
import type { RetailSale, SaleShop } from "@/lib/types";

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
      ? "text-muted-foreground"
      : value >= 100
        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
        : value >= 85
          ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
          : "bg-red-500/15 text-red-700 dark:text-red-400";
  return <span className={`inline-block min-w-10 rounded-md px-1.5 py-0.5 text-center text-xs font-bold tabular-nums ${tone}`}>{pc(value)}</span>;
}

function Tile({ label, value, children }: { label: string; value: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-card px-3 py-2.5 text-card-foreground ring-1 ring-foreground/10">
      <div className="text-[10.5px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-xl font-extrabold tabular-nums">{value}</div>
      {children ? <div className="mt-0.5 text-xs text-muted-foreground">{children}</div> : null}
    </div>
  );
}

function Panel({ title, sub, children }: { title: string; sub?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-3 rounded-xl bg-card px-4 py-3.5 text-card-foreground ring-1 ring-foreground/10">
      <div className="text-sm font-bold">{title}</div>
      {sub ? <div className="mb-2.5 mt-0.5 text-xs text-muted-foreground">{sub}</div> : null}
      {children}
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
    <div className="flex h-2 min-w-[90px] overflow-hidden rounded bg-muted" title={`red ${zones.red}% · Buy 2 Get 1 ${zones.b2g1}% · full price ${zones.full}%`}>
      <i className="block h-full" style={{ width: `${zones.red || 0}%`, background: ZONE.red }} />
      <i className="block h-full" style={{ width: `${zones.b2g1 || 0}%`, background: ZONE.b2g1 }} />
      <i className="block h-full" style={{ width: `${zones.full || 0}%`, background: ZONE.full }} />
    </div>
  );
}

export function SaleBanner({ data }: { data: RetailSale }) {
  let body: React.ReactNode;
  if (data.preview) {
    body = (
      <>
        <b className="text-red-600 dark:text-red-400">Preview.</b> The sale starts {dayLabel(data.launch)}; targets begin {dayLabel(data.from)}. Until then this shows the last two weeks of real sales with no targets.
      </>
    );
  } else if (data.closed) {
    body = (
      <>
        <b className="text-red-600 dark:text-red-400">{data.name}</b> ended {dayLabel(data.to)}.
      </>
    );
  } else if (data.daysToLaunch > 0) {
    body = (
      <>
        <b className="text-red-600 dark:text-red-400">{data.name}</b> starts {dayLabel(data.launch)} — {data.daysToLaunch} {data.daysToLaunch === 1 ? "day" : "days"} to go. Days before launch count at a lower pace.
      </>
    );
  } else {
    body = (
      <>
        <b className="text-red-600 dark:text-red-400">{data.name}</b> — {dayLabel(data.today)}
        {data.daysLeft != null ? ` · ${data.daysLeft} ${data.daysLeft === 1 ? "day" : "days"} left in the month` : ""}
      </>
    );
  }
  return <div className="mb-3 rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-[13px]">{body}</div>;
}

export function SaleNetworkTiles({ data }: { data: RetailSale }) {
  const N = data.network;
  const span = data.preview ? "last 14 days" : "month so far";
  const bills = data.shops.reduce((sum, shop) => sum + shop.month.bills, 0);
  const perDay = data.days.length ? Math.round(bills / data.days.length) : 0;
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
      <div className="mb-2.5 flex flex-wrap gap-1.5">
        {chips.map((chip) => (
          <Link
            key={chip.key || "all"}
            href={href(chip.key)}
            className={`rounded-full border px-3 py-1 text-xs ${current === chip.key ? "border-red-500 bg-red-500/15 font-bold" : "border-foreground/15 bg-card"}`}
          >
            {chip.label}
          </Link>
        ))}
      </div>
      <div className="mb-3 grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2.5">
        {data.territories.map((row) => (
          <Tile key={row.key} label={`${row.label} · ${data.preview ? "last 14 days" : "month so far"}`} value={k(row.monthNet)}>
            {row.monthTarget ? (
              <>
                of {k(row.monthTarget)} · pace <Pill value={row.pace} />
              </>
            ) : (
              `${row.shops} shops`
            )}
          </Tile>
        ))}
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
              <rect x={x.toFixed(1)} y={top.toFixed(1)} width={bw} height={Math.max(0, H - 18 - top).toFixed(1)} rx="2" fill={color} opacity=".85">
                <title>{`${dayLabel(s.day)}: ${rs(s.net)}${s.target ? ` of ${rs(s.target)}` : ""}`}</title>
              </rect>
              {s.target ? <line x1={x.toFixed(1)} x2={(x + bw).toFixed(1)} y1={y(s.target).toFixed(1)} y2={y(s.target).toFixed(1)} stroke="currentColor" className="text-foreground" strokeWidth="2" /> : null}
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

const TH = "whitespace-nowrap border-b border-foreground/10 px-1.5 py-1.5 text-right text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground";
const TD = "whitespace-nowrap border-b border-foreground/10 px-1.5 py-1 text-right tabular-nums";

export function SaleByShop({ shops, highlight }: { shops: SaleShop[]; highlight?: string }) {
  return (
    <Panel
      title="By shop"
      sub={
        <>
          Sorted by pace (month so far against the target up to yesterday). Month includes today; My month counts full days only. Avg/day is the month&apos;s average sale a full day, today left out. Zone split = share of the shop&apos;s sales:
          <ZoneKey />
        </>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr>
              <th className={`${TH} text-left`}>Shop</th>
              <th className={TH}>Today</th>
              <th className={TH}>Target</th>
              <th className={TH} />
              <th className={TH}>Bills</th>
              <th className={TH}>Avg bill</th>
              <th className={TH}>Items</th>
              <th className={TH}>Month</th>
              <th className={TH} title="Average sale a full day this month, today left out">Avg/day</th>
              <th className={TH}>Pace</th>
              <th className={TH}>Need/day</th>
              <th className={`${TH} text-left`}>Zone split</th>
              <th className={TH}>Red sold</th>
              <th className={TH}>Red left</th>
              <th className={TH}>Red sold %</th>
            </tr>
          </thead>
          <tbody>
            {shops.map((s) => (
              <tr key={s.code} className={s.code === highlight ? "bg-amber-500/10" : undefined}>
                <td className={`${TD} text-left`}>
                  <b>{s.name}</b>
                </td>
                <td className={TD}>{k(s.today.net)}</td>
                <td className={TD}>{k(s.today.target)}</td>
                <td className={TD}>
                  <Pill value={s.today.pct} />
                </td>
                <td className={TD}>{s.today.bills}</td>
                <td className={TD}>{s.today.atv ? k(s.today.atv) : "—"}</td>
                <td className={TD}>{s.today.upt == null ? "—" : s.today.upt}</td>
                <td className={TD}>{k(s.month.net)}</td>
                <td className={TD}>{s.month.perDay == null ? "—" : k(s.month.perDay)}</td>
                <td className={TD}>
                  <Pill value={s.month.pace} />
                </td>
                <td className={TD}>{k(s.month.need)}</td>
                <td className={`${TD} text-left`}>
                  <ZoneBar zones={s.zones} />
                </td>
                <td className={TD}>{s.redSold}</td>
                <td className={TD}>{s.redLeft}</td>
                <td className={TD}>{pc(s.sellThrough)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function DesignTable({ rows }: { rows: RetailSale["top"] }) {
  if (!rows.length) return <div className="text-sm text-muted-foreground">Nothing yet.</div>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[12.5px]">
        <thead>
          <tr>
            <th className={`${TH} text-left`}>Design</th>
            <th className={`${TH} text-left`}>Product</th>
            <th className={TH}>Table price</th>
            <th className={TH}>Sold</th>
            <th className={TH}>Left</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.design}>
              <td className={`${TD} text-left`}>{r.design}</td>
              <td className={`${TD} text-left`}>{r.name || ""}</td>
              <td className={TD}>{r.price ? rs(r.price) : "—"}</td>
              <td className={TD}>{r.sold}</td>
              <td className={TD}>{r.onhand}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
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
      Built {data.generated || "—"} · sales, zones and online read from GTech. Online books Sunday orders on Monday.
    </p>
  );
}

/** The whole head-office board, as the old Red November tab. */
export function SaleBoard({ data, area, href }: { data: RetailSale; area: string; href: (key: string) => string }) {
  const shops = area ? data.shops.filter((shop) => shop.territory === area) : data.shops;
  return (
    <div className="text-[13px]">
      <SaleBanner data={data} />
      <SaleNetworkTiles data={data} />
      <SaleTerritories data={data} current={area} href={href} />
      <SaleDayPanel data={data} />
      <SaleByShop shops={shops} />
      <SaleRedTables data={data} />
      <SaleFooter data={data} />
    </div>
  );
}

/** The old My Outlet card for one shop (or "All shops" added up): tiles, the zone split, the red tables line, its chart. */
export function SaleShopCard({ data, shop, ranked }: { data: RetailSale; shop: SaleShop; ranked: number }) {
  return (
    <div className="text-[13px]">
      <section className="mt-3 rounded-xl bg-card px-4 py-3.5 text-card-foreground ring-1 ring-foreground/10">
        <div className="mb-2 text-sm font-bold">
          🔴 {data.name} · {shop.name}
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
        <div className="mb-1.5 text-xs text-muted-foreground">
          What sold this month: <ZoneKey zones={shop.zones} />
        </div>
        <ZoneBar zones={shop.zones} />
        <div className="mb-2.5 mt-2.5 text-xs text-muted-foreground">
          Red tables: {shop.redSold} sold since launch, {shop.redLeft} left in the shop. Refill the tables at opening and at 4 pm; ask for sizes through Demand before 6 pm.
        </div>
        <SaleChart series={shop.series || []} />
      </section>
    </div>
  );
}
