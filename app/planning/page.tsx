import { Info } from "@/components/info";
import { FormBusy } from "@/components/form-busy";
import { BUY_RANKS, BUY_RANK_LABEL, DAILY_WINDOWS, DAILY_WINDOW_LABEL, EX_GROUPS, EX_GROUP_LABEL, MOVE_OFFERS, MOVE_OFFER_LABEL, MOVE_OFFER_LONG, MOVE_SORTS, MOVE_SORT_LABEL, MOVE_STAGES, MOVE_STAGE_GUIDE, PLANNING_VIEWS, PRICE_OFFER_LABEL, PRICE_SHOWS, PRICE_SHOW_LABEL, THROUGH_BANDS, THROUGH_BAND_LABEL } from "@/lib/constants";
import type { PlanningPlanningView, PlanningView } from "@/lib/types";
import { Suspense } from "react";
import { BlockLoading } from "@/components/block-loading";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { dbConfigured } from "@/lib/api/gtech";
import { buyHref, getBuyList } from "@/lib/live/planning-buy";
import { getStockCommand } from "@/lib/live/planning-command";
import { cuttingHref, getCuttingSheet } from "@/lib/live/planning-cutting";
import { getPoPlan, poHref, trendLabel } from "@/lib/live/planning-po";
import { getPoAccuracy } from "@/lib/live/planning-accuracy";
import { getNetworkRestock } from "@/lib/live/planning-restock";
import { getSlowMovers } from "@/lib/live/planning-slow";
import { dailyHref, getDailySales } from "@/lib/live/planning-daily";
import { getSellThrough, throughHref } from "@/lib/live/planning-sellthrough";
import { channelLabel, exhaustedHref, getExhausted, statusLabel } from "@/lib/live/planning-exhausted";
import { getPriceList, priceHref } from "@/lib/live/planning-prices";
import { getMovementPlan, moveHref, moveScope } from "@/lib/live/planning-moves";
import { getRecentTransfers } from "@/lib/live/planning-transfers";
import { getPlanning } from "@/lib/live/planning";
import { getProduction } from "@/lib/live/production";
import { requireUser } from "@/lib/session";
import { canOpen, person, shopLock } from "@/lib/access";
import { BuyBuilder, BuyDrafts } from "./_buy-builder";
import { markPricePlanApplied, savePricePlan } from "@/lib/actions/discount-plan";
import { BUY_POLICY_KEY, BUY_POLICY_ROLES, PO_DRAFTS_KEY, READ_ONLY_ROLES } from "@/lib/constants";
import type { PoDraftsDoc } from "@/lib/types";
import { readAppConfig } from "@/lib/live/app-config";
import { draftsDoc } from "@/lib/buy-order";
import { AskPanel } from "@/components/ask-panel";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");

function dbError(e: unknown) {
  return e instanceof Error && e.message === "missing-db-env"
    ? "The database login is not set."
    : "GTech did not answer. The login is saved, but the SQL port may be blocked from this PC.";
}

export default async function PlanningPage({ searchParams }: { searchParams: Promise<{ view?: string; page?: string; q?: string; stage?: string; shop?: string; sort?: string; dir?: string; offer?: string; gap?: string; rank?: string; cat?: string; sup?: string; show?: string; group?: string; cut?: string; sku?: string; when?: string; under?: string; band?: string; win?: string; lead?: string; cover?: string; e?: string; ok?: string }> }) {
  const email = await requireUser();
  const q = await searchParams;
  const view = (PLANNING_VIEWS.some((v) => v[0] === q.view) ? q.view : "command") as PlanningPlanningView;
  let error = "";
  if (view !== "command" && view !== "moves" && view !== "transfers" && view !== "buy" && view !== "cutting" && view !== "po" && view !== "accuracy" && view !== "restock" && view !== "slow" && view !== "through" && view !== "daily" && view !== "prices" && view !== "exhausted" && !dbConfigured()) error = "The database login is not set.";

  return (
    <Shell title="Planning" email={email}>
      <ReadMore
        className="text-sm text-muted-foreground"
        lines={2}
        text="These are suggestions. Nothing here writes stock into GTech. A colour moves whole, a unit is promised once, e-commerce is never a destination, and a new arrival has 45 days before it can be pulled."
      />
      <div className="mt-3">
        <NavMenu
          label="View"
          items={PLANNING_VIEWS.map(([id, label]) => ({
            href: id === "command" ? "/planning" : `/planning?view=${id}`,
            label,
            current: view === id,
          }))}
        />
      </div>
      <p className="mt-3 text-sm">
        <Link href="/planning/orders" className="underline">Open orders</Link>
        <span className="mx-2 text-muted-foreground">·</span>
        <Link href="/planning/bounty" className="underline">Old-stock bounty list</Link>
        <span className="mx-2 text-muted-foreground">·</span>
        <Link href="/planning/push" className="underline">Push to shops</Link>
      </p>
      {/* keyed on the view: the header and the view menu show at once, and a new view shows its own loading block */}
      <Suspense key={view} fallback={<BlockLoading label={PLANNING_VIEWS.find((v) => v[0] === view)?.[1] || "this view"} />}>
      {view === "command" ? <Command page={readPage(q.page)} q={q.q} /> : null}
      {view === "moves" ? <Movement page={readPage(q.page)} gapPage={readPage(q.gap)} stage={q.stage} shop={q.shop} q={q.q} sort={q.sort} dir={q.dir} offer={q.offer} cost={canOpen(email, "finance") || canOpen(email, "ceo")} /> : null}
      {view === "transfers" ? <Transfers page={readPage(q.page)} q={q.q} /> : null}
      {view === "buy" ? <Buy page={readPage(q.page)} supPage={readPage(q.sup)} rank={q.rank} cat={q.cat} q={q.q} lead={q.lead} cover={q.cover} flag={{ e: q.e, ok: q.ok }} email={email} /> : null}
      {view === "cutting" ? <Cutting page={readPage(q.page)} skuPage={readPage(q.sku)} q={q.q} cut={q.cut} /> : null}
      {view === "po" ? <Purchase page={readPage(q.page)} q={q.q} when={q.when} /> : null}
      {view === "accuracy" ? <Accuracy page={readPage(q.page)} underPage={readPage(q.under)} q={q.q} /> : null}
      {view === "restock" ? <Restock page={readPage(q.page)} q={q.q} /> : null}
      {view === "slow" ? <Slow page={readPage(q.page)} q={q.q} /> : null}
      {view === "through" ? <SellThrough page={readPage(q.page)} q={q.q} band={q.band} /> : null}
      {view === "daily" ? <Daily page={readPage(q.page)} win={q.win} /> : null}
      {view === "prices" ? <Prices page={readPage(q.page)} show={q.show} q={q.q} email={email} flag={{ e: q.e, ok: q.ok }} /> : null}
      {view === "exhausted" ? <Exhausted page={readPage(q.page)} group={q.group} q={q.q} /> : null}
      {error ? <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{error}</p> : null}
      {!error && view === "sourcing" ? <Sourcing page={readPage(q.page)} /> : null}
      {!error && view !== "command" && view !== "moves" && view !== "transfers" && view !== "buy" && view !== "cutting" && view !== "po" && view !== "accuracy" && view !== "restock" && view !== "slow" && view !== "through" && view !== "daily" && view !== "prices" && view !== "exhausted" && view !== "sourcing" ? <Board view={view} page={readPage(q.page)} /> : null}
      </Suspense>
      {canOpen(email, "planning") ? (
        <AskPanel dept="planning" examples={["Which categories need buying first?", "What is over policy?", "How much cover do we have?"]} />
      ) : null}
    </Shell>
  );
}

