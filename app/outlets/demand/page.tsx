import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { DEMAND_KIND_LABEL, DEMAND_KINDS, DEMAND_STATUS, DEMAND_VIEW_LABEL, DEMAND_VIEWS, demandHref, getOutletDemand } from "@/lib/live/outlet-demand";
import { SHOPS, shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");

function when(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day || "—";
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function tone(status: string) {
  if (status === "declined") return "text-red-700";
  if (status === "approved" || status === "on_way") return "text-emerald-700";
  if (status === "requested") return "text-amber-700";
  return "text-muted-foreground";
}

export default async function OutletDemandPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; view?: string; kind?: string; page?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const data = await getOutletDemand(shop.code, raw);
  const rows = slicePage(data.rows, readPage(raw.page));
  const query = { shop: shop.code, view: data.view === "open" ? undefined : data.view, kind: data.kind === "all" ? undefined : data.kind };

  return (
    <Shell title="Demand" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/demand?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : null}
      </div>
      <ReadMore text={`${shop.name}. Stock the shop has asked the warehouse for, and shop supplies. A demand stays open until the shop marks it received. Open means requested, approved, or on the way. Sending a new demand, cancelling one, and marking it received still happen on the current dashboard.`} lines={3} className="mt-4 text-sm text-muted-foreground" />
      {data.error ? <ReadMore text={data.error} lines={2} className="mt-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10" /> : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Open</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.open)}</p>
        </div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Requested</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.requested)}</p>
        </div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Approved or on the way</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.approved + data.onWay)}</p>
        </div>
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Closed</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.closed)}</p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Show" items={DEMAND_VIEWS.map((view) => ({ href: demandHref(shop.code, { view, kind: data.kind }), label: DEMAND_VIEW_LABEL[view], current: data.view === view }))} />
        <NavMenu label="Kind" items={DEMAND_KINDS.map((kind) => ({ href: demandHref(shop.code, { view: data.view, kind }), label: DEMAND_KIND_LABEL[kind], current: data.kind === kind }))} />
      </div>
      <p className="mt-3 text-sm text-muted-foreground">{rows.total} in this view.</p>

      <div className="mt-3 flex flex-col gap-3">
        {rows.rows.map((row) => (
          <div key={row.id} className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-medium">{row.title}{row.urgent ? <span className="ml-2 text-sm text-red-700">Urgent</span> : null}</p>
                <p className="text-sm text-muted-foreground">{row.detail || (row.kind === "stock" ? "Stock" : "Shop supplies")} · #{row.id} · {when(row.created)} · {row.asked ? `${num.format(row.asked)} asked` : ""}</p>
                {row.note ? <ReadMore text={`Note: ${row.note}`} lines={2} className="mt-1 text-sm" /> : null}
                {row.warehouse ? <p className="mt-1 text-sm">Warehouse: {row.warehouse}</p> : null}
                {row.transfer ? <p className="mt-1 text-sm text-muted-foreground">Transfer {row.transfer}</p> : null}
              </div>
              <p className={`text-sm font-medium ${tone(row.status)}`}>{DEMAND_STATUS[row.status] || row.status}</p>
            </div>
          </div>
        ))}
        {!rows.total ? <p className="rounded-xl bg-card p-4 text-sm text-muted-foreground ring-1 ring-foreground/10">{data.view === "open" ? "Nothing is waiting for this shop." : "Nothing in this view."}</p> : null}
      </div>
      <Pager {...rows} href={(n) => pageHref("/outlets/demand", query, n)} />
    </Shell>
  );
}
