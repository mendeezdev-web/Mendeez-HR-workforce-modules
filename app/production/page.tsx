import { APPROVAL_STAGES, APPROVAL_STAGE_LABEL, APPROVED_RECEIPTS, APPROVED_RECEIPT_LABEL, COMPLAINT_SHOWS, COMPLAINT_SHOW_LABEL, FABRIC_DECISIONS, FABRIC_DECISION_LABEL, FABRIC_STATES, FABRIC_STATE_LABEL, FABRIC_STOCK_SHOWS, FABRIC_STOCK_SHOW_LABEL, OPEN_STATUSES, OPEN_STATUS_LABEL, STOCK_GROUPS, STOCK_GROUP_LABEL, TRIM_SECTIONS, TRIM_SECTION_LABEL, TRIM_SHOWS, TRIM_SHOW_LABEL } from "@/lib/constants";
import type { ProductionView, PurchaseKind } from "@/lib/types";
import { Suspense } from "react";
import { BlockLoading } from "@/components/block-loading";
import Link from "next/link";
import { Fragment } from "react";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { NavMenu } from "@/components/nav-menu";
import { SubmitMenu } from "@/components/submit-menu";
import { Button } from "@/components/ui/button";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { decidePo } from "@/lib/actions/production";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { dbConfigured } from "@/lib/api/gtech";
import { getProduction } from "@/lib/live/production";
import { getOpenOrders, openHref } from "@/lib/live/production-open";
import { getTrimsStock, trimsStockHref } from "@/lib/live/production-trims-stock";
import { getProductionSummary } from "@/lib/live/production-summary";
import { getProductionStock, stockHref } from "@/lib/live/production-stock";
import { complaintShowHref, getProductionComplaints } from "@/lib/live/production-complaints";
import { approvalHref, approvedHref, getApprovedOrders, getProductionApproval } from "@/lib/live/production-approval";
import { getPurchaseOrders, purchaseHref } from "@/lib/live/production-purchase";
import { fabricStockHref, getFabricStock } from "@/lib/live/production-fabric-stock";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");
const VIEWS = [
  ["open", "Open POs"],
  ["summary", "Summary"],
  ["stock", "Stock"],
  ["complaints", "Complaints"],
  ["approval", "PO approval"],
  ["approved", "Approved POs"],
  ["fabric", "Fabric POs"],
  ["trims", "Trims POs"],
  ["fabricstock", "Fabric stock"],
  ["trimsstock", "Trims stock"],
] as const;

type View = (typeof VIEWS)[number][0];

function qty(n: number) {
  return Number.isInteger(n) ? num.format(n) : n.toLocaleString("en-PK", { maximumFractionDigits: 1 });
}

function dbError(e: unknown) {
  return e instanceof Error && e.message === "missing-db-env"
    ? "The database login is not set."
    : "GTech did not answer. The login is saved, but the SQL port may be blocked from this PC.";
}

