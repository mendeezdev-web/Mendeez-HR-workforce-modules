import { PERIODS, PERIOD_LABEL, RETAIL_VISITS_WAIT_MS, TODAY_WAIT_MS } from "@/lib/constants";
import type { PeriodData, PeriodShop, PeriodStaff, RetailGot, RetailQuery, RetailRetailPeriod, RetailSale, RetailVisits, VisibleShops } from "@/lib/types";
import { BlockLoading } from "@/components/block-loading";
import { Suspense } from "react";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { dbConfigured } from "@/lib/api/gtech";
import { getRetailCompare, getRetailDays, getRetailPeriod, readPeriod } from "@/lib/live/retail-period";
import { shopByCode } from "@/lib/shops";
import { retailShop, scopedCodes } from "@/lib/access-shops";
import { ReadMore } from "@/components/read-more";
import { RetailTodayBoard, ShopChecks, WhereToGo } from "@/components/retail-today";
import { person, shopLock, requireModule } from "@/lib/access";
import { getRetailSale } from "@/lib/live/retail-sale";
import { getRetailVisits } from "@/lib/live/retail-visits";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

/** Resolves to null when the promise has not settled within `ms`, so one slow feed cannot hold the whole page. */
function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
}

function money(n: number) {
  return "Rs " + pkr.format(Math.round(n));
}

function rate(part: number, whole: number) {
  if (!whole) return "—";
  return ((part / whole) * 100).toFixed(1) + "%";
}

function each(part: number, whole: number) {
  if (!whole) return "—";
  return money(part / whole);
}

function per(part: number, whole: number) {
  if (!whole) return "—";
  return (part / whole).toFixed(2);
}

function growth(now: number, then: number) {
  if (!then) return "—";
  const p = ((now - then) / then) * 100;
  return (p >= 0 ? "+" : "") + p.toFixed(0) + "%";
}

