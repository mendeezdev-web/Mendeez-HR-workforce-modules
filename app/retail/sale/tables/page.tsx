import { SHOPS } from "@/lib/constants";
import type { RetailShelf, ShelfProblem, ShelfShop } from "@/lib/types";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConfigured } from "@/lib/api/gtech";
import { getRetailShelf } from "@/lib/live/retail-shelf";
import { shopByCode } from "@/lib/shops";
import { retailShop } from "@/lib/access-shops";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const num = new Intl.NumberFormat("en-PK");
const STATUS: Record<ShelfProblem["status"], string> = {
  missing: "Not keyed",
  wrong: "Does not match",
  full: "Should be full price",
  noTicket: "No ticket price",
};

export default async function SaleTablesPage({
  searchParams,
}: {
  searchParams: Promise<{ area?: string; shop?: string; band?: string; page?: string; prob?: string }>;
}) {
  const email = await requireModule("retail");
  const q = await searchParams;
  let error = "";
  let data: RetailShelf | null = null;
  const { code: shop, shops: visibleShops, seesAll } = await retailShop(email, q.shop);
  if (!dbConfigured()) error = "The database login is not set.";
  else {
    try {
      data = await getRetailShelf(shop);
      if (!data) error = "The sale list is missing.";
    } catch (e) {
      error = e instanceof Error && e.message === "missing-db-env" ? "The database login is not set." : "GTech did not answer.";
    }
  }
  const area = data?.territories.some((row) => row.key === q.area) ? String(q.area) : "";
  const band = data?.offers.some((offer) => offer.code === q.band) || q.band === "B2G1" || q.band === "OW50" || q.band === "FULL" || q.band === "LAST" ? String(q.band) : "";
  const href = (next: { area?: string; shop?: string; band?: string }) => {
    const params = new URLSearchParams();
    const nextArea = next.area !== undefined ? next.area : area;
    const nextShop = next.shop !== undefined ? next.shop : shop;
    const nextBand = next.band !== undefined ? next.band : band;
    if (nextArea) params.set("area", nextArea);
    if (nextShop) params.set("shop", nextShop);
    if (nextBand) params.set("band", nextBand);
    const text = params.toString();
    return text ? `/retail/sale/tables?${text}` : "/retail/sale/tables";
  };

  return (
    <Shell title="Sale tables" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {data ? (
          <>
            <NavMenu
              label="Area"
              items={[
                { href: href({ area: "" }), label: "All shops", current: !area },
                ...data.territories.map((row) => ({ href: href({ area: row.key }), label: row.label, current: area === row.key })),
              ]}
            />
            <NavMenu
              label="Shop"
              items={[
                ...(seesAll ? [{ href: href({ shop: "" }), label: "All shops", current: !shop }] : []),
                ...visibleShops.map((row) => ({ href: href({ shop: row.code }), label: row.name, current: shop === row.code })),
              ]}
            />
          </>
        ) : null}
      </div>
      {error ? <p className="mt-4 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10">{error}</p> : null}
      {data ? <Board data={data} area={area} shop={shop} band={band} href={href} page={readPage(q.page)} probPage={readPage(q.prob)} /> : null}
    </Shell>
  );
}

