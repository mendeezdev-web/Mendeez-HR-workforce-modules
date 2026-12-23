import type { MonthPerson } from "@/lib/types";
import type { MonthBranch } from "@/lib/live/retail-month-person";
import Link from "next/link";
import { PeopleCombobox } from "@/components/people-combobox";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { branchMonth, getSalesMonth, scopedSalesMonth } from "@/lib/live/retail-month-person";
import { readTerritories } from "@/lib/live/targets-config";
import { SHOPS } from "@/lib/constants";
import { NavMenu } from "@/components/nav-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { scopedCodes } from "@/lib/access-shops";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const one = new Intl.NumberFormat("en-PK", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function pct(value: number | null) {
  return value == null ? "—" : `${one.format(value)}%`;
}

function ratio(value: number | null) {
  return value == null ? "—" : value.toFixed(2);
}

function money(value: number | null) {
  return value == null ? "—" : "Rs " + pkr.format(Math.round(value));
}

function dayLabel(iso: string) {
  if (!iso) return "";
  return new Date(iso.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function savedLabel(stamp: string) {
  const day = stamp.slice(0, 10);
  if (!day) return stamp;
  const label = new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const time = stamp.slice(11, 16);
  return time ? `${label} ${time}` : label;
}

function nextGoal(person: MonthPerson, rungs: number[]) {
  if (person.target <= 0) return "No personal target this month.";
  const reached = person.achievement || 0;
  const next = rungs.find((pct) => pct > reached);
  if (!next) return `Past ${rungs[rungs.length - 1] || 100}%. Sales after that still count through yesterday.`;
  const need = Math.max(0, Math.round(person.target * (next / 100) - person.net));
  return `Sell ${money(need)} more to reach ${next}%.`;
}

/**
 * A shop (or all the viewer's shops) as one card, in the shape of a person, so the same card shows it: the shop's
 * people added up, the same way as the Region/Shop table. Share is of all the shops in view.
 */
function asCard(code: string, name: string, rows: MonthBranch[], shopCount: number): MonthPerson {
  const sum = (pick: (row: MonthBranch) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const net = sum((row) => row.net);
  const bills = sum((row) => row.bills);
  const units = sum((row) => row.units);
  const target = sum((row) => row.target);
  const withTarget = sum((row) => ((row.achievement ?? 0) / 100) * row.target);
  const proj = rows.some((row) => row.projAchievement != null) ? sum((row) => ((row.projAchievement ?? 0) / 100) * row.target) : null;
  const remaining = rows.some((row) => row.remaining != null) ? sum((row) => row.remaining ?? 0) : null;
  const share = rows.length === 1 ? rows[0].share : null;
  return {
    code,
    name,
    shopCode: code,
    shop: `${shopCount} ${shopCount === 1 ? "shop" : "shops"} · ${sum((row) => row.people)} salespeople`,
    offRoster: false,
    target,
    net,
    bills,
    units,
    achievement: target > 0 ? Math.floor((withTarget / target) * 1000) / 10 : null,
    upt: bills > 0 ? Math.round((units / bills) * 100) / 100 : null,
    atv: bills > 0 ? net / bills : null,
    asp: units > 0 ? net / units : null,
    bigBills: sum((row) => row.bigBills),
    bigNet: sum((row) => row.bigNet),
    remaining,
    projNet: proj,
    projAchievement: proj != null && target > 0 ? Math.floor((proj / target) * 1000) / 10 : null,
    share,
  };
}

export default async function RetailMonthPersonPage({ searchParams }: { searchParams: Promise<{ who?: string; view?: string; region?: string }> }) {
  const email = await requireModule("retail");
  const query = await searchParams;
  // sales figures: a regional manager sees both territories (South and Central), as in the old app
  const within = await scopedCodes(email, true);
  const full = await getSalesMonth();
  const data = within ? scopedSalesMonth(full, within) : full;
  const roster = data.people.filter((person) => person.target > 0);
  const extra = data.people.filter((person) => person.target <= 0);
  // The picker's shops (bug doc tabs 61 and 72): All shops and each shop the viewer may see, as one card each.
  const ownShops = SHOPS.filter((shop) => !within || within.includes(shop.code));
  const ownNet = data.people.filter((item) => ownShops.some((shop) => shop.code === item.shopCode)).reduce((total, item) => total + item.net, 0);
  const shopCards = branchMonth(data.people, ownShops, ownNet, data.shopNets);
  const allKey = "shop:all";
  const asked = query.who || (ownShops.length > 1 ? allKey : ownShops[0] ? `shop:${ownShops[0].code}` : "");
  const pickedShop = asked === allKey ? null : asked.startsWith("shop:") ? shopCards.find((row) => `shop:${row.code}` === asked) || null : null;
  const isShopCard = asked === allKey || Boolean(pickedShop);
  // under a shop card: the salespeople in it, highest sales first (bug doc tab 73)
  const staffList = !isShopCard
    ? []
    : data.people
        .filter((item) => (pickedShop ? item.shopCode === pickedShop.code : ownShops.some((shop) => shop.code === item.shopCode)))
        .sort((a, b) => b.net - a.net || a.name.localeCompare(b.name));
  const person = asked === allKey
    ? asCard(allKey, ownShops.length > 1 ? `All shops (${ownShops.length})` : "All shops", shopCards, ownShops.length)
    : pickedShop
      ? asCard(asked, pickedShop.name, [pickedShop], 1)
      : data.people.find((item) => item.code === asked) || roster[0] || data.people[0] || null;
  const width = person?.achievement == null ? 0 : Math.max(0, Math.min(person.achievement, 100));

  // Region/Shop view: every branch the viewer may see, each with its own KPIs, optionally narrowed to one region.
  const shopView = query.view === "shop";
  const regions = (await readTerritories()) ?? {};
  const regionKey = query.region && regions[query.region] ? query.region : "";
  const branches = SHOPS.filter((shop) => (!within || within.includes(shop.code)) && (!regionKey || regions[regionKey]?.shops?.includes(shop.code)));
  const totalNet = data.people.filter((item) => branches.some((shop) => shop.code === item.shopCode)).reduce((total, item) => total + item.net, 0);
  const rows = branchMonth(data.people, branches, totalNet, data.shopNets).sort((a, b) => b.net - a.net || a.name.localeCompare(b.name));
  // the shop's own figure (every bill) is shown only when the feed carries it for every branch on the page
  const hasShopNet = rows.length > 0 && rows.every((row) => row.shopNet != null);
  const sumOf = (pick: (row: (typeof rows)[number]) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const allBills = sumOf((row) => row.bills);
  const allUnits = sumOf((row) => row.units);
  const allNet = sumOf((row) => row.net);
  const allTarget = sumOf((row) => row.target);
  // sales of the people with a target, over the targets: the same rule as each branch's Reached
  const targetNet = sumOf((row) => ((row.achievement ?? 0) / 100) * row.target);
  const hrefFor = (next: { view?: string; region?: string; who?: string }) => {
    const params = new URLSearchParams();
    const v = next.view ?? (shopView ? "shop" : "");
    const r = next.region ?? (shopView ? regionKey : "");
    if (v === "shop") params.set("view", "shop");
    if (v === "shop" && r) params.set("region", r);
    if (v !== "shop" && next.who) params.set("who", next.who);
    const text = params.toString();
    return text ? `/retail/month?${text}` : "/retail/month";
  };

  return (
    <Shell title="My month" email={email}>
      <ReadMore
        text={`One salesperson’s sales against the personal target. Sales include GST. Gift-card bills are out. A return stays with the person who rang it. Full days only, so today is not included${data.from && data.to ? `: ${dayLabel(data.from)} through ${dayLabel(data.to)}` : ""}. ${data.elapsed} of ${data.days} days. The figure is rounded down to one decimal, so it cannot tick up to the next mark.`}
        lines={3}
        className="mt-3 text-sm text-muted-foreground"
      />
      <ReadMore
        text={`A big bill is one purchase of ${data.bigBill ? money(data.bigBill) : "the set minimum"} or more. ${within ? "" : "Bills at the same shop, on the same day, within 10 minutes, for the same customer, are one purchase. "}Each seller on it is counted. Share of shop is this person’s sales divided by the people listed at that shop. A shop manager is left out of this list. A month-end pace appears after 5 full days.`}
        lines={3}
        className="mt-2 text-sm text-muted-foreground"
      />
      {data.staleHours != null && data.staleHours > 6 ? (
        <p className="mt-2 text-sm text-amber-700">These numbers are {Math.round(data.staleHours)} hours old, saved {savedLabel(data.generated)}.</p>
      ) : null}
      {data.error ? (
        <Card className="mt-4">
          <CardContent>
            <ReadMore text={data.error} lines={2} />
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="View" items={[{ href: hrefFor({ view: "" }), label: "Salesperson", current: !shopView }, { href: hrefFor({ view: "shop" }), label: "Region/Shop", current: shopView }]} />
        {shopView && Object.keys(regions).length ? (
          <NavMenu
            label="Region"
            items={[{ href: hrefFor({ view: "shop", region: "" }), label: "All regions", current: !regionKey }, ...Object.entries(regions).map(([key, region]) => ({ href: hrefFor({ view: "shop", region: key }), label: region.label || key, current: regionKey === key }))]}
          />
        ) : null}
      </div>

      {shopView ? (
        <div className="mt-6">
          <p className="text-sm font-medium">
            {data.label}
            {data.from && data.to ? ` · ${dayLabel(data.from)} through ${dayLabel(data.to)} (full days, today not included)` : ""}
          </p>
          {rows.length ? (
            <Card className="mt-3 py-0"><CardContent className="px-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Shop</TableHead>
                    <TableHead className="text-right">People</TableHead>
                    <TableHead className="text-right">{hasShopNet ? "Sales by people" : "Net sales"}</TableHead>
                    {hasShopNet ? <TableHead className="text-right">Other bills</TableHead> : null}
                    {hasShopNet ? <TableHead className="text-right">Shop sales</TableHead> : null}
                    <TableHead className="text-right">Target</TableHead>
                    <TableHead className="text-right">Reached</TableHead>
                    <TableHead className="text-right">At this pace</TableHead>
                    <TableHead className="text-right">Share</TableHead>
                    <TableHead className="text-right">Bills</TableHead>
                    <TableHead className="text-right">Units</TableHead>
                    <TableHead className="text-right">Average bill</TableHead>
                    <TableHead className="text-right">Units per bill</TableHead>
                    <TableHead className="text-right">Average piece</TableHead>
                    <TableHead className="text-right">Big bills</TableHead>
                    <TableHead className="text-right">Still to sell</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.code}>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.people}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(row.net)}</TableCell>
                      {hasShopNet ? <TableCell className="text-right tabular-nums">{money(row.others)}</TableCell> : null}
                      {hasShopNet ? <TableCell className="text-right tabular-nums font-medium">{money(row.shopNet)}</TableCell> : null}
                      <TableCell className="text-right tabular-nums">{money(row.target)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pct(row.achievement)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pct(row.projAchievement)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pct(row.share)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pkr.format(row.bills)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pkr.format(row.units)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(row.atv)}</TableCell>
                      <TableCell className="text-right tabular-nums">{ratio(row.upt)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(row.asp)}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.bigBills ? `${row.bigBills} · ${money(row.bigNet)}` : "None yet"}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(row.remaining)}</TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell className="font-semibold">Total</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{sumOf((row) => row.people)}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{money(allNet)}</TableCell>
                    {hasShopNet ? <TableCell className="text-right tabular-nums font-semibold">{money(sumOf((row) => row.others ?? 0))}</TableCell> : null}
                    {hasShopNet ? <TableCell className="text-right tabular-nums font-semibold">{money(sumOf((row) => row.shopNet ?? 0))}</TableCell> : null}
                    <TableCell className="text-right tabular-nums font-semibold">{money(sumOf((row) => row.target))}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{pct(allTarget > 0 ? (targetNet / allTarget) * 100 : null)}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">—</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{allNet > 0 ? "100%" : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{pkr.format(allBills)}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{pkr.format(allUnits)}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{money(allBills > 0 ? allNet / allBills : null)}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{ratio(allBills > 0 ? allUnits / allBills : null)}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{money(allUnits > 0 ? allNet / allUnits : null)}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{sumOf((row) => row.bigBills)}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{money(sumOf((row) => row.remaining ?? 0))}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent></Card>
          ) : (
            <p className="mt-6 text-sm text-muted-foreground">No shop is in this region.</p>
          )}
          <p className="mt-3 text-sm text-muted-foreground">
            Each branch is added up from the salespeople listed at it on this page&apos;s month. Ratios are worked from the totals, not averaged. Achievement is the sales of people with a personal target over those targets.
            {hasShopNet
              ? " Shop sales is every bill rung at the shop. Other bills is the part not counted under the people listed there: the manager's own bills, bills with no salesperson, and bills by someone listed at another shop (counted at their own shop instead). Shop sales matches the sale board's month figure less today's sales, because this page counts full days only."
              : ""}
          </p>
        </div>
      ) : (
      <>
      <form action="/retail/month" className="mt-4 flex flex-wrap items-center gap-3">
        <PeopleCombobox
          key={isShopCard ? asked : person?.code || ""}
          name="who"
          ariaLabel="Salesperson"
          defaultValue={isShopCard ? asked : person?.code || ""}
          placeholder="Pick a shop or a salesperson"
          searchPlaceholder="Search by shop or name…"
          emptyText="Nothing matches."
          options={[
            ...(ownShops.length > 1 ? [{ value: allKey, label: `All shops (${ownShops.length})`, group: "Shops" }] : []),
            ...ownShops.map((shop) => ({ value: `shop:${shop.code}`, label: shop.name, group: "Shops" })),
            ...roster.map((item) => ({ value: item.code, label: `${item.name} · ${item.shop}`, group: "On a roster" })),
            ...extra.map((item) => ({ value: item.code, label: item.name, group: "Not on a shop roster" })),
          ]}
        />
        <Button type="submit">Show</Button>
      </form>

      {person ? (
        <>
          <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">{person.name}</h2>
              <p className="text-sm text-muted-foreground">{person.offRoster ? "Not on a shop roster" : person.shop}</p>
            </div>
            <p className="text-sm font-medium">{data.label}</p>
          </div>

          <Card className="mt-4 py-0 text-center">
            <CardContent className="p-6">
              <p className="text-sm text-muted-foreground">Reached</p>
              <p className="mt-1 text-5xl font-semibold tabular-nums">{person.achievement == null ? "—" : `${one.format(person.achievement)}%`}</p>
              <p className="mt-2 text-sm text-muted-foreground">{money(person.net)} of the {money(person.target)} target</p>
              <Progress value={width} aria-label="Reached" className="mt-4" trackClassName="h-3" indicatorClassName="chart-grow-x rounded-full bg-foreground" />
              {data.rungs.length ? (
                <div className="mt-2 flex justify-between text-xs text-muted-foreground">
                  {data.rungs.map((pct) => <span key={pct}>{pct}%</span>)}
                </div>
              ) : null}
              <p className="mt-4 text-sm">{nextGoal(person, data.rungs)}</p>
            </CardContent>
          </Card>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ["Units per bill", person.upt == null ? "—" : person.upt.toFixed(2)],
              ["Average bill", money(person.atv)],
              ["Average piece", money(person.asp)],
              ["Big bills", String(person.bigBills), person.bigBills ? money(person.bigNet) : "None yet"],
              [isShopCard ? "Share of all shops" : "Share of shop", person.share == null ? (asked === allKey ? "100%" : "—") : `${one.format(person.share)}%`],
              ["Still to sell", money(person.remaining)],
              ["At this pace", money(person.projNet), person.projAchievement == null ? "A few more days are needed" : `${one.format(person.projAchievement)}% by month end`],
              ["Bills", pkr.format(person.bills), person.units ? `${pkr.format(person.units)} pieces` : ""],
            ].map(([label, value, sub]) => (
              <Card key={label}>
                <CardContent>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
                  {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
                </CardContent>
              </Card>
            ))}
          </div>

          {isShopCard ? (
            <>
              <h3 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Salespeople{pickedShop ? ` at ${pickedShop.name}` : ""}</h3>
              <Card className="mt-2 py-0"><CardContent className="px-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Salesperson</TableHead>
                      {pickedShop ? null : <TableHead>Shop</TableHead>}
                      <TableHead className="text-right">Sales</TableHead>
                      <TableHead className="text-right">Target</TableHead>
                      <TableHead className="text-right">Reached</TableHead>
                      <TableHead className="text-right">At this pace</TableHead>
                      <TableHead className="text-right">Bills</TableHead>
                      <TableHead className="text-right">Average bill</TableHead>
                      <TableHead className="text-right">Share of shop</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {staffList.map((item) => (
                      <TableRow key={item.code}>
                        <TableCell className="font-medium">
                          <Link href={hrefFor({ view: "", who: item.code })} className="underline-offset-2 hover:underline">{item.name}</Link>
                        </TableCell>
                        {pickedShop ? null : <TableCell className="text-muted-foreground">{item.shop}</TableCell>}
                        <TableCell className="text-right tabular-nums">{money(item.net)}</TableCell>
                        <TableCell className="text-right tabular-nums">{item.target > 0 ? money(item.target) : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{item.achievement == null ? "—" : `${one.format(item.achievement)}%`}</TableCell>
                        <TableCell className="text-right tabular-nums">{item.projAchievement == null ? "—" : `${one.format(item.projAchievement)}%`}</TableCell>
                        <TableCell className="text-right tabular-nums">{pkr.format(item.bills)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(item.atv)}</TableCell>
                        <TableCell className="text-right tabular-nums">{item.share == null ? "—" : `${one.format(item.share)}%`}</TableCell>
                      </TableRow>
                    ))}
                    {staffList.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={pickedShop ? 8 : 9} className="text-muted-foreground">No salesperson is listed here this month.</TableCell>
                      </TableRow>
                    ) : null}
                  </TableBody>
                </Table>
              </CardContent></Card>
              <p className="mt-2 text-xs text-muted-foreground">Highest sales first. Open a name for that person&apos;s card.</p>
            </>
          ) : null}
        </>
      ) : !data.error ? <p className="mt-6 text-sm text-muted-foreground">No salesperson is on this month yet.</p> : null}
      </>
      )}
    </Shell>
  );
}