export default async function RetailPage({ searchParams }: { searchParams: Promise<RetailQuery> }) {
  const email = await requireModule("retail");
  const q = await searchParams;
  const period = readPeriod(q.period);
  // Sales figures use the wider view: a regional manager sees both territories (South and Central), as in the old app.
  const { code: asked, shops: visibleShops, seesAll } = await retailShop(email, q.shop, true);
  // The ASM visit stays on the manager's own territory: "where to go today" lists only shops they visit.
  const { shops: ownShops } = await retailShop(email, undefined);
  // "All shops" is the default for anyone with more than one shop: head office sees every shop together, a regional
  // manager both territories together. One shop is picked from the Shop menu (or by clicking its row).
  const shop = !seesAll && visibleShops.length > 1 && !visibleShops.some((s) => s.code === q.shop) ? "" : asked;
  // Who runs the ASM visit, as on the walk page: head office (every shop), or a regional manager in their territory.
  const runsVisits = seesAll || (!shopLock(email) && person(email)?.role === "regional_manager");
  // Today's board, the ASM's "where to go today" and the period figures are all started here, side by side, each with
  // its own time limit, before the header is drawn (so its refresh button knows them). Each block then shows as soon as
  // its own read is in: one being slow or failing leaves its block with a note while the rest of the page shows. A read
  // that runs past its limit carries on behind the page and is kept for the next load.
  const codes = await scopedCodes(email, true);
  const salePromise: Promise<RetailGot<RetailSale>> = dbConfigured()
    ? within(getRetailSale(codes), TODAY_WAIT_MS).then(
        (sale) => ({ value: sale, error: sale ? "" : "Today's sales board is taking long or its setup is missing. Reload in a minute." }),
        () => ({ value: null, error: "GTech did not answer for today's sales board." }),
      )
    : Promise.resolve({ value: null, error: "" });
  const visitsPromise: Promise<RetailGot<RetailVisits>> = runsVisits
    ? within(getRetailVisits(), RETAIL_VISITS_WAIT_MS).then(
        (visits) => ({ value: visits, error: visits ? "" : "The store visits are taking long to read. Reload in a minute." }),
        () => ({ value: null, error: "The store visits could not be read just now." }),
      )
    : Promise.resolve({ value: null, error: "" });
  const periodPromise: Promise<RetailGot<PeriodData>> = dbConfigured()
    ? within(Promise.all([getRetailPeriod(period), getRetailCompare(), shop ? getRetailDays(period, shop) : Promise.resolve([])]), TODAY_WAIT_MS).then(
        (got) =>
          got
            ? { value: { data: got[0], compare: got[1], days: got[2] }, error: "" }
            : { value: null, error: "The period figures are still being worked out. Reload the page in a minute." },
        (e: unknown) => ({ value: null, error: e instanceof Error && e.message === "missing-db-env" ? "The database login is not set." : "GTech did not answer." }),
      )
    : Promise.resolve({ value: null, error: "The database login is not set." });

  return (
    <Shell title="Retail" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        <NavMenu
          label="Period"
          items={PERIODS.map((id) => ({
            href: `/retail?period=${id}${shop ? `&shop=${shop}` : ""}`,
            label: PERIOD_LABEL[id],
            current: id === period,
          }))}
        />
        {visibleShops.length > 1 ? (
          <NavMenu
            label="Shop"
            items={[
              { href: `/retail?period=${period}`, label: seesAll ? "All shops" : `All shops (${visibleShops.length})`, current: !shop },
              ...visibleShops.map((item) => ({ href: `/retail?period=${period}&shop=${item.code}`, label: item.name, current: item.code === shop })),
            ]}
          />
        ) : null}
      </div>
      <ShopChecks />
      {runsVisits ? (
        <Suspense fallback={<BlockLoading label="Where to go today" />}>
          <VisitsBlock got={visitsPromise} visibleShops={ownShops} />
        </Suspense>
      ) : null}
      {dbConfigured() ? (
        <Suspense fallback={<BlockLoading label="Today's sales" />}>
          <SaleBlock got={salePromise} area={q.area} period={period} shop={shop} seesAll={seesAll} />
        </Suspense>
      ) : null}
      <Suspense fallback={<BlockLoading label={PERIOD_LABEL[period]} />}>
        <PeriodBlock got={periodPromise} q={q} period={period} shop={shop} codes={codes} />
      </Suspense>
    </Shell>
  );
}

async function VisitsBlock({ got, visibleShops }: { got: Promise<RetailGot<RetailVisits>>; visibleShops: VisibleShops }) {
  const { value: visits, error } = await got;
  const goTo = visits ? visits.shops.filter((row) => visibleShops.some((item) => item.code === row.code)).sort((a, b) => b.need - a.need) : null;
  return <WhereToGo shops={goTo} today={visits?.today || ""} error={error} fallback={visibleShops} />;
}

async function SaleBlock({
  got,
  area,
  period,
  shop,
  seesAll,
}: {
  got: Promise<RetailGot<RetailSale>>;
  area: string | undefined;
  period: RetailRetailPeriod;
  shop: string;
  seesAll: boolean;
}) {
  const { value: allSale, error } = await got;
  let saleError = error;
  // All shops / a territory: the board for that territory's shops (within the viewer's own shops).
  const territory = allSale && allSale.territories.length > 1 ? allSale.territories.find((row) => row.key === area) : undefined;
  let sale = allSale;
  if (allSale && territory) {
    const areaCodes = allSale.shops.filter((row) => row.territory === territory.key).map((row) => row.code);
    sale = await within(getRetailSale(areaCodes), TODAY_WAIT_MS).catch(() => null);
    if (!sale) saleError = `The ${territory.label} board is taking long. Reload in a minute.`;
  }
  const areaHref = (key: string) => {
    const params = new URLSearchParams();
    if (period) params.set("period", period);
    if (shop && !seesAll) params.set("shop", shop);
    if (key) params.set("area", key);
    return `/retail?${params.toString()}`;
  };
  const areas = allSale && allSale.territories.length > 1
    ? [{ href: areaHref(""), label: "All shops", current: !territory }, ...allSale.territories.map((row) => ({ href: areaHref(row.key), label: row.label, current: territory?.key === row.key }))]
    : [];
  return <RetailTodayBoard sale={sale} error={saleError} areas={areas} />;
}

