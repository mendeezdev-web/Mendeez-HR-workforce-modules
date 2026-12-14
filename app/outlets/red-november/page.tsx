import type { RetailSale, SaleShop } from "@/lib/types";
import { NavMenu } from "@/components/nav-menu";
import { FallbackNote } from "@/components/fallback-note";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedCodes, scopedShopsOrLeave } from "@/lib/access-shops";
import { dbConfigured } from "@/lib/api/gtech";
import { fallbackFor } from "@/lib/live/fallback-state";
import { combinedShop, getRetailSale } from "@/lib/live/retail-sale";
import { getShopTables } from "@/lib/live/red-november-tables";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(value: number | null | undefined) {
  if (value == null) return "—";
  return "Rs " + pkr.format(Math.round(value));
}

function rate(value: number | null | undefined) {
  return value == null ? "—" : `${value}%`;
}

function tone(value: number | null | undefined) {
  if (value == null) return "";
  return value >= 100 ? "text-emerald-700" : value >= 85 ? "text-amber-700" : "text-red-700";
}

export default async function OutletRedNovemberPage({ searchParams }: { searchParams: Promise<{ shop?: string }> }) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  // "All shops" (every shop this person may see, added up) is the default for anyone with more than one shop.
  const allView = shops.length > 1 && (!raw.shop || raw.shop === "all");
  const chosen = allView ? null : pickShop(shops, raw.shop);

  let data: RetailSale | null = null;
  let combined: SaleShop | undefined;
  let error = "";
  if (!dbConfigured()) error = "The GTech SQL login is not set. Red November numbers stay blank until it is.";
  else {
    try {
      data = await getRetailSale();
      if (!data) error = "The Red November sale setup is not available.";
      else if (allView) {
        // Head office adds up the whole board; anyone narrower gets a board of only their own shops.
        const codes = await scopedCodes(email);
        const board = codes ? await getRetailSale(codes) : data;
        if (board && board.shops.length) combined = combinedShop(board);
      }
    } catch {
      error = "GTech did not answer. Red November numbers are not shown.";
    }
  }

  const mine: SaleShop | undefined = allView ? combined : data?.shops.find((s) => s.code === chosen?.code);

  return (
    <Shell title="Red November" email={email}>
      <FallbackNote text={fallbackFor("red-november-tables")} />
      {shops.length > 1 ? (
        <div className="flex flex-wrap items-center gap-3">
          <NavMenu
            label="Shop"
            items={[
              { href: "/outlets/red-november?shop=all", label: `All shops (${shops.length})`, current: allView },
              ...shops.map((s) => ({ href: `/outlets/red-november?shop=${s.code}`, label: s.name, current: chosen?.code === s.code })),
            ]}
          />
        </div>
      ) : null}
      {error ? <p className="mt-4 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10">{error}</p> : null}
      {data && data.preview ? (
        <p className="mt-4 text-sm text-muted-foreground">Preview. The sale starts {data.launch}. Targets begin {data.from}.</p>
      ) : null}
      {data && !mine ? <p className="mt-4 text-sm text-muted-foreground">{allView ? "No Red November rows for your shops yet." : "No Red November row for this shop yet."}</p> : null}
      {data && mine ? (
        <>
          <ReadMore
            text={`${mine.name}${allView ? ", added up into one" : ""}${mine.rank ? ` · #${mine.rank} by pace of ${data.shops.length}` : ""}. Sales after returns, including GST. Gift-card redemptions are out.`}
            lines={2}
            className="mt-4 text-sm text-muted-foreground"
          />
          <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Today" value={money(mine.today.net)} detail={mine.today.target == null ? "No target yet" : `of ${money(mine.today.target)} · ${rate(mine.today.pct)}`} tone={tone(mine.today.pct)} />
            <Stat label="Yesterday" value={money(mine.yesterday.net)} detail={mine.yesterday.target == null ? "No target" : `of ${money(mine.yesterday.target)} · ${rate(mine.yesterday.pct)}`} tone={tone(mine.yesterday.pct)} />
            <Stat label="Month so far" value={money(mine.month.net)} detail={mine.month.target == null ? `${num.format(mine.month.bills)} bills` : `of ${money(mine.month.target)} · pace ${rate(mine.month.pace)}`} tone={tone(mine.month.pace)} />
            <Stat label="Need a day" value={money(mine.month.need)} detail="To hit the month target from here" />
            <Stat label="Average bill" value={money(mine.today.atv)} detail={mine.today.upt == null ? "Items a bill: —" : `${mine.today.upt} items a bill · ${num.format(mine.today.bills)} bills today`} />
            <Stat label="Red sold" value={num.format(mine.redSold)} detail={`Pieces still in shop ${num.format(mine.redLeft)}`} />
            <Stat label="Red sold %" value={rate(mine.sellThrough)} detail="Share of red stock sold since launch" />
            <Stat label="Zone split" value={mine.zones ? `Red ${mine.zones.red}%` : "—"} detail={mine.zones ? `Buy 2 Get 1 ${mine.zones.b2g1}% · Full ${mine.zones.full}%${mine.zones.other ? ` · Other ${mine.zones.other}%` : ""}` : "No zone data"} />
          </section>
          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Shops by pace</h2>
          <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  {["Rank", "Shop", "Today", "Month", "Pace", "Red sold %"].map((head, index) => (
                    <TableHead key={head} className={index > 1 ? "text-right" : undefined}>{head}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.shops.map((s) => (
                  <TableRow key={s.code} className={s.code === mine.code ? "bg-muted/50" : undefined}>
                    <TableCell>{s.rank ?? "—"}</TableCell>
                    <TableCell>{s.name}</TableCell>
                    <TableCell className="text-right">{money(s.today.net)}</TableCell>
                    <TableCell className="text-right">{money(s.month.net)}</TableCell>
                    <TableCell className={`text-right ${tone(s.month.pace)}`}>{rate(s.month.pace)}</TableCell>
                    <TableCell className="text-right">{rate(s.sellThrough)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}
      {chosen ? <TablesSection shop={chosen.code} /> : <p className="mt-8 text-sm text-muted-foreground">Pick a shop in the Shop menu to see its red tables.</p>}
    </Shell>
  );
}

// Which product sits on which red table, with its photo, price and what the warehouse is sending. Shop quantities are
// hidden until the stock count is ported (the legacy lock rule), and the warehouse incoming plan is not read live yet.
async function TablesSection({ shop }: { shop: string }) {
  const tables = await getShopTables(shop);
  if (!tables) return <p className="mt-8 text-sm text-muted-foreground">The Red November tables are not available right now. The note at the top says why.</p>;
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
              <div key={it.design} className="overflow-hidden rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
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
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}

function Stat({ label, value, detail, tone: toneClass }: { label: string; value: string; detail: string; tone?: string }) {
  return (
    <div className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-medium">{value}</div>
      <div className={`mt-1 text-sm text-muted-foreground ${toneClass || ""}`}>{detail}</div>
    </div>
  );
}
