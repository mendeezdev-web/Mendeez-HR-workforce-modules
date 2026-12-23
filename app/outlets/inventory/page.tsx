import { INVENTORY_OFFERS, INVENTORY_OFFER_LABEL, INVENTORY_STAGES, STAGE_LABEL } from "@/lib/constants";
import type { InventoryStage } from "@/lib/types";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { getOutletInventory, inventoryHref } from "@/lib/live/outlet-inventory";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(value: number) {
  return value ? "Rs " + pkr.format(Math.round(value)) : "—";
}

function savedLabel(stamp: string) {
  const day = stamp.slice(0, 10);
  if (!day) return "";
  const label = new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const time = stamp.slice(11, 16);
  return time ? `${label} ${time}` : label;
}

export default async function OutletInventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; offer?: string; stage?: string; cat?: string; q?: string; sort?: string; page?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const data = await getOutletInventory(shop.code, raw);
  const rows = slicePage(data.rows, readPage(raw.page));
  const filter = { offer: data.offer, stage: data.stage, cat: data.cat, q: data.q, sort: data.sort };
  const href = (next: Partial<typeof filter>) => inventoryHref(shop.code, { ...filter, ...next });
  const query = { shop: shop.code, offer: data.offer === "all" ? undefined : data.offer, stage: data.stage === "all" ? undefined : data.stage, cat: data.cat || undefined, q: data.q || undefined, sort: data.sort === "oh" ? undefined : data.sort };

  return (
    <Shell title="Inventory" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/inventory?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : null}
      </div>
      <ReadMore
        text={`${shop.name}. What is in this shop now, split by today’s offer: Buy 2 Get 1 on one side, full price on the other. Fast and medium should stay stocked. Slow should be pushed. Dead has had no sale here in 90 days. New arrival reached this shop in the last 30 days.${data.saved ? ` Saved ${savedLabel(data.saved)}.` : ""} Cost is not on this page.`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
      {data.error ? <Card className="mt-4"><CardContent><ReadMore text={data.error} lines={2} /></CardContent></Card> : null}
      {data.locked ? <Card className="mt-4"><CardContent>Quantities for this shop are hidden until today’s stock count is closed. <Link href={`/outlets/audit?shop=${shop.code}`} className="underline">Open the count</Link>.</CardContent></Card> : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {INVENTORY_OFFERS.map((offer) => (
          <Link key={offer} href={href({ offer, stage: "all", cat: "" })} className="rounded-xl">
            <Card className={data.offer === offer ? "h-full bg-primary text-primary-foreground" : "h-full"}>
              <CardContent>
                <p className="text-xs uppercase tracking-wide opacity-70">{INVENTORY_OFFER_LABEL[offer]}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{data.offers[offer]?.designs || 0}</p>
                <p className="mt-1 text-sm opacity-70">{data.locked ? "designs" : `${num.format(data.offers[offer]?.pieces || 0)} pieces`}</p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <NavMenu label="Status" items={INVENTORY_STAGES.filter((stage) => stage === "all" || data.stages[stage]).map((stage) => ({ href: href({ stage: stage as InventoryStage }), label: `${STAGE_LABEL[stage]} ${data.stages[stage]?.designs ?? 0}`, current: data.stage === stage }))} />
        <NavMenu label="Sort" items={[["oh", "On hand"], ["s30", "Sold 30 days"], ["s90", "Sold 90 days"], ["price", "Price"], ["stage", "Status"]].map(([id, name]) => ({ href: href({ sort: id }), label: name, current: data.sort === id }))} />
      </div>
      <form action="/outlets/inventory" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="shop" value={shop.code} />
        {data.offer !== "all" ? <input type="hidden" name="offer" value={data.offer} /> : null}
        {data.stage !== "all" ? <input type="hidden" name="stage" value={data.stage} /> : null}
        {data.sort !== "oh" ? <input type="hidden" name="sort" value={data.sort} /> : null}
        <Label className="leading-normal font-normal">Category
          <NativeSelect name="cat" defaultValue={data.cat}>
            <NativeSelectOption value="">All</NativeSelectOption>
            {data.categories.map((cat) => <NativeSelectOption key={cat.name} value={cat.name}>{cat.name} ({cat.n})</NativeSelectOption>)}
          </NativeSelect>
        </Label>
        <Label className="leading-normal font-normal">Search <Input name="q" defaultValue={data.q} placeholder="Design, name, colour, size" className="w-auto" /></Label>
        <Button type="submit" variant="outline">Apply</Button>
      </form>
      <p className="mt-3 text-sm text-muted-foreground">{rows.total} designs{data.locked ? "" : ` · ${num.format(data.rows.reduce((sum, row) => sum + row.oh, 0))} pieces`}.</p>

      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="text-right">On hand</TableHead>
              <TableHead className="text-right">Price</TableHead>
              <TableHead>Sizes</TableHead>
              <TableHead className="text-right">Sold 30d</TableHead>
              <TableHead className="text-right">Sold 90d</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.rows.map((row) => (
              <TableRow key={row.design + row.sku}>
                <TableCell>
                  {row.name}
                  <span className="ml-2 text-xs">{row.disc === "sale" ? "Sale" : row.disc === "b2g1" ? "Buy 2 Get 1" : "Full price"}{row.arr != null && row.arr <= 30 ? " · New" : ""}</span>
                  <span className="block text-muted-foreground">{row.design}{row.cat ? ` · ${row.cat}` : ""}{row.sku ? ` · ${row.sku}` : ""}</span>
                </TableCell>
                <TableCell className="text-right">{data.locked ? "Hidden" : num.format(row.oh)}</TableCell>
                <TableCell className="text-right">{row.disc === "sale" && row.now > 0 ? <><span className="font-medium">{money(row.now)}</span><span className="block text-muted-foreground line-through">{money(row.price)}</span></> : money(row.price)}</TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {data.locked ? "—" : row.colours.length ? row.colours.map((colour) => <span key={colour.c} className="block">{colour.c}: {colour.sizes.map((size) => `${size.s} (${size.q})`).join(" ")}</span>) : row.sizes.map((size) => `${size.s} (${size.q})`).join(" ") || "—"}
                </TableCell>
                <TableCell className="text-right">{num.format(row.s30)}</TableCell>
                <TableCell className="text-right">{num.format(row.s90)}</TableCell>
                <TableCell className={row.stage === "dead" ? "text-red-700" : row.stage === "slow" ? "text-amber-700" : row.stage === "fast" ? "text-emerald-700" : ""}>{STAGE_LABEL[row.stage] || row.stage}</TableCell>
              </TableRow>
            ))}
            {!rows.total ? <TableRow><TableCell colSpan={7} className="text-muted-foreground">Nothing in this view.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...rows} href={(n) => pageHref("/outlets/inventory", query, n)} />
    </Shell>
  );
}