/** The period figures cut down to the shops a manager may see, with the totals added up again from those shops. */
function ownShops(data: PeriodData["data"], codes: string[]): PeriodData["data"] {
  const shops = data.shops.filter((s) => codes.includes(s.loc));
  const sum = (pick: (s: PeriodShop) => number) => shops.reduce((total, s) => total + pick(s), 0);
  return {
    ...data,
    shops,
    staff: data.staff.filter((s) => codes.includes(s.loc)),
    net: sum((s) => s.net),
    bills: sum((s) => s.bills),
    units: sum((s) => s.units),
    discount: sum((s) => s.discount),
    till: sum((s) => s.till),
    returns: sum((s) => s.returns),
  };
}

async function PeriodBlock({ got, q, period, shop, codes }: { got: Promise<RetailGot<PeriodData>>; q: RetailQuery; period: RetailRetailPeriod; shop: string; codes: string[] | undefined }) {
  const { value, error } = await got;
  const data = value?.data ? (codes ? ownShops(value.data, codes) : value.data) : null;
  // Like for like is a company figure (it counts only shops that sold in every period), so it stays with head office.
  const compare = codes ? null : value?.compare ?? null;
  const days = value?.days ?? [];
  const focus = shop ? data?.shops.find((s) => s.loc === shop) : null;
  const shops = slicePage(data?.shops || [], readPage(q.page));
  const leakRows = data ? [...data.shops].sort((a, b) => b.discount + b.returns - (a.discount + a.returns)) : [];
  const leak = slicePage(leakRows, readPage(q.leak));
  const people = slicePage(focus ? (data?.staff || []).filter((s) => s.loc === shop) : data?.staff || [], readPage(q.staff));
  const dayPage = slicePage(days, readPage(q.day));
  const keep = { period, shop: shop || undefined };

  return (
    <>
      {error ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">{error}</p> : null}
      {data ? (
        <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">{PERIOD_LABEL[period]}</h2>
      ) : null}
      {data ? (
        <>
          <p className="mt-4 text-sm text-muted-foreground">
            {data.label}
            {data.from !== data.to ? ` · ${data.from} to ${data.to}` : ` · ${data.from}`}. Sales include GST. GiftKarte is out.
            {focus ? null : ` · All shops together (${data.shops.length}).`}
            {focus ? (
              <>
                {" "}
                · {focus.name}{" "}
                <Link href={`/retail?period=${period}`} className="underline">
                  All shops
                </Link>
              </>
            ) : null}
          </p>
          <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label="Net sales" value={money(focus ? focus.net : data.net)} />
            <Stat label="Bills" value={num.format(focus ? focus.bills : data.bills)} />
            <Stat label="Units" value={num.format(focus ? focus.units : data.units)} />
            <Stat label="ATV" value={each(focus ? focus.net : data.net, focus ? focus.bills : data.bills)} />
            <Stat label="ASP" value={each(focus ? focus.net : data.net, focus ? focus.units : data.units)} />
            <Stat label="UPT" value={per(focus ? focus.units : data.units, focus ? focus.bills : data.bills)} />
            <Stat label="Discount" value={rate(focus ? focus.discount : data.discount, focus ? focus.gross : data.shops.reduce((s, r) => s + r.gross, 0))} />
            <Stat label="Till discount" value={money(focus ? focus.till : data.till)} />
            <Stat label="Returns" value={money(focus ? focus.returns : data.returns)} />
            <Stat label="Return rate" value={rate(focus ? focus.returns : data.returns, focus ? focus.gross : data.shops.reduce((s, r) => s + r.gross, 0))} />
          </section>

          {focus ? (
            <>
              <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">{focus.name} by day</h2>
              <Sheet rows={dayPage.rows.map((d) => [d.day, num.format(d.bills), num.format(d.units), money(d.discount), money(d.returns), money(d.net)])} heads={["Day", "Bills", "Units", "Discount", "Returns", "Net sales"]} />
              <Pager {...dayPage} href={(n) => pageHref("/retail", { ...keep, page: q.page, leak: q.leak, staff: q.staff }, n, "day")} />
            </>
          ) : (
            <>
              <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Shops</h2>
              <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {["Shop", "Bills", "Units", "Share", "ATV", "ASP", "UPT", "Discount", "Till", "Returns", "Net sales"].map((h, i) => (
                        <TableHead key={h} className={i ? "text-right" : undefined}>{h}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shops.rows.map((s) => (
                      <ShopRow key={s.loc} s={s} whole={data?.net || 0} period={period} />
                    ))}
                  </TableBody>
                </Table>
              </div>
              <Pager {...shops} href={(n) => pageHref("/retail", { ...keep, leak: q.leak, staff: q.staff }, n)} />
            </>
          )}

          {compare && !focus ? (
            <>
              <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Like for like</h2>
              <ReadMore text="This month to date against the same days last month and last year. This week against the seven days before it. Growth counts only shops that sold in every period being compared." lines={2} className="mt-1 text-sm text-muted-foreground" />
              <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {["Shop", "This month", "Last month", "Month", "Last year", "Year", "This week", "Last week", "Week"].map((h, i) => (
                        <TableHead key={h} className={i ? "text-right" : undefined}>{h}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {compare.shops.map((s) => (
                      <TableRow key={s.loc}>
                        <TableCell>
                          <Link href={`/retail?period=${period}&shop=${s.loc}`} className="underline">{s.name}</Link>
                        </TableCell>
                        <TableCell className="text-right">{money(s.month)}</TableCell>
                        <TableCell className="text-right">{money(s.lastMonth)}</TableCell>
                        <TableCell className="text-right">{s.inMonth ? growth(s.month, s.lastMonth) : "—"}</TableCell>
                        <TableCell className="text-right">{money(s.lastYear)}</TableCell>
                        <TableCell className="text-right">{s.inMonth ? growth(s.month, s.lastYear) : "—"}</TableCell>
                        <TableCell className="text-right">{money(s.week)}</TableCell>
                        <TableCell className="text-right">{money(s.priorWeek)}</TableCell>
                        <TableCell className="text-right">{s.inWeek ? growth(s.week, s.priorWeek) : "—"}</TableCell>
                      </TableRow>
                    ))}
                    <TableRow>
                      <TableCell>Like for like · {compare.likeMonth.shops} shops this month, {compare.likeWeek.shops} this week</TableCell>
                      <TableCell className="text-right">{money(compare.likeMonth.now)}</TableCell>
                      <TableCell className="text-right">{money(compare.likeMonth.last)}</TableCell>
                      <TableCell className="text-right">{growth(compare.likeMonth.now, compare.likeMonth.last)}</TableCell>
                      <TableCell className="text-right">{money(compare.likeMonth.year)}</TableCell>
                      <TableCell className="text-right">{growth(compare.likeMonth.now, compare.likeMonth.year)}</TableCell>
                      <TableCell className="text-right">{money(compare.likeWeek.now)}</TableCell>
                      <TableCell className="text-right">{money(compare.likeWeek.last)}</TableCell>
                      <TableCell className="text-right">{growth(compare.likeWeek.now, compare.likeWeek.last)}</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
            </>
          ) : null}

          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Discount and returns</h2>
          <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  {["Shop", "Discount", "Of sales", "Till", "Returns", "Of sales", "Giveaway"].map((h, i) => (
                    <TableHead key={h + i} className={i ? "text-right" : undefined}>{h}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {(focus ? leakRows.filter((s) => s.loc === focus.loc) : leak.rows).map((s) => (
                  <TableRow key={s.loc}>
                    <TableCell>{s.name}</TableCell>
                    <TableCell className="text-right">{money(s.discount)}</TableCell>
                    <TableCell className="text-right">{rate(s.discount, s.gross)}</TableCell>
                    <TableCell className="text-right">{money(s.till)}</TableCell>
                    <TableCell className="text-right">{money(s.returns)}</TableCell>
                    <TableCell className="text-right">{rate(s.returns, s.gross)}</TableCell>
                    <TableCell className="text-right">{money(s.discount + s.returns)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {focus ? null : <Pager {...leak} href={(n) => pageHref("/retail", { ...keep, page: q.page, staff: q.staff }, n, "leak")} />}

          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Salespeople</h2>
          <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  {["Person", "Shop", "Bills", "Units", "ATV", "ASP", "UPT", "Discount", "Of sales", "Returns", "Net sales"].map((h, i) => (
                    <TableHead key={h} className={i > 1 ? "text-right" : undefined}>{h}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {people.rows.map((s) => (
                  <StaffRow key={s.code + s.loc} s={s} />
                ))}
              </TableBody>
            </Table>
          </div>
          <Pager {...people} href={(n) => pageHref("/retail", { ...keep, page: q.page, leak: q.leak, day: q.day }, n, "staff")} />
        </>
      ) : null}
    </>
  );
}

function ShopRow({ s, whole, period }: { s: PeriodShop; whole: number; period: string }) {
  return (
    <TableRow>
      <TableCell>
        <Link href={`/retail?period=${period}&shop=${s.loc}`} className="underline">{s.name}</Link>
      </TableCell>
      <TableCell className="text-right">{num.format(s.bills)}</TableCell>
      <TableCell className="text-right">{num.format(s.units)}</TableCell>
      <TableCell className="text-right">{rate(s.net, whole)}</TableCell>
      <TableCell className="text-right">{each(s.net, s.bills)}</TableCell>
      <TableCell className="text-right">{each(s.net, s.units)}</TableCell>
      <TableCell className="text-right">{per(s.units, s.bills)}</TableCell>
      <TableCell className="text-right">{rate(s.discount, s.gross)}</TableCell>
      <TableCell className="text-right">{money(s.till)}</TableCell>
      <TableCell className="text-right">{money(s.returns)}</TableCell>
      <TableCell className="text-right">{money(s.net)}</TableCell>
    </TableRow>
  );
}

function StaffRow({ s }: { s: PeriodStaff }) {
  const gross = s.net + s.returns;
  return (
    <TableRow>
      <TableCell>{s.name}</TableCell>
      <TableCell>{s.shop}</TableCell>
      <TableCell className="text-right">{num.format(s.bills)}</TableCell>
      <TableCell className="text-right">{num.format(s.units)}</TableCell>
      <TableCell className="text-right">{each(s.net, s.bills)}</TableCell>
      <TableCell className="text-right">{each(s.net, s.units)}</TableCell>
      <TableCell className="text-right">{per(s.units, s.bills)}</TableCell>
      <TableCell className="text-right">{money(s.discount)}</TableCell>
      <TableCell className="text-right">{rate(s.discount, gross)}</TableCell>
      <TableCell className="text-right">{money(s.returns)}</TableCell>
      <TableCell className="text-right">{money(s.net)}</TableCell>
    </TableRow>
  );
}

function Sheet({ heads, rows }: { heads: string[]; rows: string[][] }) {
  return (
    <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
      <Table>
        <TableHeader>
          <TableRow>
            {heads.map((h, i) => (
              <TableHead key={h} className={i ? "text-right" : undefined}>{h}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row[0]}>
              {row.map((cell, i) => (
                <TableCell key={i} className={i ? "text-right" : undefined}>{cell}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}