function Board({
  data,
  area,
  shop,
  band,
  href,
  page,
  probPage,
}: {
  data: RetailShelf;
  area: string;
  shop: string;
  band: string;
  href: (next: { area?: string; shop?: string; band?: string }) => string;
  page: number;
  probPage: number;
}) {
  const shops = area ? data.shops.filter((row) => row.territory === area) : data.shops;
  const redPieces = shops.reduce((sum, row) => sum + row.redPieces, 0);
  const central = data.central.reduce((sum, qty) => sum + qty, 0);
  const thin = shops.filter((row) => row.redPieces < 100);
  const baskets = shops.filter((row) => row.lastPieces >= 30);
  const problems = slicePage(data.problems, probPage);
  const shown = data.items.filter((item) => !band || (band === "LAST" ? item.last : item.offer === band));
  const slice = slicePage(shown, page);
  const keep = { area: area || undefined, shop: shop || undefined, band: band || undefined };
  return (
    <>
      <p className="mt-4 text-sm text-muted-foreground">
        Pieces on hand, by the table on the sale list. Checked for {data.checkDay}. A card or voucher promotion does not count. Where more than one shelf offer is live, the deepest one is what the till charges. Online-only and held designs are not on a shop table.
      </p>
      <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Red pieces in these shops" value={num.format(redPieces)} detail={`${num.format(shops.reduce((sum, row) => sum + row.redDesigns, 0))} designs`} />
        <Stat label="Red pieces in the central warehouse" value={num.format(central)} detail={data.offers.map((offer, index) => `${offer.short} ${num.format(data.central[index] || 0)}`).join(" · ")} />
        <Stat label="Till matches the list" value={num.format(data.counts.ok)} detail="Designs" />
        <Stat label="Till does not match" value={num.format(data.counts.missing + data.counts.wrong + data.counts.full + data.counts.noTicket)} detail={`${num.format(data.counts.missing)} not keyed · ${num.format(data.counts.wrong)} wrong · ${num.format(data.counts.full)} still discounted · ${num.format(data.counts.noTicket)} no ticket`} />
      </section>
      {thin.length || baskets.length ? (
        <ul className="mt-4 list-disc space-y-1 pl-5 text-sm">
          {thin.map((row) => <li key={row.code}>{row.name}: {num.format(row.redPieces)} red pieces on hand. The tables will look thin.</li>)}
          {baskets.map((row) => <li key={row.code + "last"}>{row.name}: {num.format(row.lastPieces)} red designs are down to 1–3 pieces. Keep them in one basket.</li>)}
        </ul>
      ) : null}
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Ready, shop by shop</h2>
      <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Shop</TableHead>
              {data.offers.map((offer) => <TableHead key={offer.code} className="text-right">{offer.short}</TableHead>)}
              {["Red total", "Last-piece designs", "Buy 2 Get 1", "Old winter"].map((head) => <TableHead key={head} className="text-right">{head}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shops.map((row) => <ShopRow key={row.code} row={row} />)}
          </TableBody>
        </Table>
      </div>
      {shop ? (
        <>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">{SHOPS.find((row) => row.code === shop)?.name} · on the tables</h2>
          <div className="mt-2">
            <NavMenu
              label="Table"
              items={[
                { href: href({ band: "" }), label: "All", current: !band },
                ...data.offers.map((offer) => ({ href: href({ band: offer.code }), label: offer.short, current: band === offer.code })),
                { href: href({ band: "B2G1" }), label: "Buy 2 Get 1", current: band === "B2G1" },
                { href: href({ band: "OW50" }), label: "Old winter", current: band === "OW50" },
                { href: href({ band: "FULL" }), label: "Full price", current: band === "FULL" },
                { href: href({ band: "LAST" }), label: "Last pieces", current: band === "LAST" },
              ]}
            />
          </div>
          <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  {["Design", "Product", "Table", "Pieces", "Sizes"].map((head, index) => (
                    <TableHead key={head} className={index === 3 ? "text-right" : undefined}>{head}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {slice.rows.length ? slice.rows.map((item) => (
                  <TableRow key={item.design}>
                    <TableCell>{item.design}</TableCell>
                    <TableCell>{item.name || "—"}{item.category ? <div className="text-xs text-muted-foreground">{item.category}</div> : null}</TableCell>
                    <TableCell>{item.last ? "Last pieces · " : ""}{item.label}</TableCell>
                    <TableCell className="text-right">{num.format(item.pieces)}</TableCell>
                    <TableCell>{item.sizes || "—"}</TableCell>
                  </TableRow>
                )) : (
                  <TableRow><TableCell colSpan={5} className="text-muted-foreground">Nothing on this table.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <Pager {...slice} href={(n) => pageHref("/retail/sale/tables", { ...keep, prob: probPage > 1 ? String(probPage) : undefined }, n)} />
        </>
      ) : <p className="mt-3 text-sm text-muted-foreground">Pick a shop to see the designs on each table.</p>}
      <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Till check</h2>
      <p className="mt-1 text-sm text-muted-foreground">Every design on the sale list against the promotions keyed for {data.checkDay}. A design whose ticket is already at the table price needs no promotion.</p>
      {data.promos.map((promo) => (
        <p key={promo.entry} className="mt-2 text-sm text-amber-700">
          {num.format(promo.designs)} designs are still on promotion {promo.entry}{promo.name ? ` “${promo.name}”` : ""}{promo.type ? ` (${promo.type}` : ""}{promo.ends ? `, ends ${promo.ends}` : ""}{promo.type ? ")" : ""}. End it, or take these designs off it.
        </p>
      ))}
      <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Design", "Product", "On the list", "Till", "Pieces"].map((head, index) => (
                <TableHead key={head} className={index === 4 ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {problems.rows.length ? problems.rows.map((row) => (
              <TableRow key={row.design}>
                <TableCell>{row.design}</TableCell>
                <TableCell>{row.name || "—"}</TableCell>
                <TableCell>{row.list}</TableCell>
                <TableCell>{STATUS[row.status]}{row.till ? ` · ${row.till}` : ""}</TableCell>
                <TableCell className="text-right">{num.format(row.pieces)}</TableCell>
              </TableRow>
            )) : (
              <TableRow><TableCell colSpan={5} className="text-emerald-700">Every design matches the list.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <Pager {...problems} href={(n) => pageHref("/retail/sale/tables", { ...keep, page: page > 1 ? String(page) : undefined }, n, "prob")} />
    </>
  );
}

function ShopRow({ row }: { row: ShelfShop }) {
  return (
    <TableRow>
      <TableCell>
        <Link href={`/retail/sale/tables?shop=${row.code}`} className="underline">{row.name}</Link>
      </TableCell>
      {row.pieces.map((qty, index) => <TableCell key={index} className="text-right">{num.format(qty)}</TableCell>)}
      <TableCell className="text-right">{num.format(row.redPieces)}</TableCell>
      <TableCell className="text-right">{num.format(row.lastPieces)}</TableCell>
      <TableCell className="text-right">{num.format(row.b2g1)}</TableCell>
      <TableCell className="text-right">{num.format(row.oldWinter)}</TableCell>
    </TableRow>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-medium">{value}</div>
      <div className="mt-1 text-sm text-muted-foreground">{detail}</div>
    </div>
  );
}