async function Command({ page, q }: { page: number; q?: string }) {
  const data = await getStockCommand({ q });
  if (data.error || !("sellable" in data)) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  const never = data.classes.packaging + data.classes.bGrade + data.classes.defect + data.classes.samples + data.classes.consignment;
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`Sellable stock is A-grade, our brands, at the nine shops, the warehouse, and e-commerce. Saved ${data.generated || "earlier"}. Need is the recent sell rate times the cover for that class. Winter is judged on one season. Pieces only.`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Sellable stock" value={`${num.format(data.sellable)} pcs`} />
        <Stat label="Months of cover" value={data.cover == null ? "—" : String(data.cover)} />
        <Stat label="Excess / short" value={`${num.format(data.excess)} / ${num.format(data.short)}`} />
        <Stat label="On order" value={`${num.format(data.onOrder)} pcs`} />
      </section>
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={2}
        text={`Sells ${num.format(data.perMonth)} pieces a month. Cover policy is ${data.policy.fashion} months for fashion, ${data.policy.basics} for basics, and ${data.policy.accessories} for accessories and perfume.${data.onOrderMonths != null ? ` On order is about ${data.onOrderMonths} more months.` : ""}${data.lost ? ` Size gaps in ${data.lostMonth || "the last month"}: ${num.format(data.lost)} pieces, ${num.format(data.lostFixable)} of them were at the warehouse.` : ""}${data.flowIn ? ` Last three months: received ${num.format(data.flowIn)}, sold ${num.format(data.flowOut)}, so stock went ${data.flowNet < 0 ? "down" : "up"} ${num.format(Math.abs(data.flowNet))}.` : ""}`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Sellable" value={num.format(data.classes.sellable)} />
        <Stat label="Exhausted, confirmed" value={num.format(data.classes.exhausted)} />
        <Stat label="Never for sale" value={num.format(never)} />
      </section>
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={2}
        text={`Never for sale is packaging ${num.format(data.classes.packaging)}, B-grade ${num.format(data.classes.bGrade)}, the defect bin ${num.format(data.classes.defect)}, samples ${num.format(data.classes.samples)}, and consignment ${num.format(data.classes.consignment)}.${data.classes.waiting ? ` ${num.format(data.classes.waitingDesigns)} designs, ${num.format(data.classes.waiting)} pieces, are proposed as exhausted and not decided yet.` : ""}${data.unsold ? ` ${num.format(data.unsold)} sellable pieces have had no sale in 90 days.` : ""}`}
      />
      <div className="mt-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <p className="text-sm font-medium">This week</p>
        <ReadMore
          className="mt-2 text-sm"
          lines={2}
          text={`${num.format(data.buy)} categories are below the cover they need before an order can land.${data.buyNames.length ? ` Including ${data.buyNames.join(", ")}${data.buy > data.buyNames.length ? ` and ${num.format(data.buy - data.buyNames.length)} more` : ""}.` : ""}`}
        />
        <ReadMore
          className="mt-1 text-sm"
          lines={2}
          text={`${num.format(data.over)} categories are over policy even before new orders arrive.${data.overNames.length ? ` Including ${data.overNames.join(", ")}${data.over > data.overNames.length ? ` and ${num.format(data.over - data.overNames.length)} more` : ""}.` : ""}`}
        />
        <ReadMore
          className="mt-1 text-sm"
          lines={2}
          text={`${num.format(data.hold)} categories are inside the policy. The movement list, the buy list, and this week’s prices are the next planning pages.`}
        />
      </div>
      {data.gapNote ? <ReadMore className="mt-3 text-sm text-muted-foreground" lines={2} text={`Online sales in GTech are missing for ${data.gapNote}. Those months are flagged, not estimated.`} /> : null}
      <form action="/planning" className="mt-4 flex flex-wrap items-end gap-2">
        <label className="text-sm">Category <input name="q" defaultValue={data.q} className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <button type="submit" className="rounded-md border px-3 py-1 text-sm">Search<FormBusy /></button>
      </form>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Category</TableHead>
              <TableHead>Class</TableHead>
              <TableHead className="text-right">Pieces</TableHead>
              <TableHead className="text-right">Need</TableHead>
              <TableHead className="text-right">Cover</TableHead>
              <TableHead className="text-right">Gap</TableHead>
              <TableHead className="text-right">Central</TableHead>
              <TableHead className="text-right">Shops</TableHead>
              <TableHead className="text-right">Online</TableHead>
              <TableHead className="text-right">On order</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.category}>
                <TableCell>{row.category}<span className="block text-muted-foreground">{num.format(row.designs)} designs</span></TableCell>
                <TableCell className="capitalize">{row.cls || "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.pieces)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.need == null ? "—" : num.format(row.need)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.cover == null ? "—" : `${row.cover} mo`}</TableCell>
                <TableCell className="text-right tabular-nums">{row.gap == null ? "—" : row.gap < 0 ? `${num.format(Math.abs(row.gap))} short` : `${num.format(row.gap)} over`}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.central)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.shops)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.ecom)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.onOrder)}</TableCell>
                <TableCell>{row.status === "BUY" ? "Buy" : row.status === "OVER" ? "Over policy" : row.status === "HOLD" ? "Hold" : row.status === "NO POLICY" ? "No cover policy set" : row.status || "—"}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={11} className="text-muted-foreground">No category matches.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/planning", { q: data.q || undefined }, n)} />
      {data.months.length ? (
        <>
          <h2 className="mt-8 text-sm font-medium">Stock flow</h2>
          <ReadMore className="mt-1 text-sm text-muted-foreground" lines={2} text="Received from suppliers, sold, and the closing stock. A month marked online-gap is missing the GTech online table." />
          <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Month</TableHead>
                  <TableHead className="text-right">Received</TableHead>
                  <TableHead className="text-right">Sold</TableHead>
                  <TableHead className="text-right">Shops</TableHead>
                  <TableHead className="text-right">Online</TableHead>
                  <TableHead className="text-right">Closing</TableHead>
                  <TableHead>Closing basis</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.months.map((row) => (
                  <TableRow key={row.month}>
                    <TableCell>{row.month}{row.gap ? " · online gap" : ""}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.received)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.sold)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.shops)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.online)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.closing)}</TableCell>
                    <TableCell className="capitalize">{row.basis || "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}
      {data.places.length ? (
        <>
          <h2 className="mt-8 text-sm font-medium">What the closed shops sent back</h2>
          <ReadMore className="mt-1 text-sm text-muted-foreground" lines={2} text={`${num.format(data.closed.returned)} pieces were sent out. ${num.format(data.closed.still)} are still here, and ${num.format(data.closed.dead)} of those have had no sale in 90 days.`} />
          <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Closed location</TableHead>
                  <TableHead className="text-right">Sent out</TableHead>
                  <TableHead className="text-right">To central</TableHead>
                  <TableHead className="text-right">Still here</TableHead>
                  <TableHead className="text-right">Sold</TableHead>
                  <TableHead className="text-right">No sale in 90 days</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.places.map((row) => (
                  <TableRow key={row.location}>
                    <TableCell>{row.location}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.returned)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.central)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.still)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.sold)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.dead)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

async function load() {
  try {
    return { data: await getPlanning(), error: "" };
  } catch (e) {
    return { data: null as PlanningView | null, error: dbError(e) };
  }
}

async function Board({ view, page }: { view: Exclude<PlanningPlanningView, "sourcing" | "command" | "moves" | "transfers" | "buy" | "cutting" | "po" | "accuracy" | "restock" | "slow" | "through" | "daily" | "prices" | "exhausted">; page: number }) {
  const { data, error } = await load();
  if (error || !data) return <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">{error}</p>;
  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground">Pieces only.</p>
      {view === "sizes" ? <Sizes data={data} page={page} view={view} /> : null}
    </>
  );
}

async function Exhausted({ page, group, q }: { page: number; group?: string; q?: string }) {
  const data = await getExhausted({ group, q });
  if (data.error || !("rows" in data)) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  const rule = data.rule;
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`Stock that was tried and still does not sell, saved ${data.generated || "earlier"}. A confirmed design leaves the sellable number. Pieces only, ordered by pieces on hand. Confirming an exit, or keeping a design sellable, still happens on the current dashboard. Nothing here writes to GTech.`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Firm, waiting" value={`${num.format(data.waiting)} designs`} />
        <Stat label="Firm pieces" value={`${num.format(data.waitingPieces)} pcs`} />
        <Stat label="Basics to check" value={`${num.format(data.basicsPieces)} pcs`} />
        <Stat label="Confirmed out" value={`${num.format(data.confirmed)} designs`} />
      </section>
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={2}
        text={`The rule: ${num.format(rule.minUnits)} pieces or more, oldest piece ${num.format(rule.minAge)} days or more, and sales of ${rule.maxRate} a month or less, or ${rule.minCover} months of cover or more.${rule.tried ? " It has already been on a discount." : ""}${rule.winter ? " Winter lines stay off the firm list until the season has run." : ""}${rule.basics ? " A basic is checked against the shops' unmet sizes before it is written off." : ""} A confirmed design comes back if it sells more than ${rule.comebackRate} a month for ${num.format(rule.comebackMonths)} months.${data.kept ? ` ${num.format(data.kept)} designs were kept sellable.` : ""}${data.winter ? ` Winter excluded: ${num.format(data.winter)} designs, ${num.format(data.winterPieces)} pieces.` : ""}`}
      />
      <div className="mt-4">
        <NavMenu label="List" items={EX_GROUPS.map((item) => ({ href: exhaustedHref({ group: item, q: data.q }), label: `${EX_GROUP_LABEL[item]} · ${num.format(item === "firm" ? data.firm : item === "basics" ? data.basics : data.winter)}`, current: data.group === item }))} />
      </div>
      <form action="/planning" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="exhausted" />
        {data.group !== "firm" ? <input type="hidden" name="group" value={data.group} /> : null}
        <label className="text-sm">Design or category <input name="q" defaultValue={data.q} className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <button type="submit" className="rounded-md border px-3 py-1 text-sm">Search<FormBusy /></button>
      </form>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Design</TableHead>
              <TableHead className="text-right">Pieces</TableHead>
              <TableHead className="text-right">Age</TableHead>
              <TableHead className="text-right">A month</TableHead>
              <TableHead className="text-right">Cover</TableHead>
              <TableHead>Where</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.design}>
                <TableCell>
                  {row.name}
                  <span className="block text-muted-foreground">{row.design} · {row.category}{row.floor ? "" : " · never on a floor"}</span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.pieces)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.age)} d</TableCell>
                <TableCell className="text-right tabular-nums">{row.rate}</TableCell>
                <TableCell className="text-right tabular-nums">{row.cover == null ? "∞" : `${row.cover} mo`}</TableCell>
                <TableCell>Warehouse {num.format(row.central)} · shops {num.format(row.shops)} · online {num.format(row.online)}</TableCell>
                <TableCell>{statusLabel(row.status)}{row.channel ? <span className="block text-muted-foreground">{channelLabel(row.channel)}</span> : null}{row.decided ? <span className="block text-muted-foreground">{row.decided}</span> : null}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">Nothing in this list.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/planning", { view: "exhausted", group: data.group === "firm" ? undefined : data.group, q: data.q || undefined }, n)} />
      {data.comeback.length ? (
        <>
          <h2 className="mt-8 text-sm font-medium">Selling again</h2>
          <ReadMore className="mt-1 text-sm text-muted-foreground" lines={2} text="Confirmed designs that now sell more than the comeback rate. Reopening them still happens on the current dashboard." />
          <ul className="mt-2 text-sm">
            {data.comeback.map((row) => <li key={row.design}>{row.name} · {row.design} · {row.rate} a month</li>)}
          </ul>
        </>
      ) : null}
    </>
  );
}

