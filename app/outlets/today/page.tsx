import type { SaleShop } from "@/lib/types";
import { Suspense } from "react";
import { BlockLoading } from "@/components/block-loading";
import { NavMenu } from "@/components/nav-menu";
import { FallbackNote } from "@/components/fallback-note";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { SaleByShop, SaleShopCard } from "@/components/sale-board";
import { BigLinks, Checklist, ShopToday } from "@/components/today";
import { Card, CardContent } from "@/components/ui/card";
import { requireModule } from "@/lib/access";
import { canSeeShop, pickShop, scopedCodes, scopedShopsOrLeave } from "@/lib/access-shops";
import { dbConfigured } from "@/lib/api/gtech";
import { fallbackFor } from "@/lib/live/fallback-state";
import { combinedShop, getRetailSale } from "@/lib/live/retail-sale";
import { getShopTables } from "@/lib/live/red-november-tables";
import { getShopChecklist, getTodayBoard } from "@/lib/live/today";
import type { TodayBoard } from "@/lib/types";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(value: number | null | undefined) {
  if (value == null) return "—";
  return "Rs " + pkr.format(Math.round(value));
}

// Today for the shops: the home page of every shop login. The board and the checklist run on the calendar; the sale's own
// parts come under them, only while a campaign is live.
export default async function OutletTodayPage({ searchParams }: { searchParams: Promise<{ shop?: string }> }) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  // sales figures: a regional manager sees both territories here, as in the old app
  const shops = await scopedShopsOrLeave(email, true);
  // "All shops" (every shop this person may see, added up) is the default for anyone with more than one shop.
  const allView = shops.length > 1 && (!raw.shop || raw.shop === "all");
  const chosen = allView ? null : pickShop(shops, raw.shop);
  const name = chosen ? chosen.name : `All shops (${shops.length})`;
  const configured = dbConfigured();
  // started before the header is drawn, so its refresh button knows the feeds
  const board = configured ? getTodayBoard(chosen ? [chosen.code] : shops.map((s) => s.code)) : null;

  return (
    <Shell title="Today" email={email}>
      {shops.length > 1 ? (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <NavMenu
            label="Shop"
            items={[
              { href: "/outlets/today?shop=all", label: `All shops (${shops.length})`, current: allView },
              ...shops.map((s) => ({ href: `/outlets/today?shop=${s.code}`, label: s.name, current: chosen?.code === s.code })),
            ]}
          />
        </div>
      ) : null}
      {board ? (
        <Suspense key={chosen?.code || "all"} fallback={<BlockLoading label="Today's sales" kind="dashboard" />}>
          <BoardPart board={board} name={name} checkShop={chosen && (await canSeeShop(email, chosen.code)) ? chosen.code : null} />
        </Suspense>
      ) : (
        <Card><CardContent>The GTech SQL login is not set. The numbers stay blank until it is.</CardContent></Card>
      )}
      {chosen ? <BigLinks links={[{ href: `/outlets?shop=${chosen.code}`, label: "My Outlet" }, { href: `/outlets/reports?shop=${chosen.code}`, label: "Shop reports" }]} /> : null}
      {configured ? (
        <Suspense fallback={null}>
          <SalePart email={email} chosen={chosen?.code || null} />
        </Suspense>
      ) : null}
    </Shell>
  );
}

async function BoardPart({ board, name, checkShop }: { board: Promise<TodayBoard>; name: string; checkShop: string | null }) {
  return (
    <ShopToday
      board={await board}
      name={name}
      shopHref={(code) => `/outlets/today?shop=${code}`}
      checklist={
        checkShop ? (
          <Suspense fallback={<BlockLoading label="Today's checklist" kind="tiles" />}>
            <ChecklistPart code={checkShop} />
          </Suspense>
        ) : null
      }
    />
  );
}

async function ChecklistPart({ code }: { code: string }) {
  return <Checklist lines={await getShopChecklist(code)} />;
}

/** The sale's banner, zone split, table of shops and red tables. Nothing at all when no sale is on; the zones and red tables
 *  only when they were set up for that sale. */
async function SalePart({ email, chosen }: { email: string; chosen: string | null }) {
  const data = await getRetailSale().catch(() => null);
  if (!data) return <p className="mt-8 text-sm text-muted-foreground">The sale setup is not available. If a sale is on, its tables are not shown.</p>;
  if (!data.sale.live) return null;
  let mine: SaleShop | undefined = data.shops.find((s) => s.code === chosen);
  if (!chosen) {
    // Head office adds up the whole board; anyone narrower gets a board of only their own shops.
    const codes = await scopedCodes(email, true);
    const board = codes ? await getRetailSale(codes).catch(() => null) : data;
    if (board?.shops.length) mine = combinedShop(board);
  }
  return (
    <>
      <FallbackNote text={fallbackFor("red-november-tables")} />
      {mine ? <SaleShopCard data={data} shop={mine} /> : null}
      <SaleByShop shops={data.shops} live={data.sale.tables} highlight={mine?.code} />
      {!data.sale.tables ? null : chosen ? <TablesSection shop={chosen} /> : <p className="mt-8 text-sm text-muted-foreground">Pick a shop in the Shop menu to see its red tables.</p>}
    </>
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
