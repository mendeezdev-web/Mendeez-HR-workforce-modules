import { Info } from "@/components/info";
import { SHOPS } from "@/lib/constants";
import type { OutletView, OutletsQuery, OutletsView } from "@/lib/types";
import { Suspense } from "react";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { saveOutletTarget } from "@/lib/actions/outlets";
import { canSetMonthTargets } from "@/lib/month-targets";
import { isCeoApprover } from "@/lib/powers";
import { LoadingStatus } from "@/components/loading/loading-status";
import { TableSkeleton, TilesSkeleton } from "@/components/loading/skeletons";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { dbConfigured } from "@/lib/api/gtech";
import { getOutlet } from "@/lib/live/outlet";
import { getOutletShop } from "@/lib/live/outlet-shop";
import { canOpen, person, requireModule, shopLock } from "@/lib/access";
import { scopeFor } from "@/lib/access-shops";
import { inScope } from "@/lib/access-scope";
import { shopByCode } from "@/lib/shops";
import { TasksScore } from "./_tasks";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(n: number) {
  return "Rs " + pkr.format(Math.round(n));
}

function pct(part: number, whole: number) {
  if (!whole) return "—";
  return Math.round((part / whole) * 100) + "%";
}

/** The outlet view never throws: a failure comes back as a message the page can show. */
function loadView(code: string): Promise<OutletsView> {
  if (!dbConfigured()) return Promise.resolve({ data: null, error: "The database login is not set." });
  return getOutlet(code).then(
    (data) => ({ data, error: "" }),
    (e: unknown) => {
      const missing = e instanceof Error && e.message === "missing-db-env";
      return {
        data: null,
        error: missing
          ? "The database login is not set."
          : "GTech did not answer. The login is saved, but the SQL port may be blocked from this PC.",
      };
    },
  );
}

export default async function OutletsPage({ searchParams }: { searchParams: Promise<OutletsQuery> }) {
  const email = await requireModule("outlets");
  const q = await searchParams;
  const locked = shopLock(email);
  // The shops this person may see: one for a shop login, their territory for a regional manager, all for head office.
  const scope = await scopeFor(email);
  const shops = SHOPS.filter((s) => inScope(scope, s.code));
  const requested = shopByCode(String(q.shop || ""));
  const shop = requested && inScope(scope, requested.code) ? requested : shops.length === 1 ? shops[0] : null;
  // Links to the pages below are shown only to people those pages let in (same checks as each page).
  const seesPetty = true; // The petty page limits each login to the shops it may see.
  const seesDigest = scope.all;
  const setsTargets = canSetMonthTargets(canOpen(email, "ceo"), person(email)?.role, scope.all ? undefined : []);

  // The shell (header, shop picker) renders at once. The shop's content streams in behind it.
  return (
    <Shell title="My Outlet" email={email} info={<>One shop at a time. Stock, sales, and the team are for the shop you open. Cost and pay are not on this page.</>}>
      
      <div className="mt-3">
        <NavMenu label="Shop" items={shops.map((s) => ({ href: `/outlets?shop=${s.code}`, label: s.name, current: shop?.code === s.code }))} />
      </div>

      {seesPetty || seesDigest ? (
        <p className="mt-3 flex flex-wrap gap-4 text-sm">
          {seesPetty ? <Link href={`/outlets/petty${shop ? `?shop=${shop.code}` : ""}`} className="underline">Petty cash</Link> : null}
          {seesDigest ? <Link href="/outlets/digest" className="underline">Head-office digest</Link> : null}
        </p>
      ) : null}

      {!shop ? <Card className="mt-4"><CardContent>Pick a shop.</CardContent></Card> : null}
      {q.ok === "proposed" ? (
        <Alert variant="success" className="mt-4">
          <AlertDescription className="text-inherit">Sent to Ata. The target stays as it is until Ata approves the new one.</AlertDescription>
        </Alert>
      ) : null}
      {q.e ? (
        <Card className="mt-4">
          <CardContent>
            {q.e === "1"
              ? "Enter the shop target as a whole number of rupees."
              : q.e === "changed"
                ? "The targets changed while this page was open. Nothing was saved: reload and type it again."
                : q.e === "month"
                  ? "Targets can be set for this month and the next two only. Nothing was saved."
                  : q.e === "reason"
                  ? "Write why the target should change, so Ata can decide. Nothing was saved."
                  : q.e === "same"
                  ? "That is the target already saved. Nothing was changed."
                  : q.e === "whole"
                  ? "This month is not approved yet. Approve the whole month under CEO, Sales targets first. Nothing was saved."
                  : "The target could not be saved. Nothing was changed: try again."}
          </CardContent>
        </Card>
      ) : null}
      {shop ? (
        <Suspense key={shop.code} fallback={<OutletSkeleton />}>
          <OutletBody code={shop.code} canSetTargets={setsTargets} approves={isCeoApprover(email)} q={q} />
        </Suspense>
      ) : null}
    </Shell>
  );
}