function offer(value: string) {
  return PRICE_OFFER_LABEL[value] || value || "Full price";
}

function cover(value: number | null) {
  return value == null ? "∞" : value.toFixed(1);
}

async function Prices({ page, show, q, email, flag }: { page: number; show?: string; q?: string; email: string; flag: { e?: string; ok?: string } }) {
  const data = await getPriceList({ show, q });
  if (data.error || !("rows" in data)) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  const loop = data.loop;
  const canSave = !shopLock(email) && !READ_ONLY_ROLES.has(person(email)?.role || "");
  const flagText = flag.ok === "saved" ? "The rules' suggestions are saved as the plan." : flag.ok === "applied" ? "The plan is marked as applied." : flag.e === "changed" ? "Someone else changed the plan a moment ago. Look again and retry." : flag.e === "legacy" ? "The saved plan is the old hand-locked list. Save the rules' suggestions first." : flag.e === "no-plan" ? "There is no saved plan to mark." : flag.e === "already" ? "The plan is already marked as applied." : flag.e ? "That could not be saved." : "";
  return (
    <>
      {flagText ? <p className={`mt-4 rounded-xl p-3 text-sm ring-1 ring-foreground/10 ${flag.e ? "bg-red-50 text-red-900" : "bg-card"}`}>{flagText}</p> : null}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <a href="/planning/prices/csv" className="rounded-md border px-3 py-1 text-sm">Download what the rules would change (CSV)</a>
        {canSave ? (
          <>
            <form action={savePricePlan}><button type="submit" className="rounded-md border px-3 py-1 text-sm">Save the rules&apos; suggestions as the plan<FormBusy /></button></form>
            <form action={markPricePlanApplied}><button type="submit" disabled={loop.applied || loop.legacy} className="rounded-md border px-3 py-1 text-sm disabled:opacity-50">Mark the plan as applied<FormBusy /></button></form>
          </>
        ) : null}
      </div>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`What to charge, from the till read ${loop.till || "earlier"}. An offer is full price, buy two get one, or a percent off. Ticket prices are not on this page. A decision is still saved on the current dashboard, and nothing here writes to GTech. The list is ordered by pieces on hand.`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="On discount now" value={num.format(data.onDiscount)} />
        <Stat label="Needs a decision" value={num.format(data.act)} />
        <Stat label="Rules would change" value={num.format(data.wouldChange)} />
        <Stat label="Plan and till agree" value={num.format(loop.matched)} />
      </section>
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={2}
        text={`${num.format(data.onUnits)} pieces are on a discount. ${num.format(data.outletDesigns)} designs (${num.format(data.outletUnits)} pieces) the rules would move to the factory outlet.${loop.legacy ? " The saved plan is the old hand-locked list, and it has not been marked as applied." : loop.applied ? " The saved plan has been marked as applied." : " The saved plan has not been marked as applied."}${loop.days != null ? ` It is ${num.format(loop.days)} days old.` : ""}${loop.saved ? ` Saved ${loop.saved}.` : ""}`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={loop.applied ? "Did not take" : "Still to enter"} value={num.format(loop.toEnter)} />
        <Stat label="Wrong offer" value={num.format(loop.wrong)} />
        <Stat label="No record" value={num.format(loop.noRecord)} />
        <Stat label="On a promo with no stock" value={num.format(loop.ghosts)} />
      </section>
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={2}
        text={`${loop.applied ? "Applied, then checked against the till. Did not take means it was decided and the till is still at full price. Wrong offer means the till is discounting it, but not at the planned offer." : "Still to enter means the plan discounts it and the till is at full price. No record means the till is discounting something the plan did not ask for."}${loop.ghosts ? ` ${num.format(loop.ghosts)} designs are still on a promo with no sellable stock left.` : ""}`}
      />
      {data.promos.length ? (
        <div className="mt-4 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Promo</TableHead>
                <TableHead>Offer</TableHead>
                <TableHead>Runs</TableHead>
                <TableHead className="text-right">Stores</TableHead>
                <TableHead className="text-right">Designs</TableHead>
                <TableHead className="text-right">Pieces</TableHead>
                <TableHead>What the rules would do</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.promos.map((row) => (
                <TableRow key={row.code}>
                  <TableCell>{row.code}</TableCell>
                  <TableCell>{row.name}<span className="block text-muted-foreground">{row.type}</span></TableCell>
                  <TableCell>{offer(row.offer)}</TableCell>
                  <TableCell>{row.starts} → {row.ends}<span className="block text-muted-foreground">{row.days < 0 ? "Ended" : row.days === 0 ? "Ends today" : `Ends in ${row.days} days`}</span></TableCell>
                  <TableCell className="text-right tabular-nums">{num.format(row.stores)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num.format(row.designs)}{row.ghost ? <span className="block text-muted-foreground">{num.format(row.ghost)} with no stock</span> : null}</TableCell>
                  <TableCell className="text-right tabular-nums">{num.format(row.units)}</TableCell>
                  <TableCell>{row.takeOff || row.deeper || row.outlet ? `Take off ${num.format(row.takeOff)} · deeper ${num.format(row.deeper)} · outlet ${num.format(row.outlet)}, of ${num.format(row.inStock)}` : `Keep all ${num.format(row.inStock)}`}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : <p className="mt-4 text-sm text-muted-foreground">No promo is live, so every design is at full price.</p>}
      {data.quietStores.map((line) => <ReadMore key={line} className="mt-2 text-sm text-muted-foreground" lines={2} text={line} />)}
      {data.actions.length ? (
        <>
          <h2 className="mt-8 text-sm font-medium">What the rules would enter</h2>
          <ReadMore className="mt-1 text-sm text-muted-foreground" lines={2} text="A design moving from one offer to another is listed twice: once off the old promo, once onto the new one. Entering it still happens on the current dashboard." />
          <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Do this</TableHead>
                  <TableHead>Promo</TableHead>
                  <TableHead>Offer</TableHead>
                  <TableHead className="text-right">Designs</TableHead>
                  <TableHead className="text-right">Pieces</TableHead>
                  <TableHead>How</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.actions.map((row) => (
                  <TableRow key={`${row.kind}-${row.code}-${row.offer}`}>
                    <TableCell>{row.kind === "outlet" ? "Move out of the shops" : row.kind === "remove" ? "Take off the promo" : "Add to the promo"}</TableCell>
                    <TableCell>{row.code || (row.kind === "add" ? "New" : "—")}</TableCell>
                    <TableCell>{offer(row.offer)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.designs)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.units)}</TableCell>
                    <TableCell>{row.note}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}
      <div className="mt-6">
        <NavMenu label="Show" items={PRICE_SHOWS.map((item) => ({ href: priceHref({ show: item, q: data.q }), label: PRICE_SHOW_LABEL[item], current: data.show === item }))} />
      </div>
      <form action="/planning" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="prices" />
        {data.show !== "act" ? <input type="hidden" name="show" value={data.show} /> : null}
        <label className="text-sm">Design or category <input name="q" defaultValue={data.q} className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <button type="submit" className="rounded-md border px-3 py-1 text-sm">Search<FormBusy /></button>
      </form>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Design</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">In shops</TableHead>
              <TableHead className="text-right">Behind</TableHead>
              <TableHead className="text-right">Cover</TableHead>
              <TableHead className="text-right">Age</TableHead>
              <TableHead className="text-right">Sold 30d</TableHead>
              <TableHead className="text-right">Effect</TableHead>
              <TableHead className="text-right">Due</TableHead>
              <TableHead>Now</TableHead>
              <TableHead>Rules say</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.design}>
                <TableCell>
                  {row.name}
                  <span className="block text-muted-foreground">{row.design}{row.barcodes ? ` · ${num.format(row.barcodes)} barcodes` : ""}{row.colours > 1 ? ` · ${num.format(row.colours)} colours` : ""}{row.sizes > 1 ? ` · ${num.format(row.sizes)} sizes` : ""}</span>
                </TableCell>
                <TableCell>{row.category}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.shops)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.behind ? num.format(row.behind) : "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{cover(row.months)}<span className="block text-muted-foreground">{cover(row.shopMonths)} in shops</span></TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.age)} d</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.sold)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.lift == null ? (row.liftNote === "thin" ? "Too few" : "New") : row.lift === 0 ? "No sales" : `${row.lift.toFixed(2)}x`}</TableCell>
                <TableCell className="text-right tabular-nums">{row.due ? num.format(row.due) : "—"}</TableCell>
                <TableCell>{offer(row.now)}</TableCell>
                <TableCell>{offer(row.reco)}<span className="block text-muted-foreground">{row.why}</span></TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={11} className="text-muted-foreground">Nothing matches.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/planning", { view: "prices", show: data.show === "act" ? undefined : data.show, q: data.q || undefined }, n)} />
      {data.rejects ? <ReadMore className="mt-3 text-sm text-muted-foreground" lines={2} text={`${num.format(data.rejects)} B-grade lines hold ${num.format(data.rejectUnits)} pieces and are not a price decision. The oldest is ${num.format(data.rejectOldest)} days. ${num.format(data.rejectDead)} of them had no sale in 30 days.`} /> : null}
    </>
  );
}

async function Accuracy({ page, underPage, q }: { page: number; underPage: number; q?: string }) {
  const data = await getPoAccuracy({ q });
  if (data.error || !("bands" in data)) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const over = slicePage(data.over, page);
  const under = slicePage(data.under, underPage);
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`How the orders turned out, saved ${data.generated || "earlier"}. Every design ordered since January 2025 whose first receipt is at least six months old, scored by what sold in the 180 days after it arrived. Under 25% sold is a severe over-order, 25 to 60% is over, 60 to 115% is about right, and above 115% means the buy was too small. Pieces only. Nothing here writes to GTech.`}
      />
      {data.gapDesigns > 0 ? (
        <p className="mt-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
          {num.format(data.gapDesigns)} of the {num.format(data.judged)} designs had part of their 180 days in {data.gapLabel || "the months"} when GTech is missing online orders. Their sold figures leave out those online sales, so they look more over-ordered than they were. The missing sales are not estimated. These designs are marked &ldquo;online gap&rdquo; below.
        </p>
      ) : null}
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Designs judged" value={num.format(data.judged)} />
        <Stat label="Sold within 6 months" value={`${data.through}%`} />
        <Stat label="Over-ordered" value={`${data.overPct}%`} />
        <Stat label="About right" value={`${data.rightPct}%`} />
      </section>
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={2}
        text={`${num.format(data.received)} pieces were received and ${num.format(data.sold)} sold in the 180 days after arrival. ${num.format(data.here)} pieces from these buys are still on hand. ${data.underPct}% of the designs were under-ordered: demand ran ahead of the buy, and some of those sales came from older stock.`}
      />
      <div className="mt-4 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Verdict</TableHead>
              <TableHead className="text-right">Designs</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead className="text-right">Sold in 180 days</TableHead>
              <TableHead className="text-right">Sold</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.bands.map((row) => (
              <TableRow key={row.id}>
                <TableCell>{row.label}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.designs)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.received)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.sold)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.through}%</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <form action="/planning" className="mt-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="accuracy" />
        <label className="text-sm">Design or category <input name="q" defaultValue={data.q} className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <button type="submit" className="rounded-md border px-3 py-1 text-sm">Search<FormBusy /></button>
      </form>
      <h2 className="mt-6 text-sm font-medium">Largest over-orders</h2>
      <p className="mt-1 text-sm text-muted-foreground">The saved file kept 25 of these. Shown by pieces still here.</p>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Design</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead className="text-right">Sold in 180 days</TableHead>
              <TableHead className="text-right">Sold</TableHead>
              <TableHead className="text-right">Still here</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {over.rows.map((row) => (
              <TableRow key={row.design}>
                <TableCell>{row.name || row.design}<span className="block text-muted-foreground">{row.design}{row.category ? ` · ${row.category}` : ""}{row.gap ? <span className="text-amber-700"> · online gap</span> : null}</span></TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.received)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.sold)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.through}%</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.here)}</TableCell>
              </TableRow>
            ))}
            {!over.total ? <TableRow><TableCell colSpan={5} className="text-muted-foreground">None.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...over} href={(n) => pageHref("/planning", { view: "accuracy", q: data.q || undefined }, n)} />
      <h2 className="mt-8 text-sm font-medium">Largest under-orders</h2>
      <ReadMore className="mt-1 text-sm text-muted-foreground" lines={2} text="Sold more in 180 days than the receipt. The saved file kept 25, the ones furthest ahead of what arrived." />
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Design</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead className="text-right">Sold in 180 days</TableHead>
              <TableHead className="text-right">Sold</TableHead>
              <TableHead className="text-right">Beyond the receipt</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {under.rows.map((row) => (
              <TableRow key={row.design}>
                <TableCell>{row.name || row.design}<span className="block text-muted-foreground">{row.design}{row.category ? ` · ${row.category}` : ""}{row.gap ? <span className="text-amber-700"> · online gap</span> : null}</span></TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.received)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.sold)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.through}%</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.short)}</TableCell>
              </TableRow>
            ))}
            {!under.total ? <TableRow><TableCell colSpan={5} className="text-muted-foreground">None.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...under} href={(n) => pageHref("/planning", { view: "accuracy", q: data.q || undefined }, n, "under")} />
    </>
  );
}

