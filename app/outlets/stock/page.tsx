import { OUTLET_STOCK_LABEL, OUTLET_STOCK_VIEWS, OUTLET_STOCK_WINS, OUTLET_WIN_LABEL, PAGE_KEY, STOCK_BANDS } from "@/lib/constants";
import type { DesignLine, OutletStockView, OutletStockWin } from "@/lib/types";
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
import { getOutletStock, outletStockHref } from "@/lib/live/outlet-stock";
import { shopByCode } from "@/lib/shops";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return "Rs " + pkr.format(Math.round(value));
}

function whole(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return num.format(Math.round(value));
}

function pct(part: number, total: number) {
  if (!total) return "—";
  return ((part / total) * 100).toFixed(1) + "%";
}

function dayLabel(stamp: string) {
  const day = stamp.slice(0, 10);
  if (!day) return "—";
  const label = new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const time = stamp.length > 10 ? stamp.slice(11, 16) : "";
  return time ? `${label} ${time}` : label;
}

function toneClass(tone: string) {
  if (tone === "up") return "font-medium text-emerald-700";
  if (tone === "down") return "font-medium text-red-700";
  if (tone === "warn") return "font-medium text-amber-700";
  return tone === "muted" ? "text-muted-foreground" : "";
}

export default async function OutletStockPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const data = await getOutletStock(shop.code, raw);
  const q = data.query;
  const href = (next: { view?: OutletStockView; win?: OutletStockWin; shop?: string }) => outletStockHref(q, next);
  const query = {
    shop: shop.code,
    view: q.view === "stock" ? undefined : q.view,
    win: q.win === "d28" ? undefined : q.win,
    cat: q.cat || undefined,
    status: q.status || undefined,
    q: q.q || undefined,
    n: q.n === 10 ? undefined : String(q.n),
    by: q.by === "cat" ? undefined : q.by,
  };

  return (
    <Shell title="Stock reports" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        <NavMenu label="Report" items={OUTLET_STOCK_VIEWS.map((id) => ({ href: href({ view: id }), label: OUTLET_STOCK_LABEL[id], current: id === q.view }))} />
        <NavMenu label="Sales period" items={OUTLET_STOCK_WINS.map((id) => ({ href: href({ win: id }), label: OUTLET_WIN_LABEL[id], current: id === q.win }))} />
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: href({ shop: item.code }), label: item.name, current: item.code === shop.code }))} /> : null}
      </div>
      <ReadMore
        text={`${shop.name}. Sellable pieces only: B-grade, samples, and packaging are out. Pieces sold are net of returns and include free pieces, because those pieces left the shelf. Values are at selling price. Cost is not on this page.${data.asOf ? ` Stock is the balance saved ${dayLabel(data.asOf)}.` : ""}${data.winFrom ? ` ${data.winLabel} starts ${dayLabel(data.winFrom)}.` : ""}`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
      {data.error ? <Card className="mt-4"><CardContent><ReadMore text={data.error} lines={2} /></CardContent></Card> : null}

      {data.stock ? <StockTable row={data.stock} /> : null}
      {data.designs ? <DesignTable rows={data.designs.rows} counts={data.designs.counts} categories={data.designs.categories} q={q} query={query} page={readPage(raw.page)} /> : null}
      {data.top ? <TopTables top={data.top.top} bottom={data.top.bottom} totalSales={data.top.totalSales} categories={data.top.categories} q={q} /> : null}
      {data.sizes ? <SizeTables families={data.sizes.families} categories={data.sizes.categories} q={q} raw={raw} query={query} winLabel={data.winLabel} /> : null}
      {data.options ? <OptionTable rows={data.options.rows} winLabel={data.winLabel} query={query} page={readPage(raw.page)} /> : null}
      {data.ageing ? <AgeTable rows={data.ageing.rows} totals={data.ageing.totals} on={data.ageing.on} categories={data.ageing.categories} q={q} query={query} page={readPage(raw.page)} /> : null}
      {data.segments ? <SegmentTable rows={data.segments.rows} basis={data.segments.basis} lyMonth={data.segments.lyMonth} win={q.win} /> : null}
      {data.groups ? <GroupTable on={data.groups.on} parts={data.groups.parts} clearanceName={data.clearanceName} clearanceCount={data.clearanceCount} newDays={data.newDays} winLabel={data.winLabel} asOf={data.asOf} /> : null}
      {data.seasons ? <SeasonTable rows={data.seasons.rows} /> : null}
      {data.cover ? <CoverTable on={data.cover.on} sold28={data.cover.sold28} /> : null}
    </Shell>
  );
}