export default async function ProductionPage({ searchParams }: { searchParams: Promise<{ view?: string; e?: string; page?: string; in?: string; status?: string; vendor?: string; q?: string; group?: string; show?: string; shop?: string; stage?: string; receipt?: string; supplier?: string; state?: string; decision?: string; line?: string; loc?: string; section?: string; grp?: string }> }) {
  const email = await requireModule("production");
  const q = await searchParams;
  const page = readPage(q.page);
  const view = (VIEWS.some((v) => v[0] === q.view) ? q.view : "open") as View;
  const needsDb = view !== "complaints" && view !== "stock";
  let error = "";
  if (needsDb && !dbConfigured()) {
    error = "The database login is not set.";
  }

  return (
    <Shell title="Production" email={email}>
      <p className="text-sm text-muted-foreground">
        Pieces and fabric units only. No prices. A decision on a fabric or trims order is saved here and does not change GTech.
      </p>
      <div className="mt-3">
        <NavMenu
          label="View"
          items={VIEWS.map(([id, label]) => ({
            href: id === "open" ? "/production" : `/production?view=${id}`,
            label,
            current: view === id,
          }))}
        />
      </div>
      {q.e ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">That could not be saved. Check the shop, the item, or the purchase order number.</p> : null}
      {error ? <p className="mt-4 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4 text-sm">{error}</p> : null}
      {/* keyed on the view: the header and the view menu show at once, and a new view shows its own loading block */}
      <Suspense key={view} fallback={<BlockLoading label={VIEWS.find((v) => v[0] === view)?.[1] || "this view"} />}>
      {view === "open" ? <Open page={page} status={q.status} vendor={q.vendor} q={q.q} /> : null}
      {view === "summary" ? <Summary page={page} incoming={readPage(q.in)} /> : null}
      {view === "stock" ? <Stock page={page} group={q.group} q={q.q} /> : null}
      {view === "complaints" ? <Complaints page={page} show={q.show} shop={q.shop} /> : null}
      {view === "approval" ? <Approvals page={page} stage={q.stage} /> : null}
      {view === "approved" ? <Approved page={page} receipt={q.receipt} /> : null}
      {view === "fabric" ? <Purchase kind="fabric" page={page} supplier={q.supplier} state={q.state} decision={q.decision} q={q.q} line={q.line} /> : null}
      {view === "trims" ? <Purchase kind="trims" page={page} supplier={q.supplier} state={q.state} decision={q.decision} q={q.q} line={q.line} /> : null}
      {view === "fabricstock" ? <FabricStock page={page} loc={q.loc} show={q.show} q={q.q} line={q.line} /> : null}
      {view === "trimsstock" ? <TrimsStock page={page} section={q.section} grp={q.grp} show={q.show} q={q.q} line={q.line} /> : null}
      </Suspense>
    </Shell>
  );
}

async function loadProduction() {
  try {
    return { data: await getProduction(), error: "" };
  } catch (e) {
    return { data: null as ProductionView | null, error: dbError(e) };
  }
}

async function Open({ page, status, vendor, q }: { page: number; status?: string; vendor?: string; q?: string }) {
  const data = await getOpenOrders({ status, vendor, q });
  const list = slicePage(data.rows, page);
  const query = { status: data.status || undefined, vendor: data.vendor || undefined, q: data.q || undefined };
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`Purchase orders that are not cancelled, not closed, and not received in full. Pieces only. Sorted by the delivery date. Overdue is counted to today.${data.generated ? ` Read from GTech ${data.generated.slice(0, 10)}.` : ""}`}
      />
      {data.error ? <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p> : null}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
        <Stat label="Open POs" value={num.format(data.open)} />
        <Stat label="Pieces to come" value={num.format(data.left)} />
        <Stat label="Overdue" value={num.format(data.overdue)} />
        <Stat label="Due this month" value={num.format(data.due)} />
      </section>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Status" items={OPEN_STATUSES.map((item) => ({ href: openHref({ status: item, vendor: data.vendor, q: data.q }), label: OPEN_STATUS_LABEL[item], current: data.status === item }))} />
        <NavMenu label="Vendor" items={[{ href: openHref({ status: data.status, q: data.q }), label: "All vendors", current: !data.vendor }, ...data.vendors.map((name) => ({ href: openHref({ status: data.status, vendor: name, q: data.q }), label: name, current: data.vendor === name }))]} />
      </div>
      <form action="/production" className="mt-3 flex flex-wrap items-end gap-2">
        {data.status ? <input type="hidden" name="status" value={data.status} /> : null}
        {data.vendor ? <input type="hidden" name="vendor" value={data.vendor} /> : null}
        <label className="text-sm">Search <input name="q" defaultValue={data.q} placeholder="PO, design, article" className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <Button type="submit" variant="outline">Search</Button>
      </form>
      <p className="mt-3 text-sm text-muted-foreground">{num.format(list.total)} in this view · {num.format(data.rows.reduce((sum, row) => sum + row.left, 0))} pieces still to come.{data.overduePieces ? ` ${num.format(data.overduePieces)} pieces are past the delivery date.` : ""}</p>
      <div className="mt-3 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Order date</TableHead>
              <TableHead>PO</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead>Articles</TableHead>
              <TableHead className="text-right">Ordered</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead className="text-right">To come</TableHead>
              <TableHead>Delivery</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.rows.map((row) => (
              <TableRow key={row.po}>
                <TableCell>{row.date || "—"}</TableCell>
                <TableCell className="font-medium">{row.po}</TableCell>
                <TableCell>{row.supplier || "—"}{row.remarks ? <span className="block text-muted-foreground">{row.remarks}</span> : null}</TableCell>
                <TableCell>
                  {row.articles || "—"}
                  {row.colours.map((colour) => (
                    <span key={`${colour.colour}-${colour.sizes}`} className="block text-muted-foreground">{colour.colour}: {num.format(colour.left)} to come{colour.sizes ? ` · ${colour.sizes}` : ""}{colour.note ? ` · ${colour.note}` : ""}</span>
                  ))}
                  {row.last ? <span className="block text-muted-foreground">Last receipt {row.last}</span> : null}
                </TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.ordered)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.received)}</TableCell>
                <TableCell className="text-right tabular-nums font-medium">{num.format(row.left)}</TableCell>
                <TableCell className={row.overdue ? "text-red-700" : ""}>{row.eta || "—"}</TableCell>
                <TableCell className={row.overdue ? "text-red-700" : row.status === "partly received" ? "text-amber-700" : ""}>{row.status === "partly received" ? "Partly received" : "Open"}{row.overdue ? " · overdue" : ""}</TableCell>
              </TableRow>
            ))}
            {!list.total ? <TableRow><TableCell colSpan={9} className="text-muted-foreground">No purchase orders in this view.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...list} href={(n) => pageHref("/production", query, n)} />
    </>
  );
}