async function OutletBody({ code, canSetTargets, approves, q }: { code: string; canSetTargets: boolean; approves: boolean; q: OutletsQuery }) {
  // Start the outlet view now so it runs alongside the shop board, not after it.
  const view = loadView(code);
  const board = await getOutletShop(code);

  if (!board.error) {
    return (
      <>
        <ShopBoard board={board} canSetTargets={canSetTargets} />
        <Suspense fallback={<TasksSkeleton />}>
          <TasksScore code={code} q={q} />
        </Suspense>
        <Suspense fallback={<StockSkeleton />}>
          <StockSection view={view} q={q} />
        </Suspense>
      </>
    );
  }

  // The shop board is not available: fall back to the outlet view for the whole page.
  const { data, error } = await view;
  return (
    <>
      {error ? <Card className="mt-4"><CardContent><ReadMore text={error} lines={2} /></CardContent></Card> : null}
      {data ? (
        <>
          <FallbackView data={data} q={q} canSetTargets={canSetTargets} approves={approves} />
          <Suspense fallback={<TasksSkeleton />}>
            <TasksScore code={code} q={q} />
          </Suspense>
          <StockBlock data={data} q={q} />
        </>
      ) : null}
    </>
  );
}

async function StockSection({ view, q }: { view: Promise<OutletsView>; q: OutletsQuery }) {
  const { data, error } = await view;
  if (!data) {
    return <Card className="mt-4"><CardContent><ReadMore text={`Live stock and today's till are waiting. ${error}`} lines={2} /></CardContent></Card>;
  }
  return <StockBlock data={data} q={q} />;
}

