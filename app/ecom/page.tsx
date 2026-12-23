import type { EcomQuery } from "@/lib/types";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { getEcomReport } from "@/lib/live/ecom-report";
import { shopifyConfigured } from "@/lib/api/shopify";
import Link from "next/link";
import { canOpen } from "@/lib/access";
import { canSeeCardBalances } from "./_tabs/cards";
import { requireUser } from "@/lib/session";
import { CardsTab } from "./_tabs/cards";
import { AedTab } from "./_tabs/aed";
import { GtechTab } from "./_tabs/gtech";
import { GtechInventoryTab } from "./_tabs/gtech-inventory";
import { EcomTabs, ecomTab } from "./_tabs/tabs";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

function money(n: number) {
  return "Rs " + pkr.format(Math.round(n));
}

export default async function EcomPage({ searchParams }: { searchParams: Promise<EcomQuery> }) {
  const email = await requireUser();
  const q = await searchParams;
  const tab = ecomTab(q.tab);

  // Only the Overview needs the Shopify report; the other tabs read GTech or the card ledger themselves.
  let error = "";
  let data = null as Awaited<ReturnType<typeof getEcomReport>> | null;
  if (tab === "overview") {
    if (!shopifyConfigured()) {
      error = "Add SHOPIFY_API_KEY to mendeez-live/.env.local, then restart.";
    } else {
      try {
        data = await getEcomReport();
      } catch (e) {
        const missing = e instanceof Error && e.message === "missing-shopify-key";
        error = missing ? "The Shopify key is not set." : "Shopify did not answer. The key stays on the server.";
      }
    }
  }

  return (
    <Shell title="E-commerce" email={email}>
      <EcomTabs active={tab} hide={canSeeCardBalances(email) ? [] : ["cards", "aed"]} />
      {canOpen(email, "access") ? (
        <p className="mt-3 text-sm"><Link href="/config/ecom-targets" className="underline">Set the e-com targets</Link></p>
      ) : null}
      {tab === "gtech" ? <GtechTab /> : null}
      {tab === "gtechinv" ? <GtechInventoryTab q={q.q} page={q.page} /> : null}
      {tab === "cards" ? <CardsTab email={email} from={q.from} to={q.to} cur={q.cur} card={q.card} error={q.card_error} done={q.card_done} /> : null}
      {tab === "aed" ? <AedTab email={email} vendor={q.vendor} from={q.from} to={q.to} page={q.page} error={q.aed_error} done={q.aed_done} panel={q.panel} bal={q.bal} q={q.q} /> : null}
      {tab === "overview" ? (
        <>
      {error ? (
        <Card className="mt-4">
          <CardContent>{error}</CardContent>
        </Card>
      ) : null}
      {data ? (
        <>
          {data.pagingNote ? (
            <Alert variant="warning" className="mb-3 rounded-xl p-4">
              <AlertDescription className="text-inherit">{data.pagingNote}</AlertDescription>
            </Alert>
          ) : null}
          <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label="Today" value={money(data.today.revenue)} sub={`${data.today.orders} orders · AOV ${money(data.today.aov)}`} />
            <Stat label="Yesterday" value={money(data.yesterday.revenue)} sub={`${data.yesterday.orders} orders`} />
            <Stat label="Last 7 days" value={money(data.last7.revenue)} sub={`${data.last7.orders} orders · AOV ${money(data.last7.aov)}`} />
            <Stat label="Last 30 days" value={money(data.last30.revenue)} sub={`${data.last30.orders} orders · AOV ${money(data.last30.aov)}`} />
          </section>
          <Card className="mt-4">
            <CardContent>
              Month to date {money(data.mtd.revenue)} from {data.mtd.orders} orders. COD is {data.codShare}% of the last 30 days ({data.codOrders} COD, {data.prepaidOrders} prepaid).
            </CardContent>
          </Card>
          {data.customersNote ? <ReadMore text={data.customersNote} lines={2} className="mt-3 text-sm text-muted-foreground" /> : null}
          {data.newCustomers != null ? (
            <p className="mt-3 text-sm text-muted-foreground">
              Last 30 days: {data.newCustomers} first orders, {data.returningCustomers} from people who have ordered before. Names and phones stay on the server.
            </p>
          ) : null}
          {data.catalog ? (
            <p className="mt-3 text-sm text-muted-foreground">
              Catalog: {data.catalog.published} published of {data.catalog.active} active. {data.catalog.unpublished} active products are not on the site.
            </p>
          ) : null}
          {data.quality ? (
            <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
              <Stat label="Gross · 30 days" value={money(data.quality.gross)} sub="Before discounts and returns" />
              <Stat label="Discounts" value={money(data.quality.discounts)} sub="Taken off the price" />
              <Stat label="Returns" value={money(Math.abs(data.quality.returns))} sub={`${data.quality.returnsPct}% of gross`} />
              <Stat label="Net" value={money(data.quality.net)} sub="Gross minus discounts and returns" />
            </section>
          ) : null}
          {data.funnel ? (
            <Card className="mt-4">
              <CardContent>
                Last 30 days: {data.funnel.sessions.toLocaleString("en-PK")} sessions, {data.funnel.cartPct}% added to cart, {data.funnel.checkoutPct}% reached checkout, {data.funnel.completedPct}% completed. Percents are of sessions.
              </CardContent>
            </Card>
          ) : null}
          {data.analyticsNote ? <ReadMore text={data.analyticsNote} lines={2} className="mt-3 text-sm text-muted-foreground" /> : null}
          <div className="mt-4 grid md:grid-cols-2 gap-3">
            <SheetTable title="Categories · 30 days" rows={data.categories.map((c) => [c.category, String(c.units), money(c.revenue)])} heads={["Category", "Units", "Sales"]} page={readPage(q.cat)} param="cat" keep={q} />
            <SheetTable title="Channels · 30 days" rows={data.channels.map((c) => [c.channel, String(c.orders), money(c.net)])} heads={["Channel", "Orders", "Net"]} page={readPage(q.ch)} param="ch" keep={q} />
          </div>
          <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
            <Stat label="COD sales · 30 days" value={money(data.codRevenue)} sub={`${data.codOrders} orders · AOV ${money(data.codOrders ? data.codRevenue / data.codOrders : 0)}`} />
            <Stat label="Prepaid sales · 30 days" value={money(data.prepaidRevenue)} sub={`${data.prepaidOrders} orders · AOV ${money(data.prepaidOrders ? data.prepaidRevenue / data.prepaidOrders : 0)}`} />
            <Stat label="Units · 30 days" value={String(data.units)} sub="Across products, after cancelled orders" />
            <Stat label="Cancelled" value={String(data.cancelled)} sub="In this pull, before dispatch counts" />
          </section>
          <Card className="mt-4">
            <CardContent>
              Lookbook (The Edit): {data.editOrders} orders, {money(data.editRevenue)}. A look is a line tagged in Shopify, not a guess.
            </CardContent>
          </Card>
          <div className="mt-4 grid md:grid-cols-2 gap-3">
            <SheetTable title="Recent days" rows={data.recent.map((d) => [d.day, String(d.orders), money(d.revenue), money(d.aov)])} heads={["Day", "Orders", "Sales", "AOV"]} page={readPage(q.day)} param="day" keep={q} />
            <Card className="py-0">
              <CardContent className="px-0">
                <p className="px-4 py-3 text-sm font-medium">Site</p>
                <Table>
                  <TableBody>
                    {data.site.map((s) => (
                      <TableRow key={s.label}>
                        <TableCell>{s.label}</TableCell>
                        <TableCell className="text-right">{s.ok ? s.status : "down"}</TableCell>
                        <TableCell className="text-right">{s.ms} ms</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p className="px-4 py-3 text-xs text-muted-foreground">Live check of the storefront. Page-speed scores need a PageSpeed key, which is not on this PC. Search clicks need Search Console, which is not connected.</p>
              </CardContent>
            </Card>
          </div>
          <Card className="mt-4">
            <CardContent>
              Orders that need a person (to confirm, to book, failed deliveries, returns not posted, PostEx not paid) are on{" "}
              <Link href="/ecom-ops" className="underline">E-com Ops, Do this now</Link>. Every courier (PostEx, M&amp;P, Dex and others) with live
              delivered, returned and missing counts, and what PostEx owes us, is on <Link href="/ecom-ops?view=couriers" className="underline">E-com Ops, Couriers</Link>.
              Campaigns, the spend plan and courier returns by channel are in the <Link href="/ecom-report" className="underline">E-com report</Link>.
            </CardContent>
          </Card>
          <div className="mt-4 grid md:grid-cols-2 gap-3">
            <SheetTable title="Cities · 30 days" rows={data.cities.map((c) => [c.city, String(c.orders), money(c.revenue)])} heads={["City", "Orders", "Sales"]} page={readPage(q.city)} param="city" keep={q} />
            <SheetTable title="Products · 30 days" rows={data.products.map((p) => [p.title, String(p.units), money(p.revenue)])} heads={["Product", "Units", "Sales"]} page={readPage(q.prod)} param="prod" keep={q} />
          </div>
        </>
      ) : null}
        </>
      ) : null}
    </Shell>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <Card className="overflow-visible">
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="text-xl font-semibold mt-1 tabular-nums">{value}</p>
        <p className="text-xs text-muted-foreground mt-1">{sub}</p>
      </CardContent>
    </Card>
  );
}

function SheetTable({ title, heads, rows, page, param, keep }: { title: string; heads: string[]; rows: string[][]; page: number; param: string; keep: Record<string, string | undefined> }) {
  const list = slicePage(rows, page);
  return (
    <div>
      <Card className="py-0">
        <CardContent className="px-0">
          <p className="px-4 py-3 text-sm font-medium">{title}</p>
          <Table>
            <TableHeader>
              <TableRow>
                {heads.map((h, i) => (
                  <TableHead key={h} className={`${i ? "text-right" : ""}`}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.rows.map((row, ri) => (
                <TableRow key={`${ri}-${row[0]}`}>
                  {row.map((cell, i) => (
                    <TableCell key={i} className={`${i ? "text-right " : ""}`}>{cell}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pager {...list} href={(n) => pageHref("/ecom", keep, n, param)} />
    </div>
  );
}