async function Purchase({ page, q, when }: { page: number; q?: string; when?: string }) {
  const data = await getPoPlan({ q, when });
  if (data.error || !("rows" in data)) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`What to order over the next six months, saved ${data.refreshed || "earlier"}. Each row is placed in the month it has to be raised, so the goods arrive before cover runs out or before the season peak. Make time is the weeks on the product sheet, or 15 weeks when the sheet has no time for it. A minimum order quantity is not applied here. Pieces only. Nothing here writes to GTech.`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Order now" value={num.format(data.now)} />
        <Stat label="Pieces to order now" value={num.format(data.nowPieces)} />
        <Stat label="Products" value={num.format(data.count)} />
        <Stat label="Pieces on the plan" value={num.format(data.pieces)} />
      </section>
      <div className="mt-4">
        <NavMenu
          label="When"
          items={[{ id: "", label: "All" }, ...data.months.map((bucket) => ({ id: bucket.id, label: `${bucket.label} · ${num.format(bucket.count)}` }))].map((item) => ({
            href: poHref({ when: item.id, q: data.q }),
            label: item.label,
            current: data.when === item.id,
          }))}
        />
      </div>
      <form action="/planning" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="po" />
        {data.when ? <input type="hidden" name="when" value={data.when} /> : null}
        <label className="text-sm">Product or category <input name="q" defaultValue={data.q} className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <button type="submit" className="rounded-md border px-3 py-1 text-sm">Search<FormBusy /></button>
      </form>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Product</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Sells / month</TableHead>
              <TableHead className="text-right">Trend</TableHead>
              <TableHead className="text-right">Cover</TableHead>
              <TableHead className="text-right">Order</TableHead>
              <TableHead>Why</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.id || row.name}>
                <TableCell>{row.when}<span className="block text-muted-foreground">{row.bucketLabel}</span></TableCell>
                <TableCell>{row.name}<span className="block text-muted-foreground">{row.id}{row.merged > 1 ? ` · ${num.format(row.merged)} codes` : ""}</span></TableCell>
                <TableCell>{row.category || "—"}{row.brand ? <span className="block text-muted-foreground">{row.brand}</span> : null}</TableCell>
                <TableCell className="text-right tabular-nums">{row.demand}{row.recent && row.demand >= row.recent * 1.5 ? <span className="block text-muted-foreground">Recent {row.recent}</span> : null}</TableCell>
                <TableCell className="text-right tabular-nums">{trendLabel(row.trend)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.cover == null ? "—" : row.cover >= 900 ? "∞" : `${row.cover} mo`}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.produce)}</TableCell>
                <TableCell>{row.why} {row.sheetLead ? `Make time ${row.leadWeeks} weeks.` : "Make time 15 weeks, the usual."}{row.capped ? ` Capped at ${num.format(row.capped)} pieces, 1.25 times the best quarter this product sold.` : ""}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={8} className="text-muted-foreground">Nothing to order in this month.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/planning", { view: "po", when: data.when || undefined, q: data.q || undefined }, n)} />
    </>
  );
}

async function Cutting({ page, skuPage, q, cut }: { page: number; skuPage: number; q?: string; cut?: string }) {
  const data = await getCuttingSheet({ q, cut });
  if (data.error || !("designs" in data)) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const designs = slicePage(data.designs, page);
  const picked = data.picked;
  const lines = picked ? slicePage(picked.lines, skuPage) : null;
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`How much to cut, saved ${data.refreshed || "earlier"}. Each product's make quantity is split by the colour and size mix of the last 24 months of sales. Remakes of the same product are already merged. Pieces only. A CSV for the factory is still taken from the current dashboard. Nothing here writes to GTech.`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Products" value={num.format(data.count)} />
        <Stat label="To make" value={`${num.format(data.produce)} pcs`} />
        <Stat label="Open product" value={picked ? num.format(picked.produce) : "—"} />
        <Stat label="Sizes add to" value={picked ? num.format(data.sized) : "—"} />
      </section>
      <form action="/planning" className="mt-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="cutting" />
        <label className="text-sm">Product or category <input name="q" defaultValue={data.q} className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <button type="submit" className="rounded-md border px-3 py-1 text-sm">Search<FormBusy /></button>
      </form>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Sells / month</TableHead>
              <TableHead className="text-right">To make</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {designs.rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>
                  <Link href={cuttingHref({ q: data.q, cut: row.id })} className="underline">{row.name}</Link>
                  <span className="block text-muted-foreground">{row.id}{row.merged > 1 ? ` · ${num.format(row.merged)} codes merged` : ""}</span>
                </TableCell>
                <TableCell>{row.category || "—"}{row.brand ? <span className="block text-muted-foreground">{row.brand}</span> : null}</TableCell>
                <TableCell className="text-right tabular-nums">{row.demand}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.produce)}</TableCell>
              </TableRow>
            ))}
            {!designs.total ? <TableRow><TableCell colSpan={4} className="text-muted-foreground">No product matches.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...designs} href={(n) => pageHref("/planning", { view: "cutting", q: data.q || undefined, cut: picked?.id }, n)} />
      {picked && lines ? (
        <>
          <h2 className="mt-8 text-sm font-medium">{picked.name}</h2>
          <ReadMore
            className="mt-1 text-sm text-muted-foreground"
            lines={2}
            text={`Make ${num.format(picked.produce)}. Sells ${picked.demand} a month.${picked.merged > 1 ? ` ${num.format(picked.merged)} design codes are merged into this one.` : ""}${data.sized !== picked.produce ? ` The size lines add to ${num.format(data.sized)} because each line is rounded.` : ""}`}
          />
          <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Colour</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead className="text-right">Sold, 24 months</TableHead>
                  <TableHead className="text-right">Share</TableHead>
                  <TableHead className="text-right">Make</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.rows.map((row) => (
                  <TableRow key={`${row.colour}-${row.size}`}>
                    <TableCell>{row.colour}</TableCell>
                    <TableCell>{row.size}</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.sold)}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.share}%</TableCell>
                    <TableCell className="text-right tabular-nums">{num.format(row.pieces)}</TableCell>
                  </TableRow>
                ))}
                {!lines.total ? <TableRow><TableCell colSpan={5} className="text-muted-foreground">No colour and size history for this product.</TableCell></TableRow> : null}
              </TableBody>
            </Table>
          </div>
          <Pager {...lines} href={(n) => pageHref("/planning", { view: "cutting", q: data.q || undefined, cut: picked.id }, n, "sku")} />
        </>
      ) : null}
    </>
  );
}