async function Summary({ page, incoming }: { page: number; incoming: number }) {
  const data = await getProductionSummary();
  const vendors = slicePage(data.vendors, incoming);
  const cards = slicePage(data.cards, page);
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`Delivered is finished goods received. Own production is the part made at the CMT units. A card stays on this list while pieces of that design and colour are still to come. Oldest card first. Pieces only.${data.generated ? ` Read from GTech ${data.generated.slice(0, 10)}.` : ""}`}
      />
      {data.error ? <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p> : null}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
        <Stat label="Delivered this month" value={num.format(data.delivered)} />
        <Stat label="Receipts" value={num.format(data.receipts)} />
        <Stat label="Own production" value={num.format(data.own)} />
        <Stat label="Delivered last month" value={num.format(data.lastMonth)} />
      </section>
      <h2 className="mt-6 text-sm font-medium uppercase tracking-wide text-muted-foreground">Delivered this month, by vendor</h2>
      <div className="mt-2 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
        <Table>
          <TableHeader><TableRow><TableHead>Vendor</TableHead><TableHead className="text-right">Pieces</TableHead><TableHead className="text-right">Receipts</TableHead></TableRow></TableHeader>
          <TableBody>
            {vendors.rows.map((row) => (
              <TableRow key={row.supplier}>
                <TableCell>{row.supplier}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.pieces)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.receipts)}</TableCell>
              </TableRow>
            ))}
            {!vendors.total ? <TableRow><TableCell colSpan={3} className="text-muted-foreground">Nothing received yet this month.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...vendors} href={(n) => pageHref("/production", { view: "summary", page: page > 1 ? String(page) : undefined }, n, "in")} />
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Open production cards</h2>
      <p className="mt-1 text-sm text-muted-foreground">{num.format(data.cardCount)} open cards · {num.format(data.cardPieces)} pieces to come.</p>
      <div className="mt-2 rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Card date</TableHead>
              <TableHead>Card</TableHead>
              <TableHead>Unit</TableHead>
              <TableHead>Design</TableHead>
              <TableHead>Article</TableHead>
              <TableHead>Colour</TableHead>
              <TableHead className="text-right">Required</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead className="text-right">To come</TableHead>
              <TableHead>Last receipt</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {cards.rows.map((row, index) => (
              <TableRow key={`${row.card}-${row.colour}-${index}`}>
                <TableCell>{row.date || "—"}</TableCell>
                <TableCell className="font-medium">{row.card}</TableCell>
                <TableCell>{row.unit || "—"}</TableCell>
                <TableCell>{row.design}</TableCell>
                <TableCell>{row.article || "—"}</TableCell>
                <TableCell>{row.colour || "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.required)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.received)}</TableCell>
                <TableCell className="text-right tabular-nums font-medium">{num.format(row.left)}</TableCell>
                <TableCell>{row.last || "—"}</TableCell>
              </TableRow>
            ))}
            {!cards.total ? <TableRow><TableCell colSpan={10} className="text-muted-foreground">No open production cards.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...cards} href={(n) => pageHref("/production", { view: "summary", in: incoming > 1 ? String(incoming) : undefined }, n)} />
    </>
  );
}

async function Stock({ page, group, q }: { page: number; group?: string; q?: string }) {
  const data = await getProductionStock({ group, q });
  const rows = slicePage(data.rows, page);
  const query = { view: "stock", group: data.group === "all" ? undefined : data.group, q: data.q || undefined };
  const label = (kind: string) => kind === "perfume" ? "Perfume" : kind === "accessories" ? "Accessories" : "Apparel";
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`Sellable pieces by category. Central is the warehouse and the factory. On order and in production are pieces still coming. New is the first 45 days. No sale is nothing sold in 90 days. Pieces only.${data.generated ? ` Saved ${data.generated.slice(0, 10)}.` : ""}`}
      />
      {data.error ? <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p> : null}
      <section className="grid grid-cols-2 md:grid-cols-5 gap-3 mt-4">
        <Stat label="Apparel" value={num.format(data.apparel)} />
        <Stat label="Accessories" value={num.format(data.accessories)} />
        <Stat label="Central" value={num.format(data.central)} />
        <Stat label="In the shops" value={num.format(data.shops)} />
        <Stat label="Coming" value={num.format(data.coming)} />
      </section>
      <p className="mt-3 text-sm text-muted-foreground">{num.format(data.apparelCats)} apparel categories · {num.format(data.accessoryCats)} accessory categories, including perfume.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Group" items={STOCK_GROUPS.map((item) => ({ href: stockHref({ group: item, q: data.q }), label: STOCK_GROUP_LABEL[item], current: data.group === item }))} />
      </div>
      <form action="/production" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="stock" />
        {data.group !== "all" ? <input type="hidden" name="group" value={data.group} /> : null}
        <label className="text-sm">Search <input name="q" defaultValue={data.q} placeholder="Category" className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <Button type="submit" variant="outline">Search</Button>
      </form>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Designs</TableHead>
              <TableHead className="text-right">Pieces</TableHead>
              <TableHead className="text-right">Central</TableHead>
              <TableHead className="text-right">Shops</TableHead>
              <TableHead className="text-right">E-com</TableHead>
              <TableHead className="text-right">On order</TableHead>
              <TableHead className="text-right">In production</TableHead>
              <TableHead className="text-right">New</TableHead>
              <TableHead className="text-right">No sale</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.category}>
                <TableCell>{row.category}<span className="block text-muted-foreground">{label(row.group)}</span></TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.designs)}</TableCell>
                <TableCell className="text-right tabular-nums font-medium">{num.format(row.pieces)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.central)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.shops)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.ecom)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.onOrder)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.making)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.fresh)}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.unsold)}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={10} className="text-muted-foreground">No category matches.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/production", query, n)} />
    </>
  );
}