function StockTable({ row }: { row: { on: number; value: number; ages: number[]; ageValue: number[]; older: number } }) {
  return (
    <>
      <div className="mt-4 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-right">Pieces</TableHead>
              <TableHead className="text-right">Value</TableHead>
              <TableHead className="text-right">Average price</TableHead>
              {STOCK_BANDS.map((band) => <TableHead key={band} className="text-right">{band}</TableHead>)}
              <TableHead className="text-right">Older than 120 days</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="text-right">{whole(row.on)}</TableCell>
              <TableCell className="text-right">{money(row.value)}</TableCell>
              <TableCell className="text-right">{money(row.on ? row.value / row.on : null)}</TableCell>
              {row.ageValue.map((value, index) => <TableCell key={STOCK_BANDS[index]} className="text-right">{money(value)}</TableCell>)}
              <TableCell className={`text-right ${row.on && row.older / row.on > 0.5 ? "font-medium text-red-700" : ""}`}>{pct(row.older, row.on)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
      <ReadMore text="Age is how long ago the pieces on the shelf arrived at this shop. The newest deliveries are treated as what is still here. The age columns are value at selling price. Older than 120 days is the share of pieces. Red means more than half." lines={3} className="mt-2 text-sm text-muted-foreground" />
    </>
  );
}

function FilterForm({ q, categories, statusCounts }: { q: { shop: string; view: string; win: string; cat: string; status: string; q: string; n: number; by: string }; categories: string[]; statusCounts?: Record<string, number> }) {
  return (
    <form action="/outlets/stock" className="mt-3 flex flex-wrap items-end gap-2">
      <input type="hidden" name="shop" value={q.shop} />
      <input type="hidden" name="view" value={q.view} />
      {q.win !== "d28" ? <input type="hidden" name="win" value={q.win} /> : null}
      {q.view === "size" && q.by === "art" ? <input type="hidden" name="by" value="art" /> : null}
      {q.view === "top" && q.n !== 10 ? <input type="hidden" name="n" value={String(q.n)} /> : null}
      {categories.length ? (
        <Label className="leading-normal font-normal">Category
          <NativeSelect name="cat" defaultValue={q.cat}>
            <NativeSelectOption value="">All</NativeSelectOption>
            {categories.map((cat) => <NativeSelectOption key={cat}>{cat}</NativeSelectOption>)}
          </NativeSelect>
        </Label>
      ) : null}
      {statusCounts ? (
        <Label className="leading-normal font-normal">Status
          <NativeSelect name="status" defaultValue={q.status}>
            <NativeSelectOption value="">All</NativeSelectOption>
            {["Fast", "Normal", "Slow", "Dead", "New", "Sold out"].map((status) => <NativeSelectOption key={status} value={status}>{status} ({statusCounts[status] || 0})</NativeSelectOption>)}
          </NativeSelect>
        </Label>
      ) : null}
      {q.view === "design" || q.view === "ageing" ? <Label className="leading-normal font-normal">Search <Input name="q" defaultValue={q.q} className="w-auto" /></Label> : null}
      <Button type="submit" variant="outline">Apply</Button>
    </form>
  );
}

function DesignTable({ rows, counts, categories, q, query, page }: { rows: DesignLine[]; counts: Record<string, number>; categories: string[]; q: { shop: string; view: string; win: string; cat: string; status: string; q: string; n: number; by: string }; query: Record<string, string | undefined>; page: number }) {
  const slice = slicePage(rows, page);
  return (
    <>
      <FilterForm q={q} categories={categories} statusCounts={counts} />
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Design</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>First arrival</TableHead>
              <TableHead className="text-right">In stock</TableHead>
              <TableHead className="text-right">Sold in period</TableHead>
              <TableHead className="text-right">Sold since arrival</TableHead>
              <TableHead className="text-right">Sell-through</TableHead>
              <TableHead className="text-right">Per week</TableHead>
              <TableHead className="text-right">Weeks of cover</TableHead>
              <TableHead>Last sale</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {slice.rows.map((row) => (
              <TableRow key={row.no}>
                <TableCell>{row.no}{row.discontinued ? <span className="block text-muted-foreground">Discontinued</span> : null}</TableCell>
                <TableCell>{row.name}</TableCell>
                <TableCell>{row.cat}</TableCell>
                <TableCell>{dayLabel(row.first)}</TableCell>
                <TableCell className="text-right">{whole(row.on)}</TableCell>
                <TableCell className="text-right">{whole(row.sold)}</TableCell>
                <TableCell className="text-right">{whole(row.life)}</TableCell>
                <TableCell className="text-right">{row.sellThrough == null ? "—" : row.sellThrough.toFixed(1) + "%"}</TableCell>
                <TableCell className="text-right">{row.weekly.toFixed(1)}</TableCell>
                <TableCell className="text-right">{row.cover == null ? "—" : row.cover.toFixed(1)}</TableCell>
                <TableCell>{dayLabel(row.last)}</TableCell>
                <TableCell className={toneClass(row.tone)}>{row.status}</TableCell>
              </TableRow>
            ))}
            {!slice.total ? <TableRow><TableCell colSpan={12} className="text-muted-foreground">No designs match.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <Pager {...slice} href={(n) => pageHref("/outlets/stock", query, n)} />
      <ReadMore text="Sell-through is pieces sold since arrival divided by those pieces plus what is still in stock. Weeks of cover is stock divided by the weekly rate of the last 4 weeks. Fast is under 4 weeks of cover. Slow is over 26 weeks, or nothing sold in 4 weeks. Dead is in stock with no sale in 60 days. New arrived in the last 28 days. Sold out has none left." lines={3} className="mt-2 text-sm text-muted-foreground" />
    </>
  );
}

function TopTables({ top, bottom, totalSales, categories, q }: { top: DesignLine[]; bottom: DesignLine[]; totalSales: number; categories: string[]; q: { shop: string; view: string; win: string; cat: string; status: string; q: string; n: number; by: string } }) {
  return (
    <>
      <form action="/outlets/stock" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="shop" value={q.shop} />
        <input type="hidden" name="view" value="top" />
        {q.win !== "d28" ? <input type="hidden" name="win" value={q.win} /> : null}
        <Label className="leading-normal font-normal">Show
          <NativeSelect name="n" defaultValue={String(q.n)}>
            {[10, 20, 50].map((n) => <NativeSelectOption key={n}>{n}</NativeSelectOption>)}
          </NativeSelect>
        </Label>
        <Label className="leading-normal font-normal">Category
          <NativeSelect name="cat" defaultValue={q.cat}>
            <NativeSelectOption value="">All</NativeSelectOption>
            {categories.map((cat) => <NativeSelectOption key={cat}>{cat}</NativeSelectOption>)}
          </NativeSelect>
        </Label>
        <Button type="submit" variant="outline">Apply</Button>
      </form>
      <h2 className="mt-4 text-sm font-medium">Top {top.length} by sales</h2>
      <div className="mt-2 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Rank</TableHead>
              <TableHead>Design</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Pieces sold</TableHead>
              <TableHead className="text-right">Sales</TableHead>
              <TableHead className="text-right">Share</TableHead>
              <TableHead className="text-right">In stock</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {top.map((row, index) => (
              <TableRow key={row.no}>
                <TableCell>{index + 1}</TableCell>
                <TableCell>{row.no}</TableCell>
                <TableCell>{row.name}</TableCell>
                <TableCell>{row.cat}</TableCell>
                <TableCell className="text-right">{whole(row.sold)}</TableCell>
                <TableCell className="text-right">{money(row.sales)}</TableCell>
                <TableCell className="text-right">{pct(row.sales, totalSales)}</TableCell>
                <TableCell className={`text-right ${row.on <= 0 ? "font-medium text-red-700" : ""}`}>{whole(row.on)}</TableCell>
              </TableRow>
            ))}
            {!top.length ? <TableRow><TableCell colSpan={8} className="text-muted-foreground">No sales in this period.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
      <h2 className="mt-4 text-sm font-medium">Bottom {bottom.length} in stock</h2>
      <ReadMore text="The most stock with the least sale in the last 4 weeks. Designs that arrived in the last 28 days are left out. A top design with nothing left is a reorder question." lines={2} className="mt-1 text-sm text-muted-foreground" />
      <div className="mt-2 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Rank</TableHead>
              <TableHead>Design</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Sold in 4 weeks</TableHead>
              <TableHead className="text-right">In stock</TableHead>
              <TableHead className="text-right">Stock value</TableHead>
              <TableHead>Last sale</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {bottom.map((row, index) => (
              <TableRow key={row.no}>
                <TableCell>{index + 1}</TableCell>
                <TableCell>{row.no}</TableCell>
                <TableCell>{row.name}</TableCell>
                <TableCell>{row.cat}</TableCell>
                <TableCell className="text-right">{whole(row.u28)}</TableCell>
                <TableCell className="text-right">{whole(row.on)}</TableCell>
                <TableCell className="text-right">{money(row.value)}</TableCell>
                <TableCell>{dayLabel(row.last)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

function SizeTables({
  families,
  categories,
  q,
  raw,
  query,
  winLabel,
}: {
  families: { name: string; columns: string[]; groups: { name: string; cells: { on: number; sold: number }[]; on: number; sold: number; best: string; shortOf: string; shortPts: number }[] }[];
  categories: string[];
  q: { shop: string; view: string; win: string; cat: string; status: string; q: string; n: number; by: string };
  raw: Record<string, string | undefined>;
  query: Record<string, string | undefined>;
  winLabel: string;
}) {
  return (
    <>
      <form action="/outlets/stock" className="mt-3 flex flex-wrap items-end gap-2">
        <input type="hidden" name="shop" value={q.shop} />
        <input type="hidden" name="view" value="size" />
        {q.win !== "d28" ? <input type="hidden" name="win" value={q.win} /> : null}
        <Label className="leading-normal font-normal">Rows
          <NativeSelect name="by" defaultValue={q.by}>
            <NativeSelectOption value="cat">Category</NativeSelectOption>
            <NativeSelectOption value="art">Article</NativeSelectOption>
          </NativeSelect>
        </Label>
        <Label className="leading-normal font-normal">Category
          <NativeSelect name="cat" defaultValue={q.cat}>
            <NativeSelectOption value="">All</NativeSelectOption>
            {categories.map((cat) => <NativeSelectOption key={cat}>{cat}</NativeSelectOption>)}
          </NativeSelect>
        </Label>
        <Button type="submit" variant="outline">Apply</Button>
      </form>
      {families.map((family) => {
        const key = PAGE_KEY[family.name] || "page";
        const slice = slicePage(family.groups, readPage(raw[key]));
        return (
          <div key={family.name} className="mt-4">
            <h2 className="text-sm font-medium">{family.name}</h2>
            <div className="mt-2 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{q.by === "art" ? "Article" : "Category"}</TableHead>
                    {family.columns.map((column) => <TableHead key={column} className="text-right">{column}</TableHead>)}
                    <TableHead className="text-right">In stock</TableHead>
                    <TableHead className="text-right">Sold</TableHead>
                    {family.columns.length > 1 ? <TableHead>Best seller</TableHead> : null}
                    {family.columns.length > 1 ? <TableHead>Most short of</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {slice.rows.map((group) => (
                    <TableRow key={group.name}>
                      <TableCell>{group.name}</TableCell>
                      {group.cells.map((cell, index) => (
                        <TableCell key={family.columns[index]} className="text-right">
                          {cell.on || cell.sold ? <>{whole(cell.on)}<span className="block text-muted-foreground">sold {whole(cell.sold)}</span></> : "·"}
                        </TableCell>
                      ))}
                      <TableCell className="text-right">{whole(group.on)}</TableCell>
                      <TableCell className="text-right">{whole(group.sold)}</TableCell>
                      {family.columns.length > 1 ? <TableCell>{group.best || "—"}</TableCell> : null}
                      {family.columns.length > 1 ? <TableCell className={group.shortOf ? "font-medium text-amber-700" : "text-muted-foreground"}>{group.shortOf ? `${group.shortOf} +${Math.round(group.shortPts * 100)} pts` : "—"}</TableCell> : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <Pager {...slice} href={(n) => pageHref("/outlets/stock", query, n, key)} />
          </div>
        );
      })}
      <ReadMore text={`Each cell is pieces in stock, with pieces sold in ${winLabel.toLowerCase()} underneath. Most short of is the size whose share of sales is at least 5 points above its share of stock, so it is the size to refill first.`} lines={3} className="mt-2 text-sm text-muted-foreground" />
    </>
  );
}

function OptionTable({ rows, winLabel, query, page }: { rows: { cat: string; group: string; options: number; inStock: number; sold: number; zero: number }[]; winLabel: string; query: Record<string, string | undefined>; page: number }) {
  const slice = slicePage(rows, page);
  const total = rows.reduce((sum, row) => ({ options: sum.options + row.options, inStock: sum.inStock + row.inStock, sold: sum.sold + row.sold, zero: sum.zero + row.zero }), { options: 0, inStock: 0, sold: 0, zero: 0 });
  return (
    <>
      <div className="mt-4 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Category</TableHead>
              <TableHead>Group</TableHead>
              <TableHead className="text-right">Options</TableHead>
              <TableHead className="text-right">In stock</TableHead>
              <TableHead className="text-right">Sold</TableHead>
              <TableHead className="text-right">Zero sale</TableHead>
              <TableHead className="text-right">Active</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {slice.rows.map((row) => (
              <TableRow key={row.cat}>
                <TableCell>{row.cat}</TableCell>
                <TableCell className="text-muted-foreground">{row.group}</TableCell>
                <TableCell className="text-right">{whole(row.options)}</TableCell>
                <TableCell className="text-right">{whole(row.inStock)}</TableCell>
                <TableCell className="text-right">{whole(row.sold)}</TableCell>
                <TableCell className={`text-right ${row.options && row.zero / row.options > 0.5 ? "font-medium text-red-700" : ""}`}>{whole(row.zero)}</TableCell>
                <TableCell className="text-right">{pct(row.sold, row.options)}</TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell className="font-medium">Total</TableCell>
              <TableCell />
              <TableCell className="text-right font-medium">{whole(total.options)}</TableCell>
              <TableCell className="text-right font-medium">{whole(total.inStock)}</TableCell>
              <TableCell className="text-right font-medium">{whole(total.sold)}</TableCell>
              <TableCell className="text-right font-medium">{whole(total.zero)}</TableCell>
              <TableCell className="text-right font-medium">{pct(total.sold, total.options)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
      <Pager {...slice} href={(n) => pageHref("/outlets/stock", query, n)} />
      <ReadMore text={`An option is one design in one colour that is in stock now or sold in ${winLabel.toLowerCase()}. Zero sale means it is in stock with no sale in that period. Red means more than half of the options did not sell.`} lines={3} className="mt-2 text-sm text-muted-foreground" />
    </>
  );
}

function AgeTable({ rows, totals, on, categories, q, query, page }: { rows: DesignLine[]; totals: number[]; on: number; categories: string[]; q: { shop: string; view: string; win: string; cat: string; status: string; q: string; n: number; by: string }; query: Record<string, string | undefined>; page: number }) {
  const slice = slicePage(rows, page);
  const older = totals[2] + totals[3] + totals[4];
  return (
    <>
      <FilterForm q={q} categories={categories} />
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Design</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Category</TableHead>
              {STOCK_BANDS.map((band) => <TableHead key={band} className="text-right">{band}</TableHead>)}
              <TableHead className="text-right">In stock</TableHead>
              <TableHead className="text-right">Older than 120 days</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {slice.rows.map((row) => {
              const old = row.ages[2] + row.ages[3] + row.ages[4];
              return (
                <TableRow key={row.no}>
                  <TableCell>{row.no}</TableCell>
                  <TableCell>{row.name}</TableCell>
                  <TableCell>{row.cat}</TableCell>
                  {row.ages.map((qty, index) => <TableCell key={STOCK_BANDS[index]} className="text-right">{qty ? whole(qty) : "·"}</TableCell>)}
                  <TableCell className="text-right">{whole(row.on)}</TableCell>
                  <TableCell className={`text-right ${old / row.on > 0.5 ? "font-medium text-red-700" : ""}`}>{pct(old, row.on)}</TableCell>
                </TableRow>
              );
            })}
            <TableRow>
              <TableCell className="font-medium">Total</TableCell>
              <TableCell />
              <TableCell />
              {totals.map((qty, index) => <TableCell key={STOCK_BANDS[index]} className="text-right font-medium">{whole(qty)}</TableCell>)}
              <TableCell className="text-right font-medium">{whole(on)}</TableCell>
              <TableCell className="text-right font-medium">{pct(older, on)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
      <Pager {...slice} href={(n) => pageHref("/outlets/stock", query, n)} />
      <ReadMore text="Pieces by how long ago they arrived at this shop. The same age bands are used on every stock report." lines={2} className="mt-2 text-sm text-muted-foreground" />
    </>
  );
}

function SegmentTable({ rows, basis, lyMonth, win }: { rows: { segment: string; sold: number; sales: number; on: number; value: number; share: number | null; target: number | null }[]; basis: string; lyMonth: string; win: string }) {
  const total = rows.reduce((sum, row) => ({ sold: sum.sold + row.sold, sales: sum.sales + row.sales, on: sum.on + row.on, value: sum.value + row.value, target: sum.target + (row.target || 0), share: sum.share + (row.share || 0) }), { sold: 0, sales: 0, on: 0, value: 0, target: 0, share: 0 });
  const showTarget = win === "mtd" && !!basis;
  return (
    <>
      <div className="mt-4 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Segment</TableHead>
              <TableHead className="text-right">Share last year</TableHead>
              <TableHead className="text-right">Target so far</TableHead>
              <TableHead className="text-right">Sales</TableHead>
              <TableHead className="text-right">Pieces sold</TableHead>
              <TableHead className="text-right">Of target</TableHead>
              <TableHead className="text-right">Share of sales</TableHead>
              <TableHead className="text-right">In stock</TableHead>
              <TableHead className="text-right">Stock value</TableHead>
              <TableHead className="text-right">Share of stock</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const ach = row.target ? (row.sales / row.target) * 100 : null;
              return (
                <TableRow key={row.segment}>
                  <TableCell>{row.segment}</TableCell>
                  <TableCell className="text-right">{row.share == null ? "—" : row.share.toFixed(1) + "%"}</TableCell>
                  <TableCell className="text-right">{showTarget && row.target ? money(row.target) : "—"}</TableCell>
                  <TableCell className="text-right">{money(row.sales)}</TableCell>
                  <TableCell className="text-right">{whole(row.sold)}</TableCell>
                  <TableCell className={`text-right ${ach == null ? "" : ach >= 100 ? "font-medium text-emerald-700" : ach >= 85 ? "" : "font-medium text-red-700"}`}>{ach == null ? "—" : ach.toFixed(1) + "%"}</TableCell>
                  <TableCell className="text-right">{pct(row.sales, total.sales)}</TableCell>
                  <TableCell className="text-right">{whole(row.on)}</TableCell>
                  <TableCell className="text-right">{money(row.value)}</TableCell>
                  <TableCell className="text-right">{pct(row.on, total.on)}</TableCell>
                </TableRow>
              );
            })}
            <TableRow>
              <TableCell className="font-medium">Total</TableCell>
              <TableCell className="text-right font-medium">{showTarget ? total.share.toFixed(1) + "%" : "—"}</TableCell>
              <TableCell className="text-right font-medium">{showTarget ? money(total.target) : "—"}</TableCell>
              <TableCell className="text-right font-medium">{money(total.sales)}</TableCell>
              <TableCell className="text-right font-medium">{whole(total.sold)}</TableCell>
              <TableCell />
              <TableCell />
              <TableCell className="text-right font-medium">{whole(total.on)}</TableCell>
              <TableCell className="text-right font-medium">{money(total.value)}</TableCell>
              <TableCell />
            </TableRow>
          </TableBody>
        </Table>
      </div>
      <ReadMore
        text={`${showTarget ? `The target so far is this shop’s month target split by ${basis === "override" ? "the share set by head office" : `each segment’s share of this shop’s sales in ${lyMonth}`}, then scaled to the days elapsed in the saved stock date. The four shares add up to 100%.` : "Segment targets show on Month to date. The target is this shop’s month target, split by last year’s mix of the same month, then scaled to the days so far."} Fashion is tops, bottoms, shirts, and winter wear. Basic is underwear, socks, loungewear, and vests. Accessories are bags, caps, belts, jewellery, wallets, and glasses. Footwear and personal care are shoes, slides, and perfume. A segment whose share of stock is far above its share of sales is over-stocked.`}
        lines={3}
        className="mt-2 text-sm text-muted-foreground"
      />
    </>
  );
}

function GroupTable({ on, parts, clearanceName, clearanceCount, newDays, winLabel, asOf }: { on: number; parts: { key: string; label: string; on: number; sold: number; sales: number }[]; clearanceName: string; clearanceCount: number; newDays: number; winLabel: string; asOf: string }) {
  return (
    <>
      <div className="mt-4 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Group</TableHead>
              <TableHead className="text-right">In stock</TableHead>
              <TableHead className="text-right">Sold</TableHead>
              <TableHead className="text-right">Sales</TableHead>
              <TableHead className="text-right">Share of stock</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {parts.map((part) => (
              <TableRow key={part.key}>
                <TableCell>{part.label}</TableCell>
                <TableCell className="text-right">{whole(part.on)}</TableCell>
                <TableCell className="text-right">{whole(part.sold)}</TableCell>
                <TableCell className="text-right">{money(part.sales)}</TableCell>
                <TableCell className="text-right">{pct(part.on, on)}</TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell className="font-medium">Total</TableCell>
              <TableCell className="text-right font-medium">{whole(on)}</TableCell>
              <TableCell />
              <TableCell />
              <TableCell />
            </TableRow>
          </TableBody>
        </Table>
      </div>
      <ReadMore
        text={`New arrivals first arrived anywhere in the company in the last ${newDays} days. Discounted designs are on the clearance list${clearanceCount ? ` (${clearanceName}, ${whole(clearanceCount)} designs)` : ""}. A new design on that list counts as discounted. Regular is everything else. Every piece is in one group. Sold and sales follow ${winLabel.toLowerCase()}${asOf ? `, and stock is the balance saved ${dayLabel(asOf)}` : ""}.`}
        lines={3}
        className="mt-2 text-sm text-muted-foreground"
      />
    </>
  );
}

function SeasonTable({ rows }: { rows: { season: string; designs: number; sold: number; on: number; sales: number }[] }) {
  const total = rows.reduce((sum, row) => ({ designs: sum.designs + row.designs, sold: sum.sold + row.sold, on: sum.on + row.on, sales: sum.sales + row.sales }), { designs: 0, sold: 0, on: 0, sales: 0 });
  const label = (season: string) => {
    const match = /^(SS|AW)(\d\d)$/.exec(season);
    if (!match) return season;
    return `${season} · ${match[1] === "SS" ? "Spring / Summer" : "Autumn / Winter"} 20${match[2]}`;
  };
  return (
    <>
      <div className="mt-4 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Season</TableHead>
              <TableHead className="text-right">Designs</TableHead>
              <TableHead className="text-right">Sold since arrival</TableHead>
              <TableHead className="text-right">In stock</TableHead>
              <TableHead className="text-right">Sell-through</TableHead>
              <TableHead className="text-right">Sales since arrival</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.season}>
                <TableCell>{label(row.season)}</TableCell>
                <TableCell className="text-right">{whole(row.designs)}</TableCell>
                <TableCell className="text-right">{whole(row.sold)}</TableCell>
                <TableCell className="text-right">{whole(row.on)}</TableCell>
                <TableCell className="text-right">{row.sold + row.on > 0 ? ((Math.max(0, row.sold) / (row.sold + row.on)) * 100).toFixed(1) + "%" : "—"}</TableCell>
                <TableCell className="text-right">{money(row.sales)}</TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell className="font-medium">Total</TableCell>
              <TableCell className="text-right font-medium">{whole(total.designs)}</TableCell>
              <TableCell className="text-right font-medium">{whole(total.sold)}</TableCell>
              <TableCell className="text-right font-medium">{whole(total.on)}</TableCell>
              <TableCell />
              <TableCell className="text-right font-medium">{money(total.sales)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
      <ReadMore text="The season is an estimate. There is no season on the design, so a fashion design is placed by the month it first arrived: March to August is spring / summer, and September to February is autumn / winter. Basics, accessories, footwear, and perfume are all-year lines. Only designs in stock or sold this financial year are counted. Online sales from October 2025 through March 2026 are missing, so sold is lower for those seasons." lines={3} className="mt-2 text-sm text-muted-foreground" />
    </>
  );
}

function CoverTable({ on, sold28 }: { on: number; sold28: number }) {
  const weekly = sold28 / 4;
  const weeks = weekly > 0 ? on / weekly : null;
  return (
    <>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Pieces in stock" value={whole(on)} />
        <Tile label="Sold per week" value={whole(weekly)} />
        <Tile label="Weeks of supply" value={weeks == null ? "—" : weeks.toFixed(1)} />
        <Tile label="Days of inventory" value={weeks == null ? "—" : whole(weeks * 7)} />
      </div>
      <ReadMore text="Weeks of supply is stock divided by the weekly sales of the last 4 weeks. It does not follow the sales period above. Over 26 weeks is a long cover. Under 4 weeks is thin." lines={2} className="mt-3 text-sm text-muted-foreground" />
    </>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}