function FallbackView({ data, q, canSetTargets, approves }: { data: OutletView; q: OutletsQuery; canSetTargets: boolean; approves: boolean }) {
  const team = slicePage(data.team || [], readPage(q.page));
  const elapsed = Number(data.through.slice(8, 10));
  const dim = new Date(Number(data.month.slice(0, 4)), Number(data.month.slice(5, 7)), 0).getDate();
  const pace = data.target && dim ? Math.round((data.target * elapsed) / dim) : null;

  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground">
        {data.name} · {data.month} through {data.through}. Sales include GST. GiftKarte is out.
      </p>
      <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
        <Stat label="Today" value={money(data.todayNet)} />
        <Stat label="Month net" value={money(data.monthNet)} />
        <Stat label="Month target" value={data.target ? money(data.target) : "—"} />
        <Stat label="Pace" value={pace != null ? money(pace) : "—"} />
      </section>
      <Card className="mt-4">
        <CardContent>
          <ReadMore
            text={`${data.target ? `${pct(data.monthNet, data.target)} of the month target. Pace is the target times ${elapsed} of ${dim} days. Target source: ${data.targetSource}.` : `${data.targetSource}.`} ${num.format(data.monthBills)} bills · ${num.format(data.monthUnits)} units · returns ${money(data.monthReturns)}.`}
            lines={2}
          />
        </CardContent>
      </Card>
      {canSetTargets ? (
        <form action={saveOutletTarget} className="mt-3 flex flex-wrap items-end gap-3">
          <input type="hidden" name="shop" value={data.code} />
          <input type="hidden" name="month" value={data.month} />
          <Label className="grid justify-items-start gap-1 leading-normal font-normal">
            <span className="text-muted-foreground">Shop target for {data.month}</span>
            <Input name="target" inputMode="numeric" defaultValue={data.target || ""} className="w-48" />
          </Label>
          {approves ? null : (
            <Label className="grid justify-items-start gap-1 leading-normal font-normal">
              <span className="text-muted-foreground">Why it should change</span>
              <Input name="note" required maxLength={1000} className="w-72" />
            </Label>
          )}
          <Button type="submit">{approves ? "Save target" : "Send to Ata"}</Button>
        </form>
      ) : null}

      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Team</h2>
      <ReadMore text="Ranked by net sales at this shop. A personal target appears only when that person is on the roster. A missing roster row is left blank." lines={2} className="mt-1 text-sm text-muted-foreground" />
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Rank</TableHead>
                <TableHead>Person</TableHead>
                <TableHead className="text-right">Bills</TableHead>
                <TableHead className="text-right">Returns</TableHead>
                <TableHead className="text-right">Net sales</TableHead>
                <TableHead className="text-right">Target</TableHead>
                <TableHead className="text-right">Of target</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {team.rows.map((p, i) => (
                <TableRow key={p.code}>
                  <TableCell>{team.from + i}</TableCell>
                  <TableCell>
                    {p.name}
                    {p.name !== p.code ? <span className="text-neutral-400"> · {p.code}</span> : null}
                  </TableCell>
                  <TableCell className="text-right">{num.format(p.bills)}</TableCell>
                  <TableCell className="text-right">{money(p.returns)}</TableCell>
                  <TableCell className="text-right">{money(p.net)}</TableCell>
                  <TableCell className="text-right">{p.target ? money(p.target) : "—"}</TableCell>
                  <TableCell className="text-right">{p.target ? pct(p.net, p.target) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pager {...team} href={(n) => pageHref("/outlets", { shop: data.code, e: q.e, stock: q.stock, tp: q.tp, tfrom: q.tfrom, tto: q.tto }, n)} />
    </>
  );
}

function StockBlock({ data, q }: { data: OutletView; q: OutletsQuery }) {
  const stock = slicePage(data.stock || [], readPage(q.stock));
  return (
    <>
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Stock</h2>
      <ReadMore
        text={`${num.format(data.stockDesigns)} designs, ${num.format(data.stockUnits)} units in this shop. Packaging, non-Mendeez brands, and B-grade are out. Photos are from Shopify for the fullest designs. The price is the selling price.${data.stockDesigns > data.stock.length ? ` Showing ${data.stock.length}.` : ""}`}
        lines={2}
        className="mt-1 text-sm text-muted-foreground"
      />
      <Card className="mt-2 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Photo</TableHead>
                <TableHead>Design</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">On hand</TableHead>
                <TableHead className="text-right">Price</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stock.rows.map((s) => (
                <TableRow key={s.design}>
                  <TableCell>
                    {s.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={s.image} alt="" className="h-12 w-12 object-cover rounded-md bg-muted" />
                    ) : (
                      <span className="text-neutral-300">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {s.name || s.design}
                    <span className="block text-neutral-400">{s.design}</span>
                  </TableCell>
                  <TableCell>{s.category}</TableCell>
                  <TableCell className="text-right">{num.format(s.units)}</TableCell>
                  <TableCell className="text-right">{s.price ? money(s.price) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pager {...stock} href={(n) => pageHref("/outlets", { shop: data.code, e: q.e, page: q.page, tp: q.tp, tfrom: q.tfrom, tto: q.tto }, n, "stock")} />
    </>
  );
}

function OutletSkeleton() {
  return (
    <div className="mt-6 flex flex-col gap-4">
      <LoadingStatus text="Loading this shop…" />
      <TilesSkeleton />
      <TableSkeleton />
    </div>
  );
}

function TasksSkeleton() {
  return (
    <div className="mt-8 flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Daily tasks score</h2>
      <LoadingStatus text="Reading the walk, stock count and cash records…" />
      <TableSkeleton rows={4} />
    </div>
  );
}

function StockSkeleton() {
  return (
    <div className="mt-8 flex flex-col gap-3">
      <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Stock</h2>
      <LoadingStatus text="Loading stock…" />
      <TableSkeleton />
    </div>
  );
}

function savedLabel(stamp: string) {
  const day = stamp.slice(0, 10);
  if (!day) return stamp;
  const label = new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const time = stamp.slice(11, 16);
  return time ? `${label} ${time}` : label;
}

function growth(now: number, then: number) {
  if (!then) return "—";
  const change = ((now - then) / Math.abs(then)) * 100;
  const up = change >= 0;
  return <span className={up ? "font-medium text-emerald-700" : "font-medium text-red-700"}>{up ? "+" : ""}{change.toFixed(0)}%</span>;
}

function ShopBoard({ board, canSetTargets }: { board: NonNullable<Awaited<ReturnType<typeof getOutletShop>>>; canSetTargets: boolean }) {
  const done = board.gap <= 0 && board.target > 0;
  const onTrack = board.projectedPct >= 100;
  const headline = !board.target
    ? board.targetPending ? "Target pending." : "No shop target is approved for this month."
    : done
      ? `Target reached, ${board.achieved}% of the month.`
      : board.left <= 0
        ? `The month is over, finished at ${board.achieved}% of the target.`
        : onTrack
          ? `On track. At this pace the month finishes at ${board.projectedPct}%.`
          : `Behind. At this pace the month finishes at ${board.projectedPct}% of the target.`;
  const avgBill = board.bills > 0 ? board.sold / board.bills : 0;
  const billsNeeded = avgBill > 0 && board.left > 0 ? board.perDayNeeded / avgBill : 0;
  const billsSoFar = board.elapsed > 0 ? board.bills / board.elapsed : 0;
  const lift = board.perDaySoFar > 0 && board.perDayNeeded > board.perDaySoFar ? Math.round((board.perDayNeeded / board.perDaySoFar - 1) * 100) : 0;

  return (
    <section className="mt-6">
      <h2 className="text-lg font-semibold">{board.name}</h2>
      <ReadMore text={`${board.label}. The target, the sales, and the pace use full days through ${savedLabel(board.through)}. Today is not in that pace. Sales include GST. Gift-card bills are out. A return stays with the person who rang it. Saved ${savedLabel(board.saved)}.`} lines={3} className="mt-2 text-sm text-muted-foreground" />
      {board.targetPending ? (
        <Alert variant="warning" className="mt-3">
          <AlertDescription className="text-inherit">
            Target pending: Ata has not approved this month&apos;s targets yet. Sales show as usual; commission waits.{" "}
            {canSetTargets ? <Link href="/retail/targets" className="underline underline-offset-2">Open the month targets</Link> : null}
          </AlertDescription>
        </Alert>
      ) : null}
      <Card className="mt-3"><CardContent>{headline}</CardContent></Card>
      {board.target > 0 && !done ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Still to sell" value={money(board.gap)} />
          <Stat label="Days left" value={`${num.format(board.left)} of ${num.format(board.days)}`} />
          <Stat label="Needed per day" value={board.left > 0 ? money(board.perDayNeeded) : "—"} />
          <Stat label="Pace so far" value={money(board.perDaySoFar)} />
        </div>
      ) : null}
      {board.target > 0 && !done && board.left > 0 ? (
        <ReadMore
          text={board.perDaySoFar > 0
            ? lift > 0
              ? `That is ${lift}% more per day than the average so far.${avgBill > 0 ? ` At an average bill of ${money(avgBill)}, that is about ${billsNeeded.toFixed(1)} bills a day, against ${billsSoFar.toFixed(1)} so far.` : ""}`
              : "The current pace already covers what is left."
            : `No sales are counted yet. Every remaining day needs ${money(board.perDayNeeded)}.`}
          lines={2}
          className="mt-3 text-sm text-muted-foreground"
        />
      ) : null}
      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Target" value={board.target ? money(board.target) : "—"} />
        <Stat label="Sold so far" value={money(board.sold)} />
        <Stat label="Achieved" value={board.target ? `${board.achieved}%` : "—"} />
        <Stat label="At this pace" value={board.target ? `${money(board.projected)} · ${board.projectedPct}%` : "—"} />
      </div>
      <ReadMore
        text={`${num.format(board.bills)} bills · ${num.format(board.units)} pieces · ${board.bills ? `${(board.units / board.bills).toFixed(1)} pieces per bill` : "no bills"} · phone on ${board.capture == null ? "—" : `${board.capture}%`} of bills.${board.latestDay ? ` Latest day in the sales history is ${savedLabel(board.latestDay)}${board.latestNet != null ? `, ${money(board.latestNet)}` : ""}.` : ""}${board.historyThrough && board.historyThrough < pktDay() ? ` The comparison below runs through ${savedLabel(board.historyThrough)}.` : ""}`}
        lines={2}
        className="mt-3 text-sm text-muted-foreground"
      />
      {!board.target && canSetTargets ? (
        <p className="mt-3 text-sm">
          <Link href="/retail/targets" className="underline underline-offset-2">Set the shop targets for the month</Link>
        </p>
      ) : null}

      <h2 className="mt-8 text-sm font-medium">This shop against itself{" "}<Info>Month to date uses the same number of days. The week is the last 7 days against the 7 before. Net of returns.</Info></h2>
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Period</TableHead>
              <TableHead className="text-right">This</TableHead>
              <TableHead className="text-right">Then</TableHead>
              <TableHead className="text-right">Change</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {board.compare.map((row) => (
              <TableRow key={row.label}>
                <TableCell>
                  {row.label}
                  <span className="block text-muted-foreground">{row.when}{row.then.days ? "" : " · no sales in that period"}</span>
                </TableCell>
                <TableCell className="text-right">{money(row.now.net)}<span className="block text-muted-foreground">{num.format(row.now.bills)} bills</span></TableCell>
                <TableCell className="text-right">{money(row.then.net)}<span className="block text-muted-foreground">{num.format(row.then.bills)} bills</span></TableCell>
                <TableCell className="text-right">{growth(row.now.net, row.then.net)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <h2 className="mt-8 text-sm font-medium">Team</h2>
      <ReadMore text={`Sold is at this shop, through ${savedLabel(board.through)}. The pace mark is ${board.pacePct}% of the month. A person at or above that is on time. A manager has no personal target. Someone not on the roster is marked.`} lines={2} className="mt-1 text-sm text-muted-foreground" />
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Person</TableHead>
              <TableHead className="text-right">Target</TableHead>
              <TableHead className="text-right">Sold</TableHead>
              <TableHead className="text-right">Achieved</TableHead>
              <TableHead className="text-right">Month-end pace</TableHead>
              <TableHead className="text-right">Bills</TableHead>
              <TableHead className="text-right">Pieces per bill</TableHead>
              <TableHead className="text-right">Phone on bill</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {board.team.map((person) => (
              <TableRow key={person.code}>
                <TableCell>
                  {person.name}
                  {person.extra ? <span className="text-muted-foreground"> · not on the roster</span> : null}
                </TableCell>
                <TableCell className="text-right">{person.target ? money(person.target) : "—"}</TableCell>
                <TableCell className="text-right">{money(person.sold)}</TableCell>
                <TableCell className="text-right">{person.achievement == null ? "—" : `${person.achievement}%`}</TableCell>
                <TableCell className="text-right">{person.projected == null ? "—" : money(person.projected)}</TableCell>
                <TableCell className="text-right">{num.format(person.bills)}</TableCell>
                <TableCell className="text-right">{person.bills ? (person.units / person.bills).toFixed(1) : "—"}</TableCell>
                <TableCell className="text-right">{person.capture == null ? "—" : `${person.capture}%`}</TableCell>
              </TableRow>
            ))}
            {!board.team.length ? (
              <TableRow>
                <TableCell colSpan={8} className="text-muted-foreground">Nobody is listed at this shop.</TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

function pktDay() {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="text-xl font-semibold mt-1 tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}