async function Buy({ page, supPage, rank, cat, q, lead, cover, flag, email }: { page: number; supPage: number; rank?: string; cat?: string; q?: string; lead?: string; cover?: string; flag: { e?: string; ok?: string }; email: string }) {
  const data = await getBuyList({ rank, cat, q });
  if (data.error || !("rows" in data)) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  const baskets = slicePage(data.baskets, supPage);
  const filters = { rank: data.rank, q: data.q };
  const picked = data.picked;
  const keep = { rank: data.rank || undefined, q: data.q || undefined, cat: picked?.category, lead, cover };
  const canDraft = !shopLock(email) && !READ_ONLY_ROLES.has(person(email)?.role || "");
  const drafts = draftsDoc(await readAppConfig<PoDraftsDoc>(PO_DRAFTS_KEY));
  const policy = await readAppConfig<{ open_to_buy_pkr?: number | null; open_to_buy_month?: string }>(BUY_POLICY_KEY);
  const otb = policy?.open_to_buy_pkr == null ? null : Number(policy.open_to_buy_pkr);
  const otbMonth = String(policy?.open_to_buy_month ?? "");
  const need = picked ? (picked.cls === "winter" ? picked.seasonSales : Math.round(picked.perMonth * (picked.lead + picked.policy))) : 0;
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`What to order, saved ${data.generated || "earlier"}. To order is the sell rate times lead time plus the cover policy, minus what is in stock and already on order. A category is listed when it has at least 50 pieces or something already on order. A minimum quantity and a rupee ceiling are not applied here, and a draft is still saved on the current dashboard. Pieces only.`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Buy" value={num.format(data.buy)} />
        <Stat label="Hold" value={num.format(data.hold)} />
        <Stat label="Over policy" value={num.format(data.over)} />
        <Stat label="To order on this list" value={`${num.format(data.orderPieces)} pcs`} />
      </section>
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={2}
        text={`Cover policy, in months: ${data.policy}. Winter is one season. ${num.format(data.onOrder)} pieces are on order${data.onOrderMonths != null ? `, about ${data.onOrderMonths} months of sales` : ""}${data.making ? `, ${num.format(data.making)} of them in production` : ""}.${data.old ? ` ${num.format(data.old)} pieces on old unanswered orders are not counted.` : ""}`}
      />
      <div className="mt-4">
        <NavMenu label="Show" items={BUY_RANKS.map((item) => ({ href: buyHref({ ...filters, rank: item }), label: BUY_RANK_LABEL[item], current: data.rank === item }))} />
      </div>
      <form action="/planning" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="buy" />
        {data.rank ? <input type="hidden" name="rank" value={data.rank} /> : null}
        <label className="text-sm">Category <input name="q" defaultValue={data.q} className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <button type="submit" className="rounded-md border px-3 py-1 text-sm">Search<FormBusy /></button>
      </form>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Category</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Cover</TableHead>
              <TableHead className="text-right">Lead</TableHead>
              <TableHead className="text-right">Sells / month</TableHead>
              <TableHead className="text-right">In stock</TableHead>
              <TableHead className="text-right">On order</TableHead>
              <TableHead className="text-right">Lost last month</TableHead>
              <TableHead className="text-right">To order</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.category}>
                <TableCell>
                  <Link href={buyHref({ ...filters, cat: data.picked?.category === row.category ? "" : row.category })} className="underline">{row.category}</Link>
                  <span className="block text-muted-foreground capitalize">{row.cls}</span>
                </TableCell>
                <TableCell>{BUY_RANK_LABEL[row.status as keyof typeof BUY_RANK_LABEL] || row.status}</TableCell>
                <TableCell className="text-right tabular-nums">{row.season || (row.cover == null ? "—" : `${row.cover} mo`)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.lead} mo</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.perMonth)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.pieces)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.onOrder)}{row.orders ? <span className="block text-muted-foreground">{num.format(row.orders)} orders</span> : null}</TableCell>
                <TableCell className="text-right tabular-nums">{row.lost ? num.format(row.lost) : "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{row.toOrder ? num.format(row.toOrder) : "—"}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={9} className="text-muted-foreground">No category matches.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/planning", { view: "buy", rank: data.rank || undefined, q: data.q || undefined, cat: picked?.category }, n)} />
      {picked ? (
        <div className="mt-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <p className="text-sm font-medium">{picked.category}</p>
          <ReadMore
            className="mt-2 text-sm text-muted-foreground"
            lines={2}
            text={`Sells ${num.format(picked.perMonth)} a month (last 30 days ${num.format(picked.recent)}, last 12 months ${num.format(picked.year)}, online ${num.format(picked.online)}). Lead time ${picked.lead} months. In stock ${num.format(picked.pieces)}: warehouse ${num.format(picked.central)}, shops ${num.format(picked.shops)}, online ${num.format(picked.ecom)}. On order ${num.format(picked.onOrder)}. No sale in 90 days: ${num.format(picked.unsold)}.${picked.suppliers ? ` Usually from ${picked.suppliers}.` : ""}`}
          />
          <ReadMore
            className="mt-2 text-sm"
            lines={2}
            text={`${picked.cls === "winter" ? `Need is one season's sales, ${num.format(need)} pieces.` : `Need is ${num.format(picked.perMonth)} × (${picked.lead} lead + ${picked.policy} cover) = ${num.format(need)} pieces.`} To order is ${num.format(need)} − ${num.format(picked.pieces)} in stock − ${num.format(picked.onOrder)} on order = ${num.format(picked.toOrder)} pieces.`}
          />
          {picked.sizes.length ? <p className="mt-2 text-sm">By the last 12 months of sizes: {picked.sizes.map((item) => `${item.size} ${num.format(item.pieces)}`).join(" · ")}.</p> : null}
        </div>
      ) : <p className="mt-4 text-sm text-muted-foreground">Open a category to see the working.</p>}
      {picked ? <BuyBuilder row={picked} keep={keep} canWrite={canDraft} /> : null}
      <BuyDrafts drafts={drafts.drafts} otb={otb} otbMonth={otbMonth} keep={keep} canWrite={canDraft} canSetCeiling={canDraft && BUY_POLICY_ROLES.has(person(email)?.role || "")} flag={flag} />
      <h2 className="mt-8 text-sm font-medium">Who makes it</h2>
      <ReadMore className="mt-1 text-sm text-muted-foreground" lines={2} text="From recent receipts and the open orders. A star is the main source for that category. The buy lines are categories below lead-time cover whose main source is this supplier." />
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Supplier</TableHead>
              <TableHead className="text-right">Lead</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead className="text-right">On order</TableHead>
              <TableHead>Makes</TableHead>
              <TableHead>Buy lines</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {baskets.rows.map((row) => (
              <TableRow key={row.name}>
                <TableCell>{row.name}</TableCell>
                <TableCell className="text-right tabular-nums">{row.lead} wk</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.received)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.onOrder)}{row.making ? <span className="block text-muted-foreground">{num.format(row.making)} in production</span> : null}{row.unanswered ? <span className="block text-muted-foreground">{num.format(row.unanswered)} unanswered</span> : null}</TableCell>
                <TableCell>{row.makes || "—"}</TableCell>
                <TableCell>{row.lines || "—"}</TableCell>
              </TableRow>
            ))}
            {!baskets.total ? <TableRow><TableCell colSpan={6} className="text-muted-foreground">No supplier history on this picture.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...baskets} href={(n) => pageHref("/planning", { view: "buy", rank: data.rank || undefined, q: data.q || undefined, cat: picked?.category }, n, "sup")} />
      {data.unnamed ? <ReadMore className="mt-3 text-sm text-muted-foreground" lines={2} text={`${num.format(data.unnamed)} pieces were received with no supplier on the receipt, so they are not in a basket above.`} /> : null}
    </>
  );
}

async function Transfers({ page, q }: { page: number; q?: string }) {
  const data = await getRecentTransfers({ q });
  if (data.error || !("rows" in data)) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <NavMenu label="Move" items={[{ href: "/planning?view=moves", label: "Movement Plan", current: false }, { href: "/planning?view=transfers", label: "Transfers", current: true }]} />
      </div>
      <h2 className="mt-4 text-base font-semibold">Recent Transfers (last 50)</h2>
      <p className="mt-1 text-sm text-muted-foreground">The last 50 transfer issues already raised, saved {data.refreshed || "earlier"}. <Info>From TransferIssue: what is already in motion in the network. This is what has moved. Monday&apos;s suggested moves are on <Link href="/planning?view=moves" className="underline">Moves</Link>. Pieces only. Nothing here writes to GTech.</Info></p>
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Issues" value={num.format(data.rows.length)} />
        <Stat label="Pieces" value={num.format(data.pieces)} />
        <Stat label="Newest" value={data.to || "—"} />
        <Stat label="Oldest on this list" value={data.from || "—"} />
      </section>
      <form action="/planning" className="mt-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="transfers" />
        <label className="text-sm">Design, shop, or issue <input name="q" defaultValue={data.q} className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <button type="submit" className="rounded-md border px-3 py-1 text-sm">Search<FormBusy /></button>
      </form>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Issue</TableHead>
              <TableHead>From</TableHead>
              <TableHead>To</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Design</TableHead>
              <TableHead className="text-right">Pieces</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row, index) => (
              <TableRow key={`${row.issue}-${row.barcode}-${index}`}>
                <TableCell>{row.date || "—"}</TableCell>
                <TableCell>{row.issue || "—"}</TableCell>
                <TableCell>{row.from || "—"}</TableCell>
                <TableCell>{row.to || "—"}</TableCell>
                <TableCell>{row.category || "—"}</TableCell>
                <TableCell>{row.design || "—"}{row.barcode ? <span className="block text-muted-foreground">{row.barcode}</span> : null}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.pieces)}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">No transfer matches.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/planning", { view: "transfers", q: data.q || undefined }, n)} />
    </>
  );
}

