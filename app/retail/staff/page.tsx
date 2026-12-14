import { PERIODS, PERIOD_LABEL, STAFF_VIEWS, STAFF_VIEW_LABEL } from "@/lib/constants";
import type { CompareShop, PeriodStaff, StaffView } from "@/lib/types";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConfigured } from "@/lib/api/gtech";
import { getRetailCompare, getRetailPeriod, readPeriod } from "@/lib/live/retail-period";
import { shopByCode } from "@/lib/shops";
import { retailShop } from "@/lib/access-shops";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(n: number) {
  return "Rs " + pkr.format(Math.round(n));
}

function growth(now: number, then: number) {
  if (!then) return "—";
  const p = ((now - then) / Math.abs(then)) * 100;
  const up = p >= 0;
  return <span className={up ? "font-medium text-emerald-700" : "font-medium text-red-700"}>{up ? "+" : ""}{p.toFixed(0)}%</span>;
}

function readView(value?: string): StaffView {
  return value === "compare" ? "compare" : "rank";
}

export default async function RetailStaffPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; period?: string; shop?: string; page?: string }>;
}) {
  const email = await requireModule("retail");
  const q = await searchParams;
  const view = readView(q.view);
  const period = readPeriod(q.period);
  const { code: asked, shops: visibleShops, seesAll } = await retailShop(email, q.shop);
  // "All shops" is the default for anyone with more than one shop: head office sees every shop together, an area or
  // regional manager their own shops together (as on the Retail home page).
  const shop = !seesAll && visibleShops.length > 1 && !visibleShops.some((s) => s.code === q.shop) ? "" : asked;
  let error = "";
  let periodData: Awaited<ReturnType<typeof getRetailPeriod>> | null = null;
  let compare: Awaited<ReturnType<typeof getRetailCompare>> | null = null;
  if (!dbConfigured()) error = "The database login is not set.";
  else {
    try {
      if (view === "compare") compare = await getRetailCompare();
      else periodData = await getRetailPeriod(period);
    } catch (e) {
      error = e instanceof Error && e.message === "missing-db-env" ? "The database login is not set." : "GTech did not answer.";
    }
  }
  const href = (next: { view?: StaffView; period?: string; shop?: string }) => {
    const params = new URLSearchParams();
    const nextView = next.view || view;
    const nextPeriod = next.period || period;
    const nextShop = next.shop !== undefined ? next.shop : shop;
    if (nextView !== "rank") params.set("view", nextView);
    if (nextView === "rank" && nextPeriod !== "mtd") params.set("period", nextPeriod);
    if (nextView === "rank" && nextShop) params.set("shop", nextShop);
    const text = params.toString();
    return text ? `/retail/staff?${text}` : "/retail/staff";
  };

  return (
    <Shell title="Retail people" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        <NavMenu label="View" items={STAFF_VIEWS.map((id) => ({ href: href({ view: id }), label: STAFF_VIEW_LABEL[id], current: id === view }))} />
        {view === "rank" ? (
          <>
            <NavMenu label="Period" items={PERIODS.map((id) => ({ href: href({ period: id }), label: PERIOD_LABEL[id], current: id === period }))} />
            <NavMenu
              label="Shop"
              items={[
                { href: href({ shop: "" }), label: seesAll ? "All shops" : `All shops (${visibleShops.length})`, current: !shop },
                ...visibleShops.map((row) => ({ href: href({ shop: row.code }), label: row.name, current: shop === row.code })),
              ]}
            />
          </>
        ) : null}
      </div>
      {error ? <p className="mt-4 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10">{error}</p> : null}
      {view === "rank" && periodData ? <Ranking data={periodData} shop={shop} within={seesAll ? null : visibleShops.map((row) => row.code)} page={readPage(q.page)} period={period} /> : null}
      {view === "compare" && compare ? <Compare data={compare} /> : null}
    </Shell>
  );
}

