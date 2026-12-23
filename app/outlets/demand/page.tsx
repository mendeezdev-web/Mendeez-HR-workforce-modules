import { DEMAND_ERROR_TEXT, DEMAND_KINDS, DEMAND_KIND_LABEL, DEMAND_STATUS, DEMAND_VIEWS, DEMAND_VIEW_LABEL, RAISED, RAISE_KIND } from "@/lib/constants";
import Link from "next/link";
import { BarcodeDemand } from "@/components/barcode-demand";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { cancelDemand, markDemandReceived, raiseDemand } from "@/lib/actions/outlet-demand";
import { demandHref, getOutletDemand } from "@/lib/live/outlet-demand";
import { shopByCode } from "@/lib/shops";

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
  searchParams: Promise<{ shop?: string; view?: string; kind?: string; page?: string; e?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const data = await getOutletDemand(shop.code, raw);
  const rows = slicePage(data.rows, readPage(raw.page));
  const query = { shop: shop.code, view: data.view === "open" ? undefined : data.view, kind: data.kind === "all" ? undefined : data.kind };
  const flag = raw.e ? (RAISED[raw.e] ?? DEMAND_ERROR_TEXT[raw.e] ?? "") : "";
  const flagOk = raw.e === "raised" || raw.e === "raised-cut" || raw.e === "moved";

  return (
    <Shell title="Demand" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/demand?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : null}
      </div>
      <ReadMore text={`${shop.name}. Stock the shop has asked the warehouse for, and shop supplies. A demand stays open until the shop marks it received. Open means requested, approved, or on the way. Shop supplies can be asked for below, and a request not yet approved can be cancelled. Stock is asked for on the stock page, or by uploading a list of barcodes. Only what the warehouse holds can be asked for.`} lines={3} className="mt-4 text-sm text-muted-foreground" />
      {flag ? <Alert variant={flagOk ? "success" : "error"} className="mt-4"><AlertDescription className="text-inherit">{flag}</AlertDescription></Alert> : null}
      {data.error ? <Card className="mt-4"><CardContent><ReadMore text={data.error} lines={2} /></CardContent></Card> : null}

      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
        <Link href={`/outlets/demand/stock?shop=${shop.code}`} className="underline">Ask for stock (designs and sizes)</Link>
        <BarcodeDemand shop={shop.code} shopName={shop.name} />
      </div>
      <form action={raiseDemand} className="mt-4">
        <Card>
          <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
            <p className="text-sm font-medium sm:col-span-2 xl:col-span-6">Ask the warehouse for shop supplies</p>
            <input type="hidden" name="shop" value={shop.code} />
            <input type="hidden" name="kind" value={RAISE_KIND} />
            <div className="grid gap-2 sm:col-span-2">
              <Label htmlFor="item">What you need *</Label>
              <Input id="item" name="item" required maxLength={180} placeholder="Tissue rolls, shopping bags, price tags" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="qty">Quantity *</Label>
              <Input id="qty" name="qty" inputMode="numeric" required defaultValue="1" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="unit">Unit</Label>
              <Input id="unit" name="unit" maxLength={20} placeholder="packs, pcs" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="priority">Priority</Label>
              <NativeSelect id="priority" name="priority" defaultValue="normal">
                <NativeSelectOption value="normal">Normal</NativeSelectOption>
                <NativeSelectOption value="urgent">Urgent</NativeSelectOption>
              </NativeSelect>
            </div>
            <div className="grid gap-2 sm:col-span-2 xl:col-span-6">
              <Label htmlFor="note">Note (optional)</Label>
              <Textarea id="note" name="note" rows={2} maxLength={240} />
            </div>
            <div className="sm:col-span-2 xl:col-span-6">
              <Button type="submit">Send request</Button>
            </div>
          </CardContent>
        </Card>
      </form>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Open</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.open)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Requested</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.requested)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Approved or on the way</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.approved + data.onWay)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Closed</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.closed)}</p>
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Show" items={DEMAND_VIEWS.map((view) => ({ href: demandHref(shop.code, { view, kind: data.kind }), label: DEMAND_VIEW_LABEL[view], current: data.view === view }))} />
        <NavMenu label="Kind" items={DEMAND_KINDS.map((kind) => ({ href: demandHref(shop.code, { view: data.view, kind }), label: DEMAND_KIND_LABEL[kind], current: data.kind === kind }))} />
      </div>
      <p className="mt-3 text-sm text-muted-foreground">{rows.total} in this view.</p>

      <div className="mt-3 flex flex-col gap-3">
        {rows.rows.map((row) => (
          <Card key={row.id}>
            <CardContent>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{row.title}{row.urgent ? <span className="ml-2 text-sm text-red-700">Urgent</span> : null}</p>
                  <p className="text-sm text-muted-foreground">{row.detail || (row.kind === "stock" ? "Stock" : "Shop supplies")} · #{row.id} · {when(row.created)} · {row.asked ? `${num.format(row.asked)} asked` : ""}</p>
                  {row.note ? <ReadMore text={`Note: ${row.note}`} lines={2} className="mt-1 text-sm" /> : null}
                  {row.warehouse ? <p className="mt-1 text-sm">Warehouse: {row.warehouse}</p> : null}
                  {row.transfer ? <p className="mt-1 text-sm text-muted-foreground">Transfer {row.transfer}</p> : null}
                </div>
                <div className="flex flex-col items-end gap-2">
                  <p className={`text-sm font-medium ${tone(row.status)}`}>{DEMAND_STATUS[row.status] || row.status}</p>
                  {row.status === "on_way" ? (
                    <form action={markDemandReceived}>
                      <input type="hidden" name="id" value={row.id} />
                      <input type="hidden" name="seen" value={row.version} />
                      <input type="hidden" name="shop" value={shop.code} />
                      <Button type="submit" variant="outline" size="sm">Mark received</Button>
                    </form>
                  ) : null}
                  {row.status === "requested" ? (
                    <form action={cancelDemand}>
                      <input type="hidden" name="id" value={row.id} />
                      <input type="hidden" name="seen" value={row.version} />
                      <input type="hidden" name="shop" value={shop.code} />
                      <Button type="submit" variant="outline" size="sm">Cancel request</Button>
                    </form>
                  ) : null}
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
        {!rows.total ? <Card><CardContent className="text-muted-foreground">{data.view === "open" ? "Nothing is waiting for this shop." : "Nothing in this view."}</CardContent></Card> : null}
      </div>
      <Pager {...rows} href={(n) => pageHref("/outlets/demand", query, n)} />
    </Shell>
  );
}