/** How long a barcode has sat at the place it is moving from, as the old plan wrote it: 45d, 4 mo, 1y 3m. */
function daysThere(d: number | null) {
  if (d == null || d < 0) return <span className="text-muted-foreground" title="No arrival record for this design at this location">—</span>;
  const label = d >= 365 ? `${Math.floor(d / 365)}y ${Math.round((d % 365) / 30)}m` : d >= 60 ? `${Math.round(d / 30)} mo` : `${d}d`;
  return <span className={d >= 365 ? "text-red-700" : d >= 180 ? "text-amber-700" : d >= 90 ? "" : "text-muted-foreground"} title={`${d} days at this location since it last arrived`}>{label}</span>;
}

function pkrShort(n: number) {
  const v = Math.round(n || 0);
  if (Math.abs(v) >= 1e7) return `PKR ${(v / 1e7).toFixed(2)} Cr`;
  if (Math.abs(v) >= 1e5) return `PKR ${(v / 1e5).toFixed(2)} L`;
  return `PKR ${num.format(v)}`;
}

const STAGE_TONE: Record<string, string> = { warn: "bg-amber-100 text-amber-900", good: "bg-emerald-100 text-emerald-900", bad: "bg-red-100 text-red-800", "": "bg-muted text-foreground" };

function StagePill({ stage }: { stage: string }) {
  const guide = MOVE_STAGE_GUIDE[stage as keyof typeof MOVE_STAGE_GUIDE];
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${STAGE_TONE[guide?.tone || ""]}`} title={guide?.d || ""}>{guide?.n || stage}</span>;
}

/** The change from before to after, coloured by whether it is the good direction (down is good for all of these). */
function Delta({ before, after }: { before: number; after: number }) {
  const d = after - before;
  if (d === 0) return <span className="text-muted-foreground">no change</span>;
  return <span className={d < 0 ? "text-emerald-700" : "text-red-700"}>{d > 0 ? "+" : ""}{num.format(d)}</span>;
}

function Card({ label, value, sub, bad }: { label: string; value: string; sub?: React.ReactNode; bad?: boolean }) {
  return (
    <div className={`rounded-xl bg-card p-4 text-card-foreground ring-1 ${bad ? "ring-red-300" : "ring-foreground/10"}`}>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      {sub ? <p className="mt-1 text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

// The Movement Plan, laid out as on the old Planning dashboard's Move tab: the heading and audit mark, the stage
// glossary, the cards (total, one per stage, sizes rebuilt, basics to buy), before → after, what the movement cannot
// fix, then the filters, the work-order download and the pick lines. `cost` (finance or the CEO module) adds the value
// at cost, which the old page showed to everyone who could open it.
async function Movement({ page, gapPage, stage, shop, q, sort, dir, offer, cost }: { page: number; gapPage: number; stage?: string; shop?: string; q?: string; sort?: string; dir?: string; offer?: string; cost: boolean }) {
  // sorting by value at cost is only for people who may see cost
  const data = await getMovementPlan({ stage, shop, q, offer, sort: !cost && sort === "value" ? undefined : sort, dir });
  if (data.error || !("rows" in data)) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  const gaps = slicePage(data.gaps, gapPage);
  const filters = { stage: data.stage, shop: data.shop, q: data.q, sort: data.sort, dir: data.dir, offer: data.offer };
  const sorted = data.sort !== "seq" || data.dir === "desc";
  // the page links keep the filters and the sort
  const keep = { view: "moves", stage: data.stage || undefined, shop: data.shop || undefined, q: data.q || undefined, offer: data.offer || undefined, sort: data.sort !== "seq" ? data.sort : undefined, dir: data.dir === "desc" ? "desc" : undefined };
  // A column heading sorts by that column; a second click turns it round. Numbers start largest first.
  const head = (key: (typeof MOVE_SORTS)[number], label: string, opts: { right?: boolean; title?: string } = {}) => {
    const on = data.sort === key;
    const firstDir = key === "days" || key === "units" || key === "value" ? "desc" : "asc";
    const next = on ? (data.dir === "asc" ? "desc" : "asc") : firstDir;
    return (
      <TableHead className={opts.right ? "text-right" : undefined} title={opts.title} aria-sort={on ? (data.dir === "asc" ? "ascending" : "descending") : undefined}>
        <Link href={moveHref({ ...filters, sort: key, dir: next })} scroll={false} className={`whitespace-nowrap hover:underline ${on ? "font-semibold text-foreground" : ""}`} title={`${opts.title ? opts.title + " " : ""}Sort by ${label.toLowerCase()}`}>
          {label}{on ? (data.dir === "asc" ? " ▲" : " ▼") : <span className="text-muted-foreground/50"> ↕</span>}
        </Link>
      </TableHead>
    );
  };
  const t = data.totals;
  const beforePct = t.colours ? Math.round(t.completeBefore / t.colours * 100) : 0;
  const afterPct = t.colours ? Math.round(t.completeAfter / t.colours * 100) : 0;
  const scope = moveScope(data);
  const fileQuery = new URLSearchParams();
  if (data.stage) fileQuery.set("stage", data.stage);
  if (data.shop) fileQuery.set("shop", data.shop);
  if (data.q) fileQuery.set("q", data.q);
  if (data.offer) fileQuery.set("offer", data.offer);
  if (data.sort !== "seq") fileQuery.set("sort", data.sort);
  if (data.dir === "desc") fileQuery.set("dir", "desc");
  const fileHref = (format?: string) => {
    const params = new URLSearchParams(fileQuery);
    if (format) params.set("format", format);
    const text = params.toString();
    return `/planning/moves/csv${text ? `?${text}` : ""}`;
  };
  const fileTitle = scope.partial ? "You have filters on. This writes only the lines in view, not the full work order." : "Writes the complete work order.";
  const fileClass = `rounded-md px-3 py-1.5 text-xs font-semibold ${scope.partial ? "bg-amber-500 text-black" : "bg-primary text-primary-foreground"}`;
  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <NavMenu label="Move" items={[{ href: "/planning?view=moves", label: "Movement Plan", current: true }, { href: "/planning?view=transfers", label: "Transfers", current: false }]} />
      </div>
      <h2 className="mt-4 flex flex-wrap items-center gap-2 text-base font-semibold">
        Movement Plan — every physical move, one list
        {data.audit ? (
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900" title="Checked after generation: no duplicate lines, nothing promised twice, no size taken out of a live colour, nothing shipped that is not on the shelf, no packaging or rejects sent to a shop, no shop sent over its ceiling.">✓ audited, {data.auditChecks} checks — safe to action</span>
        ) : (
          <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">⚠ the check found issues — DO NOT ACTION</span>
        )}
      </h2>
      {data.auditIssues.length ? (
        <ul className="mt-2 grid gap-1 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          {data.auditIssues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      ) : null}
      {data.auditNotes.length ? (
        <ul className="mt-2 grid gap-1 text-sm text-muted-foreground">
          {data.auditNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      <ReadMore
        className="mt-1 text-sm text-muted-foreground"
        lines={3}
        text={`Every movement engine merged into a single work order, drawn against one shared stock ledger so no unit is ever promised twice. Every line is a real barcode with a size, so it can be picked without anyone guessing. Work the stages in order: pull-backs free the floor space the inbound stages then use. Size sets are built into this list: nothing to action on the Size sets view. Saved ${data.refreshed || "earlier"}. Nothing here writes stock into GTech.${data.dropped ? ` ${num.format(data.dropped)} lines to e-commerce were left out.` : ""}`}
      />

      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Stage</TableHead>
              <TableHead>Direction</TableHead>
              <TableHead>What it means, in plain terms</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {MOVE_STAGES.map((item) => (
              <TableRow key={item}>
                <TableCell><StagePill stage={item} /></TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{MOVE_STAGE_GUIDE[item].dir}</TableCell>
                <TableCell className="whitespace-normal">{MOVE_STAGE_GUIDE[item].d}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Card label="Total moves" value={num.format(data.units)} sub={`${num.format(data.lines)} pick lines${cost ? ` · ${pkrShort(data.value)} at cost` : ""}`} />
        {MOVE_STAGES.map((item) => <Card key={item} label={MOVE_STAGE_GUIDE[item].n} value={num.format(data.byStage[item] || 0)} sub="units" />)}
        <Card label="Sizes rebuilt" value={num.format(data.emptySize)} sub="units landing on a size the shop sells but had NONE of" />
        <Card label="Basics to buy" value={num.format(data.basicsUnmet)} sub={`colour/size units the shops need that central holds none of · ${num.format(data.basicsKept)}u kept on shelves`} />
      </section>

      <h3 className="mt-6 text-sm font-medium">Before → after, if the whole plan is executed{" "}<Info>Run the movement and this is where the floors land. Size figures count only colourways the shop is still selling: a dead colour leaving is a cleared rail, not a broken run.</Info></h3>
      <section className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Card label="Units on shop floors" value={`${num.format(t.before)} → ${num.format(t.after)}`} sub={<Delta before={t.before} after={t.after} />} />
        {cost && t.valueBefore ? <Card label="Stock value on floors" value={`${pkrShort(t.valueBefore)} → ${pkrShort(t.valueAfter)}`} sub={`${pkrShort(Math.abs(t.valueBefore - t.valueAfter))} ${t.valueAfter <= t.valueBefore ? "freed" : "added"} at cost`} /> : null}
        <Card label="Dead stock (0 sold in 90d)" value={`${num.format(t.deadBefore)} → ${num.format(t.deadAfter)}`} sub={<><Delta before={t.deadBefore} after={t.deadAfter} /> units off the floor</>} />
        {t.test ? <Card label="New designs on test" value={num.format(t.test)} sub="units seeded · 82% historically sell" /> : null}
        <Card label="Broken sizes (sells it, holds none)" value={`${num.format(t.gapsBefore)} → ${num.format(t.gapsAfter)}`} sub={<Delta before={t.gapsBefore} after={t.gapsAfter} />} />
        <Card label="Complete size runs" value={`${beforePct}% → ${afterPct}%`} sub={`${num.format(t.completeBefore)} → ${num.format(t.completeAfter)} of ${num.format(t.colours)} live colours`} />
        <Card label="Shops over ceiling" value={`${t.overBefore} → ${t.overAfter}`} sub={`of ${data.floors.length} shops`} bad={t.overAfter > 0} />
      </section>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Shop</TableHead>
              <TableHead className="text-right">In</TableHead>
              <TableHead className="text-right">Out</TableHead>
              <TableHead className="text-right">Units now → after</TableHead>
              <TableHead className="text-right">Ceiling</TableHead>
              <TableHead className="text-right">Dead now → after</TableHead>
              <TableHead className="text-right">Broken sizes</TableHead>
              <TableHead className="text-right">Complete runs</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.floors.map((row) => (
              <TableRow key={row.name}>
                <TableCell className="font-medium">{row.name}</TableCell>
                <TableCell className="text-right tabular-nums text-emerald-700">+{num.format(row.inbound)}</TableCell>
                <TableCell className="text-right tabular-nums text-amber-700">-{num.format(row.outbound)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.before)} → <span className={`font-semibold ${row.ceiling && row.after > row.ceiling ? "text-red-700" : ""}`}>{num.format(row.after)}</span></TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{num.format(row.ceiling)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.deadBefore)} → {num.format(row.deadAfter)} <Delta before={row.deadBefore} after={row.deadAfter} /></TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.gapsBefore)} → {num.format(row.gapsAfter)} <Delta before={row.gapsBefore} after={row.gapsAfter} /></TableCell>
                <TableCell className="text-right tabular-nums">{row.completeBefore}% → <span className="font-semibold">{row.completeAfter}%</span></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {data.gaps.length ? (
        <>
          <h3 className="mt-6 text-sm font-medium">⚠ What this movement cannot fix — {num.format(data.gaps.length)} sizes shops sell but will not get</h3>
          <p className="mt-1 text-sm text-muted-foreground"><b>{num.format(data.gapBuy)}</b> central holds none of at all → buy or produce. <b>{num.format(data.gapShort)}</b> central had some but it ran out across the other shops → under-supplied. <Info>No substitute size is ever sent; that would just move the problem onto a shop floor.</Info></p>
          <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Design</TableHead>
                  <TableHead>Colour / size</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Shops short</TableHead>
                  <TableHead className="text-right">Sells/yr</TableHead>
                  <TableHead className="text-right">Central holds</TableHead>
                  <TableHead>Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {gaps.rows.map((row) => {
                  const buy = row.central <= 0;
                  return (
                    <TableRow key={`${row.design}-${row.colour}-${row.size}`}>
                      <TableCell><span className="font-medium">{row.design || "—"}</span>{row.name ? <span className="block text-muted-foreground">{row.name}</span> : null}</TableCell>
                      <TableCell><span className="font-medium">{row.colour || "—"}</span> {row.size}</TableCell>
                      <TableCell className="text-muted-foreground">{row.category || "—"}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{num.format(row.shops)}</TableCell>
                      <TableCell className="text-right tabular-nums text-emerald-700">{num.format(row.demand)}</TableCell>
                      <TableCell className={`text-right tabular-nums ${buy ? "text-red-700" : "text-muted-foreground"}`}>{num.format(row.central)}</TableCell>
                      <TableCell><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${buy ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"}`}>{buy ? "BUY / PRODUCE" : "under-supplied"}</span></TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <Pager {...gaps} href={(n) => pageHref("/planning", { ...keep, page: page > 1 ? String(page) : undefined }, n, "gap")} />
        </>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <NavMenu label="Stage" items={[{ href: moveHref({ ...filters, stage: "" }), label: "All stages", current: !data.stage }, ...MOVE_STAGES.filter((item) => data.byStage[item]).map((item) => ({ href: moveHref({ ...filters, stage: item }), label: `${MOVE_STAGE_GUIDE[item].n} (${num.format(data.byStage[item])}u)`, current: data.stage === item }))]} />
        <NavMenu label="Location" items={[{ href: moveHref({ ...filters, shop: "" }), label: "All locations", current: !data.shop }, ...data.shops.map((place) => ({ href: moveHref({ ...filters, shop: place.code }), label: place.name, current: data.shop === place.code }))]} />
        <NavMenu label="Offer" items={[{ href: moveHref({ ...filters, offer: "" }), label: "Retail plan · all offers", current: !data.offer }, ...MOVE_OFFERS.map((item) => ({ href: moveHref({ ...filters, offer: item, ...(item === "red" || data.offer === "red" ? { stage: "", shop: "" } : {}) }), label: item === "red" ? `${MOVE_OFFER_LONG[item]} (${num.format(data.redLines)} lines)` : MOVE_OFFER_LONG[item], current: data.offer === item }))]} />
        <form action="/planning" className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="view" value="moves" />
          {data.offer ? <input type="hidden" name="offer" value={data.offer} /> : null}
          {data.stage ? <input type="hidden" name="stage" value={data.stage} /> : null}
          {data.shop ? <input type="hidden" name="shop" value={data.shop} /> : null}
          {data.sort !== "seq" ? <input type="hidden" name="sort" value={data.sort} /> : null}
          {data.dir === "desc" ? <input type="hidden" name="dir" value="desc" /> : null}
          <input name="q" defaultValue={data.q} placeholder="design / barcode / colour…" aria-label="Find a design, barcode or colour" className="min-w-52 rounded-md border bg-background px-2 py-1 text-sm" />
          <button type="submit" className="rounded-md border px-3 py-1 text-sm">Find<FormBusy /></button>
        </form>
        <span className="text-sm text-muted-foreground">{num.format(data.rows.length)} of {num.format(data.lines)} lines · {num.format(data.viewUnits)} units{cost ? ` · ${pkrShort(data.viewValue)} at cost` : ""}</span>
        {data.rows.length ? (
          <>
            <a href={fileHref()} title={fileTitle} className={fileClass}>{scope.partial ? `⬇ CSV — ${num.format(data.rows.length)} of ${num.format(data.lines)} lines (PARTIAL)` : `⬇ Work order CSV — all ${num.format(data.lines)} lines`}</a>
            <a href={fileHref("xlsx")} title={fileTitle} className={fileClass}>{scope.partial ? "⬇ Excel (PARTIAL)" : "⬇ Excel"}</a>
          </>
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <NavMenu
          label="Sort by"
          items={MOVE_SORTS.filter((key) => cost || key !== "value").map((key) => ({ href: moveHref({ ...filters, sort: key, dir: key === data.sort ? data.dir : key === "days" || key === "units" || key === "value" ? "desc" : "asc" }), label: MOVE_SORT_LABEL[key], current: data.sort === key }))}
        />
        <NavMenu label="Order" items={[{ href: moveHref({ ...filters, dir: "asc" }), label: "Smallest first (A to Z)", current: data.dir === "asc" }, { href: moveHref({ ...filters, dir: "desc" }), label: "Largest first (Z to A)", current: data.dir === "desc" }]} />
        {sorted ? <Link href={moveHref({ ...filters, sort: "seq", dir: "asc" })} scroll={false} className="text-sm underline">Back to work order</Link> : null}
        <span className="text-xs text-muted-foreground">Or click a column heading. The downloads follow the same order; the # column always keeps the work order number.</span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{data.offer === "red" ? `Red Table items are the e-commerce channel. The plan never sends them to a shop: these ${num.format(data.redLines)} lines (${num.format(data.redUnits)} units) bring dead Red Table colours back from the floors (and carry any locked push). They are not part of the retail plan or its work order.` : `Retail plan: B2G1 and Full Price items only. ${num.format(data.redLines)} Red Table lines (${num.format(data.redUnits)} units) are kept out of it; open them under Offer → Red Table · E-commerce.`}</p>
      {scope.partial ? <p className="mt-2 text-xs text-amber-700">Filters are on: a download now holds only these lines and is named PARTIAL. The other {num.format(data.lines - data.rows.length)} lines of the plan are not in it and will not move.</p> : null}
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {head("seq", "#", { right: true })}
              {head("stage", "Stage")}
              {head("from", "From")}
              {head("days", "Days there", { right: true, title: "How long this exact barcode has sat at the place it is moving FROM (age of the oldest unit still on hand). A pull-back needs 90+ days here before 'sold nothing in 90 days' means anything." })}
              {head("to", "To")}
              {head("design", "Design")}
              {head("colour", "Colour / size")}
              {head("barcode", "Barcode")}
              {head("units", "Units", { right: true })}
              {cost ? head("value", "Value (cost)", { right: true }) : null}
              {head("offer", "Offer")}
              {head("why", "Why")}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={`${row.seq}-${row.barcode}`}>
                <TableCell className="text-right text-xs tabular-nums text-muted-foreground">{row.seq}</TableCell>
                <TableCell><StagePill stage={row.stage} /></TableCell>
                <TableCell>{row.from}</TableCell>
                <TableCell className="text-right tabular-nums">{daysThere(row.days)}</TableCell>
                <TableCell className="font-medium">{row.to}</TableCell>
                <TableCell><span className="font-medium">{row.design || "—"}</span>{row.name ? <span className="block text-muted-foreground">{row.name}</span> : null}</TableCell>
                <TableCell>{row.colour || "—"} <span className="font-medium">{row.size}</span>{row.star ? <span className="text-emerald-700" title="This size is one the shop sells but currently holds NONE of: this line rebuilds the run."> ★</span> : null}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{row.barcode || "—"}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{num.format(row.units)}</TableCell>
                {cost ? <TableCell className="text-right tabular-nums">{pkrShort(row.value)}</TableCell> : null}
                <TableCell><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${row.offer === "red" ? "bg-red-100 text-red-800" : row.offer === "b2g1" ? "bg-amber-100 text-amber-900" : "bg-muted text-muted-foreground"}`}>{MOVE_OFFER_LABEL[row.offer] || row.offer}</span></TableCell>
                <TableCell className="whitespace-normal text-xs text-muted-foreground">{row.why || "—"}{row.note ? <span className="block text-foreground/70">{row.note}</span> : null}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={cost ? 12 : 11} className="text-center text-muted-foreground">Nothing matches.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/planning", { ...keep, gap: gapPage > 1 ? String(gapPage) : undefined }, n)} />
    </>
  );
}

async function Restock({ page, q }: { page: number; q?: string }) {
  const data = await getNetworkRestock({ q });
  if (data.error || !("rows" in data)) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`Barcodes running low across the whole network, saved ${data.refreshed || "earlier"}. A barcode is listed when it sold at least 5 pieces in 30 days and has under 30 days of supply left. The shortest cover is first. This is a make or buy signal, not a shop transfer. Pieces only. Nothing here writes to GTech.`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Barcodes" value={num.format(data.count)} />
        <Stat label="On hand" value={num.format(data.stock)} />
        <Stat label="Sold in 30 days" value={num.format(data.sold)} />
        <Stat label="Shortest cover" value={data.shortest == null ? "—" : `${data.shortest} d`} />
      </section>
      <form action="/planning" className="mt-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="restock" />
        <label className="text-sm">Design or category <input name="q" defaultValue={data.q} className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <button type="submit" className="rounded-md border px-3 py-1 text-sm">Search<FormBusy /></button>
      </form>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Design</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">On hand</TableHead>
              <TableHead className="text-right">Sold 30 days</TableHead>
              <TableHead className="text-right">Days left</TableHead>
              <TableHead className="text-right">Places</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.barcode || row.design}>
                <TableCell>{row.name || row.design}<span className="block text-muted-foreground">{row.design}{row.barcode ? ` · ${row.barcode}` : ""}</span></TableCell>
                <TableCell>{row.category || "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.stock)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.sold)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.days == null ? "—" : row.days}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.places)}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={6} className="text-muted-foreground">Nothing is under 30 days of supply.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/planning", { view: "restock", q: data.q || undefined }, n)} />
    </>
  );
}

async function Daily({ page, win }: { page: number; win?: string }) {
  const data = await getDailySales({ win });
  if (data.error || !("rows" in data)) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`Pieces sold on each day across the shops, saved ${data.refreshed || "earlier"}. The list holds ${num.format(data.count)} days, from ${data.first} to ${data.latest.date}. The change on a row is against the same weekday one week earlier, so a weekend is read against a weekend. Net sales and the rupee discount stay on Retail. Pieces only, and nothing here writes to GTech.`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Pieces" value={num.format(data.units)} />
        <Stat label="Days" value={num.format(data.days)} />
        <Stat label="Average a day" value={num.format(data.average)} />
        <Stat label="Last day vs last week" value={data.change === null ? "—" : `${data.change > 0 ? "+" : ""}${data.change}%`} />
      </section>
      <div className="mt-4">
        <NavMenu label="Window" items={DAILY_WINDOWS.map((item) => ({ href: dailyHref({ win: item }), label: DAILY_WINDOW_LABEL[item], current: data.win === item }))} />
      </div>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Day</TableHead>
              <TableHead className="text-right">Pieces</TableHead>
              <TableHead className="text-right">Change on last week</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.date}>
                <TableCell>{row.date}</TableCell>
                <TableCell>{row.weekday || "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.units)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.change === null ? "—" : `${row.change > 0 ? "+" : ""}${row.change}%`}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/planning", { view: "daily", win: data.win }, n)} />
      <ReadMore
        className="mt-3 text-sm text-muted-foreground"
        lines={2}
        text={`Busiest day in this window is ${data.best.date} at ${num.format(data.best.units)} pieces. Quietest is ${data.quiet.date} at ${num.format(data.quiet.units)}. Read the quiet ones as the days to restock around, not as a bad week.`}
      />
    </>
  );
}

async function SellThrough({ page, q, band }: { page: number; q?: string; band?: string }) {
  const data = await getSellThrough({ q, band });
  if (data.error || !("rows" in data)) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`Sold in the last 90 days against what is still on hand, saved ${data.refreshed || "earlier"}. The rate is pieces sold divided by sold plus on hand. Shopping bags, hangers, paper bags, and a few outside brands are already left out. Pieces only. Nothing here writes to GTech.`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Categories" value={num.format(data.count)} />
        <Stat label="Sold, 90 days" value={num.format(data.sold)} />
        <Stat label="On hand" value={num.format(data.onHand)} />
        <Stat label="Sell-through" value={`${data.through}%`} />
      </section>
      <div className="mt-4">
        <NavMenu label="Rate" items={THROUGH_BANDS.map((item) => ({ href: throughHref({ band: item, q: data.q }), label: THROUGH_BAND_LABEL[item], current: data.band === item }))} />
      </div>
      <form action="/planning" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="through" />
        {data.band ? <input type="hidden" name="band" value={data.band} /> : null}
        <label className="text-sm">Brand or category <input name="q" defaultValue={data.q} className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <button type="submit" className="rounded-md border px-3 py-1 text-sm">Search<FormBusy /></button>
      </form>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Brand</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Sold, 90 days</TableHead>
              <TableHead className="text-right">On hand</TableHead>
              <TableHead className="text-right">Sell-through</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={`${row.brand}-${row.category}`}>
                <TableCell>{row.brand || "—"}</TableCell>
                <TableCell>{row.category || "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.sold)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.onHand)}</TableCell>
                <TableCell className="text-right tabular-nums">{row.through}%</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={5} className="text-muted-foreground">No category matches.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/planning", { view: "through", band: data.band || undefined, q: data.q || undefined }, n)} />
    </>
  );
}

async function Slow({ page, q }: { page: number; q?: string }) {
  const data = await getSlowMovers({ q });
  if (data.error || !("rows" in data)) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`Barcodes with more than 30 pieces on hand and 2 or fewer sold in 30 days, saved ${data.refreshed || "earlier"}. The file kept 50 of them, the ones that cost the most to hold. That figure is not on this page. Ordered by pieces on hand. Pieces only. Nothing here writes to GTech.`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Barcodes" value={num.format(data.count)} />
        <Stat label="On hand" value={num.format(data.stock)} />
        <Stat label="Sold in 30 days" value={num.format(data.sold)} />
      </section>
      <form action="/planning" className="mt-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="slow" />
        <label className="text-sm">Design or category <input name="q" defaultValue={data.q} className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <button type="submit" className="rounded-md border px-3 py-1 text-sm">Search<FormBusy /></button>
      </form>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Design</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">On hand</TableHead>
              <TableHead className="text-right">Sold 30 days</TableHead>
              <TableHead className="text-right">Places</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.barcode || row.design}>
                <TableCell>{row.name || row.design}<span className="block text-muted-foreground">{row.design}{row.barcode ? ` · ${row.barcode}` : ""}</span></TableCell>
                <TableCell>{row.category || "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.stock)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.sold)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.places)}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={5} className="text-muted-foreground">No slow barcode matches.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/planning", { view: "slow", q: data.q || undefined }, n)} />
    </>
  );
}

function Sizes({ data, page, view }: { data: PlanningView; page: number; view: string }) {
  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground"><Info label="How this works">The shop is selling the design, and central still holds a size the shop does not.</Info></p>
      <SheetTable head={["Shop", "Design", "Missing sizes"]} rows={data.sizes.map((r) => [r.shop, r.design, r.missing])} page={page} view={view} />
    </>
  );
}

async function Sourcing({ page }: { page: number }) {
  // Only the read is inside try. Returning JSX from inside try would skip the error boundary's catch on render.
  let prod: Awaited<ReturnType<typeof getProduction>>;
  try {
    prod = await getProduction();
  } catch (e) {
    return <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">{dbError(e)}</p>;
  }
  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground"><Info label="How this works">Open purchase orders still to receive. The same rows as Production. No prices.</Info></p>
      <SheetTable head={["PO", "Vendor", "To come", "ETA"]} rows={prod.orders.map((p) => [p.po, p.supplier, num.format(p.remaining), p.eta || "—"])} page={page} view="sourcing" />
    </>
  );
}

function SheetTable({ head, rows, page, view }: { head: string[]; rows: string[][]; page: number; view: string }) {
  const list = slicePage(rows, page);
  return (
    <div className="mt-2">
    <div className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>{head.map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow><TableCell className="text-muted-foreground" colSpan={head.length}>Nothing in this list.</TableCell></TableRow>
          ) : list.rows.map((row, i) => (
            <TableRow key={i}>
              {row.map((cell, j) => <TableCell key={j} className={j >= 4 ? "text-right" : undefined}>{cell}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
    <Pager {...list} href={(n) => pageHref("/planning", { view: view === "moves" ? undefined : view }, n)} />
    </div>
  );
}
