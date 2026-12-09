import { COMPLAINT_LABEL, COMPLAINT_VIEWS, SHOPS } from "@/lib/constants";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { complaintHref, getOutletComplaints } from "@/lib/live/outlet-complaints";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");

function when(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "—";
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function tone(status: string) {
  if (status === "Closed") return "text-emerald-700";
  if (status === "Not justified") return "text-red-700";
  return "text-amber-700";
}

export default async function OutletComplaintsPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; view?: string; page?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const data = await getOutletComplaints(shop.code, raw);
  const rows = slicePage(data.rows, readPage(raw.page));
  const query = { shop: shop.code, view: data.view === "all" ? undefined : data.view };

  return (
    <Shell title="Complaints" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/complaints?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : null}
      </div>
      <ReadMore text={`${shop.name}. Complaints this shop has raised, and where each one stands. A complaint stays open until it has a verdict and the customer has been called. The phone number is not on this page. Raising a new complaint still happens on the current dashboard.`} lines={2} className="mt-4 text-sm text-muted-foreground" />
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Raised</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.counts.all)}</p></div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Open</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.counts.open)}</p></div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Waiting for a verdict</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.counts.verdict)}</p></div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"><p className="text-xs uppercase tracking-wide text-muted-foreground">Waiting for a call</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.counts.call)}</p></div>
      </div>
      <div className="mt-4">
        <NavMenu label="Show" items={COMPLAINT_VIEWS.map((view) => ({ href: complaintHref(shop.code, view), label: COMPLAINT_LABEL[view], current: data.view === view }))} />
      </div>
      <p className="mt-3 text-sm text-muted-foreground">{rows.total} in this view.</p>
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>When</TableHead>
              <TableHead>Bill</TableHead>
              <TableHead>Product</TableHead>
              <TableHead>Problem</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="font-medium">{row.serial || "—"}</TableCell>
                <TableCell>{when(row.raised)}</TableCell>
                <TableCell>{row.bill || "—"}{row.byHand ? <span className="block text-xs text-muted-foreground">Typed by hand</span> : null}</TableCell>
                <TableCell>{row.products || "—"}</TableCell>
                <TableCell>{row.problem || "—"}</TableCell>
                <TableCell>{row.customer || "—"}</TableCell>
                <TableCell className={tone(row.status)}>{row.status}{row.called ? <span className="block text-xs text-muted-foreground">{row.called}</span> : null}{row.note ? <span className="block text-xs text-muted-foreground">{row.note}</span> : null}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">No complaints in this view.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/outlets/complaints", query, n)} />
    </Shell>
  );
}