async function Complaints({ page, show, shop }: { page: number; show?: string; shop?: string }) {
  const data = await getProductionComplaints({ show, shop });
  const rows = slicePage(data.rows, page);
  const query = { view: "complaints", show: data.show === "all" ? undefined : data.show, shop: data.shop || undefined };
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text="What a shop sent back: the bill, the product, the complaint, the quality verdict, and whether the customer has been called. The phone number is not on this page. Giving the verdict still happens on the current dashboard."
      />
      <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
        <Stat label="Open" value={num.format(data.open)} />
        <Stat label="Waiting for a verdict" value={num.format(data.verdict)} />
        <Stat label="Waiting for a call" value={num.format(data.call)} />
        <Stat label="All" value={num.format(data.total)} />
      </section>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Show" items={COMPLAINT_SHOWS.map((item) => ({ href: complaintShowHref({ show: item, shop: data.shop }), label: COMPLAINT_SHOW_LABEL[item], current: data.show === item }))} />
        <NavMenu label="Shop" items={[{ href: complaintShowHref({ show: data.show }), label: "All shops", current: !data.shop }, ...data.shops.map((place) => ({ href: complaintShowHref({ show: data.show, shop: place.code }), label: place.name, current: data.shop === place.code }))]} />
      </div>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Shop</TableHead>
              <TableHead>Bill</TableHead>
              <TableHead>Items</TableHead>
              <TableHead>Complaint</TableHead>
              <TableHead>Verdict</TableHead>
              <TableHead>Customer care</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>{row.raised || "—"}</TableCell>
                <TableCell>{row.shop}</TableCell>
                <TableCell>{row.bill || "—"}</TableCell>
                <TableCell>{row.products || "—"}</TableCell>
                <TableCell>{row.problem || "—"}</TableCell>
                <TableCell>{row.verdict || "Pending"}{row.note ? <span className="block text-muted-foreground">{row.note}</span> : null}</TableCell>
                <TableCell>{row.care}</TableCell>
                <TableCell>{row.status}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={8} className="text-muted-foreground">No complaints on record.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/production", query, n)} />
    </>
  );
}

function stampCell(stamp: { done: boolean; date: string; who: string }) {
  if (!stamp.done) return "Pending";
  return <>{stamp.date || "Yes"}{stamp.who ? <span className="block text-muted-foreground">{stamp.who}</span> : null}</>;
}

async function Approvals({ page, stage }: { page: number; stage?: string }) {
  const data = await getProductionApproval({ stage });
  if (data.error) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  const query = { view: "approval", stage: data.stage || undefined };
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`The two stamps on each purchase order: who generated it, the first approval, and the second. Cancelled orders are left out${data.window ? `, last ${num.format(data.window)} days` : ""}. Read from GTech ${data.generated || "when this page opened"}. An email address is not shown.`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Awaiting first approval" value={num.format(data.first)} />
        <Stat label="Awaiting second approval" value={num.format(data.second)} />
        <Stat label="Approved" value={num.format(data.approved)} />
      </section>
      <div className="mt-4">
        <NavMenu label="Stage" items={APPROVAL_STAGES.map((item) => ({ href: approvalHref(item), label: APPROVAL_STAGE_LABEL[item], current: data.stage === item }))} />
      </div>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Order date</TableHead>
              <TableHead>PO</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead className="text-right">Pieces</TableHead>
              <TableHead>Generated by</TableHead>
              <TableHead>1st approval</TableHead>
              <TableHead>2nd approval</TableHead>
              <TableHead>Finalised</TableHead>
              <TableHead>Stage</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.po}>
                <TableCell>{row.date || "—"}</TableCell>
                <TableCell>{row.po}</TableCell>
                <TableCell>{row.supplier || "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.pieces)}</TableCell>
                <TableCell>{row.by || "—"}</TableCell>
                <TableCell>{stampCell(row.first)}</TableCell>
                <TableCell>{stampCell(row.second)}</TableCell>
                <TableCell>{row.finalized ? "Yes" : "No"}</TableCell>
                <TableCell>{APPROVAL_STAGE_LABEL[row.stage as keyof typeof APPROVAL_STAGE_LABEL] || row.stage || "—"}</TableCell>
                <TableCell className="capitalize">{row.status || "—"}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={10} className="text-muted-foreground">Nothing at this stage.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/production", query, n)} />
    </>
  );
}

async function Approved({ page, receipt }: { page: number; receipt?: string }) {
  const data = await getApprovedOrders({ receipt });
  if (data.error) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  const query = { view: "approved", receipt: data.receipt || undefined };
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`Purchase orders that carry both stamps, newest approval first, with what has been received against each. Read from GTech ${data.generated || "when this page opened"}${data.window ? `, last ${num.format(data.window)} days` : ""}. An email address is not shown.`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Approved" value={num.format(data.orders)} />
        <Stat label="Pieces ordered" value={num.format(data.pieces)} />
        <Stat label="Pieces received" value={num.format(data.received)} />
      </section>
      <div className="mt-4">
        <NavMenu label="Receipt" items={APPROVED_RECEIPTS.map((item) => ({ href: approvedHref(item), label: APPROVED_RECEIPT_LABEL[item], current: data.receipt === item }))} />
      </div>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Order date</TableHead>
              <TableHead>PO</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead>Articles</TableHead>
              <TableHead className="text-right">Pieces</TableHead>
              <TableHead>Approved on</TableHead>
              <TableHead>By</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.po}>
                <TableCell>{row.date || "—"}</TableCell>
                <TableCell>{row.po}</TableCell>
                <TableCell>{row.supplier || "—"}</TableCell>
                <TableCell>{row.articles || "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.pieces)}</TableCell>
                <TableCell>{row.second.date || "—"}</TableCell>
                <TableCell>{row.approvedBy || "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{num.format(row.received)}</TableCell>
                <TableCell className="capitalize">{row.status || "—"}{row.overdue ? " · overdue" : ""}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={9} className="text-muted-foreground">No approved purchase orders in this window.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/production", query, n)} />
    </>
  );
}

