import Link from "next/link";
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
import { getOutletFind } from "@/lib/live/outlet-find";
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

export default async function OutletFindPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; q?: string; page?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const data = await getOutletFind(shop.code, { q: raw.q, hideOwn: !!locked });
  const rows = slicePage(data.hits, readPage(raw.page));
  const query = { shop: shop.code, q: data.q || undefined };

  return (
    <Shell title="Find stock" email={email}>
      <ReadMore
        text={`Search a product to see how many pieces sit at each shop, the warehouse, and e-commerce. Quantities and sizes only. Defect, sampling, photoshoot, exhibition, and consignment locations are left out. Hangers and packaging are left out.${data.saved ? ` Stock as of ${savedLabel(data.saved)}.` : ""}${data.note ? ` ${data.note}` : ""}`}
        lines={2}
        className="mt-4 text-sm text-muted-foreground"
      />
      <form action="/outlets/find" className="mt-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="shop" value={shop.code} />
        <Label className="leading-normal font-normal">Search
          <Input name="q" defaultValue={data.q} placeholder="Barcode, product, design, colour" className="w-auto min-w-64" />
        </Label>
        <Button type="submit" variant="outline">Search</Button>
      </form>
      {data.short && data.q ? <p className="mt-4 text-sm text-muted-foreground">Type at least 3 characters.</p> : null}
      {data.error ? <Card className="mt-4"><CardContent>{data.error}</CardContent></Card> : null}
      {data.locked ? <Card className="mt-4"><CardContent>This shop’s own quantity is hidden until today’s stock count is closed. Other locations stay visible. <Link href={`/outlets/audit?shop=${shop.code}`} className="underline">Open the count</Link>.</CardContent></Card> : null}
      {!data.short && !data.error && data.q && !data.hits.length ? <p className="mt-4 text-sm text-muted-foreground">Nothing matches. Try a barcode, part of the product name, or a design number.</p> : null}
      {data.hits.length ? <p className="mt-4 text-sm text-muted-foreground">{data.truncated ? `${rows.total}+ matches (showing the first ${rows.total})` : `${rows.total} match${rows.total === 1 ? "" : "es"}`}.</p> : null}

      <div className="mt-3 flex flex-col gap-4">
        {rows.rows.map((hit) => (
          <Card key={hit.design}>
            <CardContent>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <p className="font-medium">{hit.name}</p>
                  <p className="text-sm text-muted-foreground">{hit.design}{hit.cat ? ` · ${hit.cat}` : ""}{hit.barcodes.length ? ` · ${hit.barcodes.join(", ")}` : ""}</p>
                </div>
                <p className="text-sm tabular-nums">{hit.places.some((place) => place.hidden) ? `${num.format(hit.total)} pieces at the other locations` : `${num.format(hit.total)} pieces in total`}</p>
              </div>
              <div className="mt-3 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Location</TableHead>
                      <TableHead className="text-right">Pieces</TableHead>
                      <TableHead>Sizes</TableHead>
                      <TableHead>Colours</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {hit.places.map((place) => (
                      <TableRow key={place.code}>
                        <TableCell>{place.mine ? <span className="font-medium">{place.name} (you)</span> : place.name}</TableCell>
                        <TableCell className="text-right">{place.hidden ? "Hidden" : num.format(place.pieces)}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{place.hidden ? "—" : place.sizes.map((size) => `${size.name} (${size.qty})`).join(" ") || "—"}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{place.hidden ? "—" : place.colours.map((colour) => `${colour.name} (${colour.qty})`).join(" ") || "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <Pager {...rows} href={(n) => pageHref("/outlets/find", query, n)} />
    </Shell>
  );
}
