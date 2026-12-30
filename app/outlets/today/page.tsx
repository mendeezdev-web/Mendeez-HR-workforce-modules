import { Suspense } from "react";
import type { RetailSale, SaleShop } from "@/lib/types";
import { BlockLoading } from "@/components/block-loading";
import { NavMenu } from "@/components/nav-menu";
import { FallbackNote } from "@/components/fallback-note";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { SaleByShop, SaleShopCard, SaleStopped } from "@/components/sale-board";
import { Card, CardContent } from "@/components/ui/card";
import { requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedCodes, scopedShopsOrLeave } from "@/lib/access-shops";
import { dbConfigured } from "@/lib/api/gtech";
import { fallbackFor } from "@/lib/live/fallback-state";
import { combinedShop, getRetailSale } from "@/lib/live/retail-sale";
import { getShopTables } from "@/lib/live/red-november-tables";
import { campaignLive } from "@/lib/sale-campaign";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(value: number | null | undefined) {
  if (value == null) return "—";
  return "Rs " + pkr.format(Math.round(value));
}


export default async function OutletTodayPage({ searchParams }: { searchParams: Promise<{ shop?: string }> }) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  // sales figures: a regional manager sees both territories here, as in the old app
  const shops = await scopedShopsOrLeave(email, true);
  // "All shops" (every shop this person may see, added up) is the default for anyone with more than one shop.
  const allView = shops.length > 1 && (!raw.shop || raw.shop === "all");
  const chosen = allView ? null : pickShop(shops, raw.shop);

  let data: RetailSale | null = null;
  let combined: SaleShop | undefined;
  let error = "";
  if (!dbConfigured()) error = "The GTech SQL login is not set. The numbers stay blank until it is.";
  else {
    try {
      data = await getRetailSale();
      if (!data) error = "The sale setup is not available.";
      else if (allView) {
        // Head office adds up the whole board; anyone narrower gets a board of only their own shops.
        const codes = await scopedCodes(email, true);
        const board = codes ? await getRetailSale(codes) : data;
        if (board && board.shops.length) combined = combinedShop(board);
      }
    } catch {
      error = "GTech did not answer. The numbers are not shown.";
    }
  }

  // The red tables belong to the campaign: with none live (or its setup unread) the page leaves them out.
  const live = data ? campaignLive(data) : false;
  const mine: SaleShop | undefined = allView ? combined : data?.shops.find((s) => s.code === chosen?.code);

  return (
    <Shell title="Today" email={email}>
      {shops.length > 1 ? (
        <div className="flex flex-wrap items-center gap-3">
          <NavMenu
            label="Shop"
            items={[
              { href: "/outlets/today?shop=all", label: `All shops (${shops.length})`, current: allView },
              ...shops.map((s) => ({ href: `/outlets/today?shop=${s.code}`, label: s.name, current: chosen?.code === s.code })),
            ]}
          />
        </div>
      ) : null}
      {error ? <Card className="mt-4"><CardContent>{error}</CardContent></Card> : null}
      {data ? <SaleStopped data={data} /> : null}
      {data && !mine ? <p className="mt-4 text-sm text-muted-foreground">{allView ? "No figures for your shops yet." : "No figures for this shop yet."}</p> : null}
      {data && mine ? (
        <>
          <SaleShopCard data={data} shop={mine} ranked={data.shops.filter((s) => s.rank).length} />
          <SaleByShop shops={data.shops} live={live} highlight={mine.code} />
        </>
      ) : null}
      {/* shown only while a sale is live; the tables load on their own, so the sales figures above never wait for them */}
      {!live ? null : chosen ? (
        <Suspense key={chosen.code} fallback={<BlockLoading label="Red tables" />}>
          <TablesSection shop={chosen.code} />
        </Suspense>
      ) : <p className="mt-8 text-sm text-muted-foreground">Pick a shop in the Shop menu to see its red tables.</p>}
    </Shell>
  );
}

// Which product sits on which red table, with its photo, price and what the warehouse is sending. Shop quantities are
// hidden until the stock count is ported (the legacy lock rule), and the warehouse incoming plan is not read live yet.
async function TablesSection({ shop }: { shop: string }) {
  const tables = await getShopTables(shop);
  if (!tables) {
    return (
      <div className="mt-8">
        <FallbackNote text={fallbackFor("red-november-tables") || "The red tables are not available right now."} />
      </div>
    );
  }
  return (
    <section className="mt-8">
      <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Your red tables</h2>
      <ReadMore
        text={`Photos and offers. Your own quantities are hidden until the daily stock count is in, and pieces on the way from the warehouse are not read live yet, so they are not shown. Updated ${tables.generated || "—"}.`}
        lines={2}
        className="mt-1 text-sm text-muted-foreground"
      />
      {tables.groups.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No red table products for this shop yet.</p> : null}
      {tables.groups.map((g) => (
        <div key={g.offer} className="mt-4">
          <h3 className="text-sm font-medium">{g.label} <span className="font-normal text-muted-foreground">· {num.format(g.items.length)} designs{g.coming ? ` · +${num.format(g.coming)} coming` : ""}</span></h3>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {g.items.map((it) => (
              <Card key={it.design} className="py-0">
                <CardContent className="px-0">
                  {it.img ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img loading="lazy" alt="" src={`${it.img}${it.img.includes("?") ? "&" : "?"}width=300`} className="aspect-square w-full object-cover" />
                  ) : (
                    <div className="flex aspect-square w-full items-center justify-center p-2 text-center text-xs text-muted-foreground">{it.name}<br />no photo</div>
                  )}
                  <div className="p-2">
                    <div className="text-sm font-medium leading-tight">{it.name}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">{it.category} · {money(it.price)}</div>
                    {it.coming ? <div className="mt-1 text-xs text-emerald-700">+{num.format(it.coming)} {it.coming_status === "on_the_way" ? "on the way" : "coming from warehouse"}</div> : null}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