function cloth(n: number) {
  return n.toLocaleString("en-PK", { maximumFractionDigits: 2 });
}

async function Purchase({ kind, page, supplier, state, decision, q, line }: { kind: PurchaseKind; page: number; supplier?: string; state?: string; decision?: string; q?: string; line?: string }) {
  const data = await getPurchaseOrders(kind, { supplier, state, decision, q, line });
  if (data.error) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  const filters = { supplier: data.supplier, state: data.state, decision: data.decision, q: data.q };
  const query = { view: kind, ...filters };
  const fabric = kind === "fabric";
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`${fabric ? "Fabric orders, in each fabric’s own unit." : "Trims and packaging: hang tags, labels, ribs, paper bags, boxes, and the other bought items, in each item’s own unit. Packaging bought on a design order stays under Open POs."} Read from GTech ${data.generated || "when this page opened"}${data.window ? `, last ${num.format(data.window)} days` : ""}. A decision here is this desk’s and does not change GTech. An email address is not shown. A later change in GTech after the decision is not flagged.`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={fabric ? "Fabric orders" : "Trims orders"} value={num.format(data.total)} />
        <Stat label="Open or partly received" value={num.format(data.open)} />
        <Stat label="Awaiting a decision" value={num.format(data.awaiting)} />
        <Stat label="Approved here" value={num.format(data.approved)} />
      </section>
      <p className="mt-3 text-sm text-muted-foreground">{num.format(data.overdue)} past the delivery date.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Status" items={FABRIC_STATES.map((item) => ({ href: purchaseHref(kind, { ...filters, state: item }), label: FABRIC_STATE_LABEL[item], current: data.state === item }))} />
        <NavMenu label="Decision" items={FABRIC_DECISIONS.map((item) => ({ href: purchaseHref(kind, { ...filters, decision: item }), label: FABRIC_DECISION_LABEL[item], current: data.decision === item }))} />
        <NavMenu label="Supplier" items={[{ href: purchaseHref(kind, { ...filters, supplier: "" }), label: "All suppliers", current: !data.supplier }, ...data.suppliers.map((name) => ({ href: purchaseHref(kind, { ...filters, supplier: name }), label: name, current: data.supplier === name }))]} />
      </div>
      <form action="/production" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value={kind} />
        {data.supplier ? <input type="hidden" name="supplier" value={data.supplier} /> : null}
        {data.state ? <input type="hidden" name="state" value={data.state} /> : null}
        {data.decision ? <input type="hidden" name="decision" value={data.decision} /> : null}
        <label className="text-sm">Search <input name="q" defaultValue={data.q} placeholder={fabric ? "PO, supplier, fabric, colour" : "PO, supplier, item, size"} className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <Button type="submit" variant="outline">Search</Button>
      </form>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Order date</TableHead>
              <TableHead>PO</TableHead>
              <TableHead>Supplier</TableHead>
              <TableHead>{fabric ? "Fabric" : "Items"}</TableHead>
              <TableHead className="text-right">Ordered</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead className="text-right">To come</TableHead>
              <TableHead>Delivery</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>GTech</TableHead>
              <TableHead>Decision</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <Fragment key={row.po}>
                <TableRow>
                  <TableCell>{row.date || "—"}</TableCell>
                  <TableCell>
                    {row.po}
                    {row.description ? <span className="block text-muted-foreground">{row.description}</span> : null}
                    <Link href={purchaseHref(kind, { ...filters, line: data.line === row.po ? "" : row.po })} className="text-muted-foreground underline">{data.line === row.po ? "Hide lines" : "Lines"}</Link>
                  </TableCell>
                  <TableCell>
                    {row.supplier || "—"}
                    {row.department || row.by ? <span className="block text-muted-foreground">{[row.department, row.by ? `raised by ${row.by}` : ""].filter(Boolean).join(" · ")}</span> : null}
                  </TableCell>
                  <TableCell>{row.items || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{cloth(row.ordered)}{row.unit ? ` ${row.unit}` : ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{cloth(row.received)}</TableCell>
                  <TableCell className="text-right tabular-nums">{cloth(row.left)}</TableCell>
                  <TableCell>{row.eta || "—"}</TableCell>
                  <TableCell className="capitalize">{row.status || "—"}{row.overdue ? " · overdue" : ""}{row.last ? <span className="block text-muted-foreground">last in {row.last}</span> : null}</TableCell>
                  <TableCell>{row.finalized ? (row.stage === "approved" ? `Approved${row.approvedOn ? ` · ${row.approvedOn}` : ""}` : row.stage ? row.stage.charAt(0).toUpperCase() + row.stage.slice(1) : "—") : "Not finalised"}</TableCell>
                  <TableCell>
                    {row.decision ? <span className="block">{FABRIC_DECISION_LABEL[row.decision.status as keyof typeof FABRIC_DECISION_LABEL] || row.decision.status}{row.decision.at ? ` · ${row.decision.at}` : ""}</span> : row.status === "open" || row.status === "partly received" ? <span className="block text-muted-foreground">Awaiting decision</span> : null}
                    {row.decision?.note ? <span className="block text-muted-foreground">{row.decision.note}</span> : null}
                    {row.status !== "cancelled" ? (
                      <form id={`po-${kind}-${row.po}`} action={decidePo} className="mt-2 flex flex-wrap items-center gap-2">
                        <input type="hidden" name="kind" value={kind} />
                        <input type="hidden" name="po" value={row.po} />
                        <input name="note" placeholder="Reason, if holding or rejecting" className="w-44 rounded-md border bg-background px-2 py-1 text-sm" />
                        <SubmitMenu form={`po-${kind}-${row.po}`} label="Decision" name="status" items={[{ value: "approved", label: "Approve" }, { value: "on_hold", label: "Hold" }, { value: "rejected", label: "Reject", destructive: true }]} />
                      </form>
                    ) : null}
                  </TableCell>
                </TableRow>
                {data.line === row.po ? (
                  <TableRow key={`${row.po}-lines`}>
                    <TableCell colSpan={11}>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Code</TableHead>
                            <TableHead>{fabric ? "Fabric" : "Item"}</TableHead>
                            <TableHead>{fabric ? "Type" : "Group"}</TableHead>
                            <TableHead>Colour</TableHead>
                            {fabric ? null : <TableHead>Size</TableHead>}
                            <TableHead className="text-right">Ordered</TableHead>
                            <TableHead className="text-right">Received</TableHead>
                            <TableHead className="text-right">To come</TableHead>
                            <TableHead>Unit</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {row.lines.map((item, index) => (
                            <TableRow key={`${row.po}-${item.code}-${index}`}>
                              <TableCell>{item.code || "—"}</TableCell>
                              <TableCell>{item.name || "—"}</TableCell>
                              <TableCell>{item.kind || "—"}</TableCell>
                              <TableCell>{item.colour || "—"}</TableCell>
                              {fabric ? null : <TableCell>{item.size || "—"}</TableCell>}
                              <TableCell className="text-right tabular-nums">{cloth(item.ordered)}</TableCell>
                              <TableCell className="text-right tabular-nums">{cloth(item.received)}</TableCell>
                              <TableCell className="text-right tabular-nums">{cloth(item.left)}</TableCell>
                              <TableCell>{item.unit || "—"}</TableCell>
                            </TableRow>
                          ))}
                          {!row.lines.length ? <TableRow><TableCell colSpan={fabric ? 8 : 9} className="text-muted-foreground">No lines on this order.</TableCell></TableRow> : null}
                        </TableBody>
                      </Table>
                    </TableCell>
                  </TableRow>
                ) : null}
              </Fragment>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={11} className="text-muted-foreground">{fabric ? "No fabric order matches." : "No trims order matches."}</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/production", query, n)} />
    </>
  );
}

async function FabricStock({ page, loc, show, q, line }: { page: number; loc?: string; show?: string; q?: string; line?: string }) {
  const data = await getFabricStock({ loc, show, q, line });
  if (data.error) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  const filters = { loc: data.loc, show: data.show, q: data.q };
  const place = data.place;
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`Fabric on hand by article, colour, and grade: received, issued, and what is left, read from GTech when this page opened (${data.generated} PKT). Quantities stay in each fabric’s own unit. A negative balance means more was issued than received on that line. The full list of which article each issue was made into is not on this page.`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="On hand" value={place?.units || "Nothing on hand"} />
        <Stat label="Fabrics with stock" value={num.format(place?.stock || 0)} />
        <Stat label="Below zero" value={num.format(place?.negative || 0)} />
        <Stat label="Last receipt" value={place?.last || "—"} />
      </section>
      {place?.dormant ? <p className="mt-3 text-sm text-muted-foreground">No receipt at {place.name} for over a year.</p> : null}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Location" items={data.places.map((item) => ({ href: fabricStockHref({ ...filters, loc: item.code }), label: item.dormant ? `${item.name} · quiet` : item.name, current: data.loc === item.code }))} />
        <NavMenu label="Show" items={FABRIC_STOCK_SHOWS.map((item) => ({ href: fabricStockHref({ ...filters, show: item }), label: FABRIC_STOCK_SHOW_LABEL[item], current: data.show === item }))} />
      </div>
      <form action="/production" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="fabricstock" />
        {data.loc ? <input type="hidden" name="loc" value={data.loc} /> : null}
        {data.show !== "stock" ? <input type="hidden" name="show" value={data.show} /> : null}
        <label className="text-sm">Search <input name="q" defaultValue={data.q} placeholder="Fabric, colour, lot, receipt, supplier" className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <Button type="submit" variant="outline">Search</Button>
      </form>
      <p className="mt-3 text-sm text-muted-foreground">{num.format(rows.total)} fabric lines at {place?.name || "this location"}.</p>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fabric</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Colour</TableHead>
              <TableHead>Grade</TableHead>
              <TableHead className="text-right">On hand</TableHead>
              <TableHead>Unit</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead className="text-right">Issued</TableHead>
              <TableHead>Last receipt</TableHead>
              <TableHead>Last issue</TableHead>
              <TableHead>Suppliers</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <Fragment key={row.id}>
                <TableRow>
                  <TableCell>
                    {row.name}{row.article && row.article !== row.name ? <span className="block text-muted-foreground">{row.article}</span> : null}
                    <Link href={fabricStockHref({ ...filters, line: data.line === row.id ? "" : row.id })} className="text-muted-foreground underline">{data.line === row.id ? "Hide detail" : "Detail"}</Link>
                  </TableCell>
                  <TableCell>{[row.type, row.gsm ? `${row.gsm} gsm` : "", row.width].filter(Boolean).join(" · ") || "—"}</TableCell>
                  <TableCell>{row.colour || "—"}</TableCell>
                  <TableCell>{row.grade || "—"}</TableCell>
                  <TableCell className={`text-right tabular-nums${row.negative ? " text-destructive" : ""}`}>{cloth(row.onHand)}</TableCell>
                  <TableCell>{row.unit || "Not set"}</TableCell>
                  <TableCell className="text-right tabular-nums">{cloth(row.received)}</TableCell>
                  <TableCell className="text-right tabular-nums">{cloth(row.issued)}</TableCell>
                  <TableCell>{row.lastIn || "—"}</TableCell>
                  <TableCell>{row.lastOut || "—"}</TableCell>
                  <TableCell>{row.suppliers || "—"}</TableCell>
                </TableRow>
                {data.line === row.id ? (
                  <TableRow>
                    <TableCell colSpan={11}>
                      {row.receipts.length ? (
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Receipt</TableHead>
                              <TableHead>Date</TableHead>
                              <TableHead className="text-right">Received</TableHead>
                              <TableHead>Lot</TableHead>
                              <TableHead>Supplier</TableHead>
                              <TableHead>PO</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {row.receipts.map((item, index) => (
                              <TableRow key={`${row.id}-${item.grn}-${index}`}>
                                <TableCell>{item.grn || "—"}</TableCell>
                                <TableCell>{item.date || "—"}</TableCell>
                                <TableCell className="text-right tabular-nums">{cloth(item.qty)}</TableCell>
                                <TableCell>{item.lot || "—"}</TableCell>
                                <TableCell>{item.supplier || "—"}</TableCell>
                                <TableCell>{item.po || "—"}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      ) : <p className="text-sm text-muted-foreground">No receipt on record for this line.</p>}
                      {row.made.length ? (
                        <Table className="mt-3">
                          <TableHeader>
                            <TableRow>
                              <TableHead>Made into</TableHead>
                              <TableHead>Category</TableHead>
                              <TableHead>Production unit</TableHead>
                              <TableHead>Card</TableHead>
                              <TableHead>Date</TableHead>
                              <TableHead className="text-right">Fabric</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {row.made.map((item) => (
                              <TableRow key={`${row.id}-${item.card}`}>
                                <TableCell>{item.article || item.design || "—"}{item.design ? <span className="block text-muted-foreground">{item.design}</span> : null}</TableCell>
                                <TableCell>{item.category || "—"}</TableCell>
                                <TableCell>{item.unit || "—"}</TableCell>
                                <TableCell>{item.card}</TableCell>
                                <TableCell>{item.date || "—"}</TableCell>
                                <TableCell className="text-right tabular-nums">{cloth(item.qty)} {row.unit}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      ) : row.issued > 0 ? <p className="mt-2 text-sm text-muted-foreground">Issued without a production card, so the article is not known.</p> : null}
                      {row.unlinked > 0.004 ? <p className="mt-2 text-sm text-muted-foreground">{cloth(row.unlinked)} {row.unit} issued without a production card.</p> : null}
                    </TableCell>
                  </TableRow>
                ) : null}
              </Fragment>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={11} className="text-muted-foreground">No fabric line matches.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/production", { view: "fabricstock", loc: data.loc, show: data.show === "stock" ? undefined : data.show, q: data.q || undefined }, n)} />
    </>
  );
}

async function TrimsStock({ page, section, grp, show, q, line }: { page: number; section?: string; grp?: string; show?: string; q?: string; line?: string }) {
  const data = await getTrimsStock({ section, grp, show, q, line });
  if (data.error) return <p className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10">{data.error}</p>;
  const rows = slicePage(data.rows, page);
  const filters = { section: data.section, grp: data.grp, show: data.show, q: data.q };
  return (
    <>
      <ReadMore
        className="mt-4 text-sm text-muted-foreground"
        lines={2}
        text={`Labels, buttons, thread, bags, boxes, and the other bought items: received, issued, and what is left, in each item’s own unit, read from GTech when this page opened (${data.generated} PKT). To production and to shops or online are the last 90 days. An issue names the article only when the production card was entered: ${num.format(data.cardIssues)} of ${num.format(data.allIssues)} issues in the last 400 days have one.`}
      />
      <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Items with stock" value={num.format(data.stock)} />
        <Stat label="Issued, last 90 days" value={num.format(data.moving)} />
        <Stat label="Issued to production" value={num.format(data.toProduction)} />
        <Stat label="Below zero" value={num.format(data.negative)} />
      </section>
      <p className="mt-3 text-sm text-muted-foreground">{num.format(data.stock)} with stock out of {num.format(data.total)} {TRIM_SECTION_LABEL[data.section as keyof typeof TRIM_SECTION_LABEL] || "items"}.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Section" items={TRIM_SECTIONS.map((item) => ({ href: trimsStockHref({ ...filters, section: item, grp: "" }), label: TRIM_SECTION_LABEL[item], current: data.section === item }))} />
        <NavMenu label="Group" items={[{ href: trimsStockHref({ ...filters, grp: "" }), label: "All groups", current: !data.grp }, ...data.groups.map((name) => ({ href: trimsStockHref({ ...filters, grp: name }), label: name, current: data.grp === name }))]} />
        <NavMenu label="Show" items={TRIM_SHOWS.map((item) => ({ href: trimsStockHref({ ...filters, show: item }), label: TRIM_SHOW_LABEL[item], current: data.show === item }))} />
      </div>
      <form action="/production" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value="trimsstock" />
        {data.section ? <input type="hidden" name="section" value={data.section} /> : null}
        {data.grp ? <input type="hidden" name="grp" value={data.grp} /> : null}
        {data.show !== "stock" ? <input type="hidden" name="show" value={data.show} /> : null}
        <label className="text-sm">Search <input name="q" defaultValue={data.q} placeholder="Item, code, article, card" className="ml-1 rounded-md border bg-background px-2 py-1" /></label>
        <Button type="submit" variant="outline">Search</Button>
      </form>
      <div className="mt-3 overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Item</TableHead>
              <TableHead>Group</TableHead>
              <TableHead className="text-right">On hand</TableHead>
              <TableHead>Unit</TableHead>
              <TableHead className="text-right">Received</TableHead>
              <TableHead className="text-right">Issued</TableHead>
              <TableHead className="text-right">To production</TableHead>
              <TableHead className="text-right">To shops / online</TableHead>
              <TableHead>Last receipt</TableHead>
              <TableHead>Last issue</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <Fragment key={row.code}>
                <TableRow>
                  <TableCell>
                    {row.name || "—"}<span className="block text-muted-foreground">{row.code}</span>
                    <Link href={trimsStockHref({ ...filters, line: data.line === row.code ? "" : row.code })} className="text-muted-foreground underline">{data.line === row.code ? "Hide issues" : "Issues"}</Link>
                  </TableCell>
                  <TableCell>{row.group || "—"}<span className="block text-muted-foreground">{row.section}</span></TableCell>
                  <TableCell className={`text-right tabular-nums${row.negative ? " text-destructive" : ""}`}>{cloth(row.onHand)}</TableCell>
                  <TableCell>{row.unit || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{cloth(row.received)}</TableCell>
                  <TableCell className="text-right tabular-nums">{cloth(row.issued)}</TableCell>
                  <TableCell className="text-right tabular-nums">{cloth(row.toProduction)}</TableCell>
                  <TableCell className="text-right tabular-nums">{cloth(row.toShops)}</TableCell>
                  <TableCell>{row.lastIn || "—"}</TableCell>
                  <TableCell>{row.lastOut || "—"}</TableCell>
                </TableRow>
                {data.line === row.code ? (
                  <TableRow>
                    <TableCell colSpan={10}>
                      {row.places ? <p className="mb-2 text-sm text-muted-foreground">By location: {row.places}</p> : null}
                      {row.issues.length ? (
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Issued on</TableHead>
                              <TableHead>Issue</TableHead>
                              <TableHead className="text-right">Quantity</TableHead>
                              <TableHead>To</TableHead>
                              <TableHead>Article</TableHead>
                              <TableHead>Production unit</TableHead>
                              <TableHead>Card</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {row.issues.map((item, index) => (
                              <TableRow key={`${row.code}-${item.no}-${index}`}>
                                <TableCell>{item.date || "—"}</TableCell>
                                <TableCell>{item.no || "—"}</TableCell>
                                <TableCell className="text-right tabular-nums">{cloth(item.qty)}</TableCell>
                                <TableCell>{item.to}</TableCell>
                                <TableCell>{item.card ? <>{item.article || item.design || "—"}{item.design ? <span className="block text-muted-foreground">{item.design}</span> : null}</> : "No card on the issue"}</TableCell>
                                <TableCell>{item.unit || "—"}</TableCell>
                                <TableCell>{item.card || "—"}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      ) : <p className="text-sm text-muted-foreground">No issue in the last 400 days.</p>}
                    </TableCell>
                  </TableRow>
                ) : null}
              </Fragment>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={10} className="text-muted-foreground">No item matches.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/production", { view: "trimsstock", section: data.section || undefined, grp: data.grp || undefined, show: data.show === "stock" ? undefined : data.show, q: data.q || undefined }, n)} />
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10 p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="text-xl font-semibold mt-1 tabular-nums">{value}</p>
    </div>
  );
}