function Ranking({
  data,
  shop,
  within,
  page,
  period,
}: {
  data: Awaited<ReturnType<typeof getRetailPeriod>>;
  shop: string;
  within: string[] | null;
  page: number;
  period: string;
}) {
  const visible = (row: { loc: string }) => shopByCode(row.loc) && (!within || within.includes(row.loc));
  const people = data.staff.filter((row) => visible(row) && (!shop || row.loc === shop));
  const shops = data.shops.filter((row) => visible(row));
  const shopNet = new Map(shops.map((row) => [row.loc, row.net]));
  const topSales = people[0];
  const withBills = people.filter((row) => row.bills >= 5);
  const topAtv = [...withBills].sort((a, b) => b.net / b.bills - a.net / a.bills)[0] || topSales;
  const topUpt = [...withBills].sort((a, b) => b.units / b.bills - a.units / a.bills)[0] || topSales;
  const productivity = productivityRows(people);
  const slice = slicePage(people, page);
  return (
    <>
      <ReadMore
        text={`${data.label}${data.from !== data.to ? ` · ${data.from} to ${data.to}` : ` · ${data.from}`}. Ranked by net sales. Sales include GST. GiftKarte is out. A return is counted against the person who rang it.`}
        lines={2}
        className="mt-4 text-sm text-muted-foreground"
      />
      <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Salespeople" value={num.format(people.length)} detail={shop ? shops.find((row) => row.loc === shop)?.name || "" : "person and shop"} />
        <Stat label="Top sales" value={topSales ? topSales.name : "—"} detail={topSales ? `${money(topSales.net)} at ${topSales.shop}` : "No sales in this period"} />
        <Stat label="Highest ATV" value={topAtv ? topAtv.name : "—"} detail={topAtv ? `${money(topAtv.bills ? topAtv.net / topAtv.bills : 0)} · ${num.format(topAtv.bills)} bills` : "Needs 5 bills"} />
        <Stat label="Highest UPT" value={topUpt ? topUpt.name : "—"} detail={topUpt ? `${(topUpt.bills ? topUpt.units / topUpt.bills : 0).toFixed(2)} · ${num.format(topUpt.bills)} bills` : "Needs 5 bills"} />
      </section>
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Sales per person</h2>
      <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Shop", "People", "Shop sales", "Sales per person", "Average ATV", "Average UPT"].map((head, index) => (
                <TableHead key={head} className={index ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {productivity.map((row) => (
              <TableRow key={row.shop}>
                <TableCell>{row.shop}</TableCell>
                <TableCell className="text-right">{num.format(row.people)}</TableCell>
                <TableCell className="text-right">{money(row.sales)}</TableCell>
                <TableCell className="text-right">{money(row.perPerson)}</TableCell>
                <TableCell className="text-right">{money(row.atv)}</TableCell>
                <TableCell className="text-right">{row.upt.toFixed(2)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ReadMore text="People are those who rang at least one sale at that shop in this period. Average ATV and UPT are the average of each person’s own rate." lines={2} className="mt-2 text-sm text-muted-foreground" />
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Ranking</h2>
      <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Person", "Shop", "Bills", "Units", "Net sales", "Share of shop", "ATV", "ASP", "UPT", "Discount", "Returns"].map((head, index) => (
                <TableHead key={head} className={index > 1 ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {slice.rows.map((row) => (
              <PersonRow key={row.code + row.loc} row={row} shopNet={shopNet.get(row.loc) || 0} />
            ))}
          </TableBody>
        </Table>
      </div>
      <Pager {...slice} href={(n) => pageHref("/retail/staff", { period: period === "mtd" ? undefined : period, shop: shop || undefined }, n)} />
    </>
  );
}

function productivityRows(rows: PeriodStaff[]) {
  const by = new Map<string, { shop: string; people: number; sales: number; atv: number; upt: number }>();
  for (const row of rows) {
    const item = by.get(row.loc) || { shop: row.shop, people: 0, sales: 0, atv: 0, upt: 0 };
    item.people += 1;
    item.sales += row.net;
    item.atv += row.bills ? row.net / row.bills : 0;
    item.upt += row.bills ? row.units / row.bills : 0;
    by.set(row.loc, item);
  }
  return [...by.values()]
    .map((row) => ({ ...row, perPerson: row.people ? row.sales / row.people : 0, atv: row.people ? row.atv / row.people : 0, upt: row.people ? row.upt / row.people : 0 }))
    .sort((a, b) => b.perPerson - a.perPerson);
}

function PersonRow({ row, shopNet }: { row: PeriodStaff; shopNet: number }) {
  return (
    <TableRow>
      <TableCell>
        {row.name}
        <div className="text-xs text-muted-foreground">#{row.code}</div>
      </TableCell>
      <TableCell>{row.shop}</TableCell>
      <TableCell className="text-right">{num.format(row.bills)}</TableCell>
      <TableCell className="text-right">{num.format(row.units)}</TableCell>
      <TableCell className="text-right">{money(row.net)}</TableCell>
      <TableCell className="text-right">{shopNet ? ((row.net / shopNet) * 100).toFixed(1) + "%" : "—"}</TableCell>
      <TableCell className="text-right">{row.bills ? money(row.net / row.bills) : "—"}</TableCell>
      <TableCell className="text-right">{row.units ? money(row.net / row.units) : "—"}</TableCell>
      <TableCell className="text-right">{row.bills ? (row.units / row.bills).toFixed(2) : "—"}</TableCell>
      <TableCell className="text-right">{money(row.discount)}</TableCell>
      <TableCell className="text-right">{money(row.returns)}</TableCell>
    </TableRow>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-medium">{value}</div>
      <div className="mt-1 text-sm text-muted-foreground">{detail}</div>
    </div>
  );
}

function Compare({ data }: { data: Awaited<ReturnType<typeof getRetailCompare>> }) {
  const shops = data.shops.filter((row) => shopByCode(row.loc));
  const monthSet = shops.filter((row) => row.inMonth);
  const weekSet = shops.filter((row) => row.inWeek);
  const sum = (rows: CompareShop[], pick: (row: CompareShop) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const like = {
    name: `Like for like · ${monthSet.length} shops this month, ${weekSet.length} this week`,
    month: sum(monthSet, (row) => row.month),
    lastMonth: sum(monthSet, (row) => row.lastMonth),
    lastYear: sum(monthSet, (row) => row.lastYear),
    week: sum(weekSet, (row) => row.week),
    priorWeek: sum(weekSet, (row) => row.priorWeek),
    inMonth: true,
    inWeek: true,
  };
  const all = {
    name: "All shops",
    month: sum(shops, (row) => row.month),
    lastMonth: sum(shops, (row) => row.lastMonth),
    lastYear: sum(shops, (row) => row.lastYear),
    week: sum(shops, (row) => row.week),
    priorWeek: sum(shops, (row) => row.priorWeek),
  };
  const leftOut = shops.filter((row) => !row.inMonth && (row.month || row.lastMonth || row.lastYear));
  return (
    <>
      <ReadMore text="This month to date against the same number of days last month and last year. This week is the last 7 days against the 7 days before them. Growth on a shop counts only when that shop sold in both periods. The like-for-like row counts only shops that sold in every period being compared. Sales include GST. GiftKarte is out." lines={3} className="mt-4 text-sm text-muted-foreground" />
      <div className="mt-4 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Shop", "This month", "Last month", "Month", "Last year", "Year", "This week", "Last week", "Week"].map((head, index) => (
                <TableHead key={head} className={index ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shops.map((row) => (
              <TableRow key={row.loc} className={!row.month && !row.week ? "text-muted-foreground" : undefined}>
                <TableCell>
                  {row.name}
                  {!row.month && !row.week ? <span className="text-muted-foreground"> · no sales this month or week</span> : null}
                </TableCell>
                <Amount now={row.month} />
                <Amount now={row.lastMonth} />
                <TableCell className="text-right">{row.month && row.lastMonth ? growth(row.month, row.lastMonth) : "—"}</TableCell>
                <Amount now={row.lastYear} />
                <TableCell className="text-right">{row.month && row.lastYear ? growth(row.month, row.lastYear) : "—"}</TableCell>
                <Amount now={row.week} />
                <Amount now={row.priorWeek} />
                <TableCell className="text-right">{row.week && row.priorWeek ? growth(row.week, row.priorWeek) : "—"}</TableCell>
              </TableRow>
            ))}
            <TableRow className="font-medium">
              <TableCell>{like.name}</TableCell>
              <Amount now={like.month} />
              <Amount now={like.lastMonth} />
              <TableCell className="text-right">{growth(like.month, like.lastMonth)}</TableCell>
              <Amount now={like.lastYear} />
              <TableCell className="text-right">{growth(like.month, like.lastYear)}</TableCell>
              <Amount now={like.week} />
              <Amount now={like.priorWeek} />
              <TableCell className="text-right">{growth(like.week, like.priorWeek)}</TableCell>
            </TableRow>
            <TableRow>
              <TableCell>{all.name}</TableCell>
              <Amount now={all.month} />
              <Amount now={all.lastMonth} />
              <TableCell className="text-right text-muted-foreground">—</TableCell>
              <Amount now={all.lastYear} />
              <TableCell className="text-right text-muted-foreground">—</TableCell>
              <Amount now={all.week} />
              <Amount now={all.priorWeek} />
              <TableCell className="text-right text-muted-foreground">—</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
      {leftOut.length ? (
        <ReadMore
          text={`Not in the like-for-like month: ${leftOut.map((row) => `${row.name}${!row.month ? " (no sales this month)" : !row.lastYear ? " (not trading last year)" : " (no sales last month)"}`).join(", ")}.`}
          lines={2}
          className="mt-2 text-sm text-muted-foreground"
        />
      ) : null}
    </>
  );
}

function Amount({ now }: { now: number }) {
  return <TableCell className="text-right">{money(now)}</TableCell>;
}
