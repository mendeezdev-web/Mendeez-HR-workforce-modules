import { BONUS_LABEL, BONUS_VIEWS } from "@/lib/constants";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { bonusHref, getOutletBonus } from "@/lib/live/outlet-bonus";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");

function savedLabel(stamp: string) {
  const day = stamp.slice(0, 10);
  if (!day) return stamp;
  const label = new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const time = stamp.slice(11, 16);
  return time ? `${label} ${time}` : label;
}

function pieces(value: number) {
  return value ? num.format(value) : "—";
}

export default async function OutletBonusPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; view?: string; q?: string; page?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const data = await getOutletBonus(shop.code, { view: raw.view, q: raw.q, hideOwn: !!locked });
  const rows = slicePage(data.rows, readPage(raw.page));
  const query = { shop: shop.code, view: data.view === "all" ? undefined : data.view, q: data.q || undefined };

  return (
    <Shell title="Bonus stock" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/bonus?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : null}
      </div>
      <ReadMore
        text={`${shop.name}. Old-stock designs, and where the pieces sit. Sell what is already on this floor first. Most of the rest is at the warehouse.${data.ended && data.endedOn ? ` The extra on these designs ended on ${savedLabel(data.endedOn)}. The list stays so the stock can still be found.` : ""} Defect, sampling, photoshoot, and consignment stock is left out. Quantities and sizes only.${data.stockAsOf ? ` Stock as of ${savedLabel(data.stockAsOf)}.` : ""}${data.withStock != null && data.listed != null ? ` ${num.format(data.withStock)} of ${num.format(data.listed)} listed products have stock a shop can get.` : ""}`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
      {data.error ? <Card className="mt-4"><CardContent><ReadMore text={data.error} lines={2} /></CardContent></Card> : null}
      {data.locked ? <Card className="mt-4"><CardContent>This shop’s own quantity is hidden until today’s stock count is closed. The warehouse and the other locations stay visible. <Link href={`/outlets/audit?shop=${shop.code}`} className="underline">Open the count</Link>.</CardContent></Card> : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Products</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{data.withStock == null ? "—" : num.format(data.withStock)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">In this shop</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{data.locked ? "Hidden" : num.format(data.mine)}</p>
            <p className="mt-1 text-sm text-muted-foreground">{data.locked ? "Until today’s count is closed" : "Already on the floor"}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">At the warehouse</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.warehouse)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">At e-commerce</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.ecom)}</p>
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Show" items={BONUS_VIEWS.map((view) => ({ href: bonusHref(shop.code, { view, q: data.q }), label: BONUS_LABEL[view], current: data.view === view }))} />
      </div>
      <form action="/outlets/bonus" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="shop" value={shop.code} />
        {data.view !== "all" ? <input type="hidden" name="view" value={data.view} /> : null}
        <Label className="leading-normal font-normal">Search <Input name="q" defaultValue={data.q} placeholder="Design, name, category" className="w-auto" /></Label>
        <Button type="submit" variant="outline">Search</Button>
      </form>
      <ReadMore text={`${rows.total} of ${data.withStock == null ? "—" : num.format(data.withStock)} products. Stock moves during the day. Confirm with the holding location before promising a customer.`} lines={2} className="mt-3 text-sm text-muted-foreground" />

      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="text-right">In this shop</TableHead>
              <TableHead className="text-right">Warehouse</TableHead>
              <TableHead className="text-right">E-commerce</TableHead>
              <TableHead className="text-right">Other shops</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Warehouse sizes</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.design}>
                <TableCell>
                  <span className="flex items-center gap-2">
                    {row.img ? <img src={row.img} alt="" className="h-10 w-10 rounded-md object-cover" /> : null}
                    <span>
                      <span className="font-medium">{row.name}</span>
                      <span className="block text-muted-foreground">{row.design}{row.cat ? ` · ${row.cat}` : ""} · <Link href={`/outlets/find?shop=${shop.code}&q=${encodeURIComponent(row.design)}`} className="underline">Sizes</Link></span>
                    </span>
                  </span>
                </TableCell>
                <TableCell className="text-right">{row.mineHidden ? "Hidden" : pieces(row.mine)}</TableCell>
                <TableCell className="text-right">{pieces(row.warehouse)}</TableCell>
                <TableCell className="text-right">{pieces(row.ecom)}</TableCell>
                <TableCell className="text-right">{pieces(row.other)}</TableCell>
                <TableCell className="text-right font-medium">{num.format(row.total)}</TableCell>
                <TableCell className="text-sm text-muted-foreground">{row.warehouseSizes.map((size) => `${size.name} (${size.qty})`).join(" ") || "—"}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">Nothing in this view.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/outlets/bonus", query, n)} />
    </Shell>
  );
}
