import { SHOPS, STOCK_LABEL, STOCK_VIEWS, STOCK_WINS, WIN_LABEL } from "@/lib/constants";
import type { Design, RetailStockQuery, StockWin } from "@/lib/types";
import { redirect } from "next/navigation";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConfigured } from "@/lib/api/gtech";
import { designCover, designStatus, getRetailStock, optionRows, readStockQuery, segmentTable, sizeTables } from "@/lib/live/retail-stock";
import { scopedCodes } from "@/lib/access-shops";
import { requireModule } from "@/lib/access";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");
const SCOPES = [
  ["shops", "All 9 shops"],
  ["company", "Whole company"],
  ["central", "Central warehouse"],
  ["ecom", "E-commerce"],
  ...SHOPS.map((shop) => [shop.code, shop.name] as [string, string]),
] as [string, string][];

function money(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return "Rs " + pkr.format(Math.round(value));
}

function whole(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  return num.format(Math.round(value));
}

function pct(part: number, wholeValue: number) {
  if (!wholeValue) return "—";
  return ((part / wholeValue) * 100).toFixed(1) + "%";
}

function toneClass(tone: string) {
  if (tone === "up") return "font-medium text-emerald-700";
  if (tone === "down") return "font-medium text-red-700";
  if (tone === "warn") return "font-medium text-amber-700";
  if (tone === "muted") return "text-muted-foreground";
  return "";
}

function href(q: RetailStockQuery, next: Partial<RetailStockQuery>) {
  const view = next.view || q.view;
  const win = next.win || q.win;
  const scope = next.scope !== undefined ? next.scope : q.scope;
  const cat = next.cat !== undefined ? next.cat : q.cat;
  const status = next.status !== undefined ? next.status : q.status;
  const text = next.q !== undefined ? next.q : q.q;
  const n = next.n || q.n;
  const by = next.by || q.by;
  const params = new URLSearchParams();
  if (view !== "stock") params.set("view", view);
  if (win !== "d28") params.set("win", win);
  if (scope !== "shops") params.set("scope", scope);
  if (cat) params.set("cat", cat);
  if (status && view === "design") params.set("status", status);
  if (text) params.set("q", text);
  if (n !== 10) params.set("n", String(n));
  if (by !== "cat") params.set("by", by);
  const query = params.toString();
  return query ? `/retail/stock?${query}` : "/retail/stock";
}

function keep(q: RetailStockQuery) {
  return {
    view: q.view === "stock" ? undefined : q.view,
    win: q.win === "d28" ? undefined : q.win,
    scope: q.scope === "shops" ? undefined : q.scope,
    cat: q.cat || undefined,
    status: q.status || undefined,
    q: q.q || undefined,
    n: q.n === 10 ? undefined : String(q.n),
    by: q.by === "cat" ? undefined : q.by,
  };
}

export default async function RetailStockPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; win?: string; scope?: string; cat?: string; status?: string; q?: string; n?: string; by?: string; page?: string }>;
}) {
  const email = await requireModule("retail");
  const raw = await searchParams;
  // A scoped person sees only their own shops in this report: the scope is forced to one of them.
  const visible = await scopedCodes(email);
  if (visible && visible.length === 0) redirect("/app");
  const q = readStockQuery(raw);
  if (visible && !visible.includes(q.scope)) q.scope = visible[0];
  let error = "";
  let data: Awaited<ReturnType<typeof getRetailStock>> | null = null;
  if (!dbConfigured()) error = "The database login is not set.";
  else {
    try {
      data = await getRetailStock(q);
    } catch (e) {
      error = e instanceof Error && e.message === "missing-db-env" ? "The database login is not set." : "GTech did not answer.";
    }
  }

  return (
    <Shell title="Retail stock" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        <NavMenu label="Report" items={STOCK_VIEWS.map((id) => ({ href: href(q, { view: id, status: "" }), label: STOCK_LABEL[id], current: id === q.view }))} />
        <NavMenu label="Sales period" items={STOCK_WINS.map((id) => ({ href: href(q, { win: id }), label: WIN_LABEL[id], current: id === q.win }))} />
        <NavMenu label="Location" items={(visible ? SCOPES.filter(([id]) => visible.includes(id)) : SCOPES).map(([id, label]) => ({ href: href(q, { scope: id }), label, current: q.scope === id }))} />
      </div>
      <ReadMore
        text={`${(q.scope === "shops" ? "All 9 shops" : SCOPES.find(([id]) => id === q.scope)?.[1]) ?? ""}. ${WIN_LABEL[q.win]} from ${data?.winFrom || "—"}. Stock is the balance on the shelf now. Packaging and B-grade are out. Units sold are net of returns and include free pieces. Values are at selling price. Sales include GST. GiftKarte is out.`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
      {error ? <p className="mt-4 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10">{error}</p> : null}
      {data && q.view === "stock" && "stores" in data ? <StockTable rows={data.stores} bands={data.ageBands} /> : null}
      {data && q.view === "design" && "designs" in data ? <DesignTable data={data} q={q} page={readPage(raw.page)} /> : null}
      {data && q.view === "top" && "designs" in data ? <TopTable data={data} q={q} /> : null}
      {data && q.view === "size" && "sizes" in data ? <SizeTable data={data} q={q} /> : null}
      {data && q.view === "options" && "colours" in data ? <OptionsTable data={data} win={q.win} /> : null}
      {data && q.view === "ageing" && "designs" in data ? <AgeTable data={data} q={q} page={readPage(raw.page)} /> : null}
      {data && q.view === "segment" && "all" in data ? <SegmentTable data={data} q={q} /> : null}
      {data && q.view === "newdisc" && "stores" in data ? <NewTable rows={data.stores} win={data.winLabel} from={data.winFrom} clearanceName={data.clearanceName} clearanceCount={data.clearanceCount} /> : null}
      {data && q.view === "season" && "all" in data ? <SeasonTable rows={data.all} /> : null}
      {data && q.view === "cover" && "stores" in data ? <CoverTable rows={data.stores} /> : null}
    </Shell>
  );
}

function StockTable({
  rows,
  bands,
}: {
  rows: { name: string; on: number; value: number; age: number[]; ageValue: number[] }[];
  bands: readonly string[];
}) {
  const total = rows.reduce(
    (sum, row) => ({
      name: "Total",
      on: sum.on + row.on,
      value: sum.value + row.value,
      age: sum.age.map((qty, index) => qty + row.age[index]),
      ageValue: sum.ageValue.map((qty, index) => qty + row.ageValue[index]),
    }),
    { name: "Total", on: 0, value: 0, age: [0, 0, 0, 0, 0, 0], ageValue: [0, 0, 0, 0, 0, 0] },
  );
  const all = rows.length > 1 ? [...rows, total] : rows;
  return (
    <>
      <div className="mt-4 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Location", "Pieces in stock", "Value at selling price", "Average price", ...bands, "Older than 120 days"].map((head, index) => (
                <TableHead key={head} className={index ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {all.map((row) => {
              const old = row.age[2] + row.age[3] + row.age[4];
              return (
                <TableRow key={row.name} className={row.name === "Total" ? "font-medium" : undefined}>
                  <TableCell>{row.name}</TableCell>
                  <TableCell className="text-right">{whole(row.on)}</TableCell>
                  <TableCell className="text-right">{money(row.value)}</TableCell>
                  <TableCell className="text-right">{row.on ? money(row.value / row.on) : "—"}</TableCell>
                  {row.ageValue.map((value, index) => (
                    <TableCell key={bands[index]} className="text-right">{money(value)}</TableCell>
                  ))}
                  <TableCell className={row.on && old / row.on > 0.5 ? "text-right font-medium text-red-700" : "text-right"}>{pct(old, row.on)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <ReadMore text="The age columns are value at selling price, by how long ago the pieces arrived at that location. The newest deliveries are treated as what is still on the shelf. Older than 120 days is the share of pieces. It is marked when more than half the pieces are that old." lines={3} className="mt-2 text-sm text-muted-foreground" />
    </>
  );
}

function Filters({ q, categories, statusCounts }: { q: RetailStockQuery; categories: string[]; statusCounts?: Record<string, number> }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <NavMenu
        label="Category"
        items={[{ href: href(q, { cat: "" }), label: "All categories", current: !q.cat }, ...categories.map((cat) => ({ href: href(q, { cat }), label: cat, current: q.cat === cat }))]}
      />
      {statusCounts ? (
        <NavMenu
          label="Status"
          items={[
            { href: href(q, { status: "" }), label: "All statuses", current: !q.status },
            ...["Fast", "Normal", "Slow", "Dead", "New", "Sold out"].map((status) => ({
              href: href(q, { status }),
              label: `${status} (${statusCounts[status] || 0})`,
              current: q.status === status,
            })),
          ]}
        />
      ) : null}
      {q.view === "top" ? (
        <NavMenu label="Show" items={[10, 20, 50].map((n) => ({ href: href(q, { n }), label: String(n), current: q.n === n }))} />
      ) : null}
      {q.view === "size" ? (
        <NavMenu
          label="Rows"
          items={[
            { href: href(q, { by: "cat" }), label: "Category", current: q.by === "cat" },
            { href: href(q, { by: "art" }), label: "Article", current: q.by === "art" },
          ]}
        />
      ) : null}
      {q.view !== "size" ? (
        <form action="/retail/stock" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="view" value={q.view} />
          <input type="hidden" name="win" value={q.win} />
          <input type="hidden" name="scope" value={q.scope} />
          {q.cat ? <input type="hidden" name="cat" value={q.cat} /> : null}
          {q.status ? <input type="hidden" name="status" value={q.status} /> : null}
          {q.n !== 10 ? <input type="hidden" name="n" value={q.n} /> : null}
          <input name="q" defaultValue={q.q} placeholder="Design or name" className="rounded-md border bg-background px-2 py-1 text-sm" />
          <Button type="submit" variant="outline">Search</Button>
        </form>
      ) : null}
    </div>
  );
}

function DesignTable({ data, q, page }: { data: { designs: Design[]; today: string; categories: string[]; winLabel: string }; q: RetailStockQuery; page: number }) {
  const counts: Record<string, number> = {};
  for (const row of data.designs) {
    const [name] = designStatus(data.today, row);
    counts[name] = (counts[name] || 0) + 1;
  }
  const filtered = q.status ? data.designs.filter((row) => designStatus(data.today, row)[0] === q.status) : data.designs;
  const ranked = [...filtered].sort((a, b) => b.wu - a.wu || b.on - a.on);
  const slice = slicePage(ranked, page);
  return (
    <>
      <Filters q={q} categories={data.categories} statusCounts={counts} />
      <div className="mt-4 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Design", "Article", "Category", "First arrival", "In stock", "Sold in period", "Sold since arrival", "Sell-through %", "Sold per week", "Weeks of cover", "Last sale", "Status"].map((head, index) => (
                <TableHead key={head} className={index > 2 ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {slice.rows.map((row) => {
              const [name, tone] = designStatus(data.today, row);
              const rate = designCover(row);
              return (
                <TableRow key={row.design}>
                  <TableCell>{row.design}{row.disc ? <span className="text-muted-foreground"> discontinued</span> : null}</TableCell>
                  <TableCell>{row.desc}</TableCell>
                  <TableCell>{row.cat}</TableCell>
                  <TableCell className="text-right">{row.first || "—"}</TableCell>
                  <TableCell className="text-right">{whole(row.on)}</TableCell>
                  <TableCell className="text-right">{whole(row.wu)}</TableCell>
                  <TableCell className="text-right">{whole(row.uL)}</TableCell>
                  <TableCell className="text-right">{rate.sell == null ? "—" : rate.sell.toFixed(1) + "%"}</TableCell>
                  <TableCell className="text-right">{rate.week.toFixed(1)}</TableCell>
                  <TableCell className="text-right">{rate.cover == null ? "—" : rate.cover.toFixed(1)}</TableCell>
                  <TableCell className="text-right">{row.last || "—"}</TableCell>
                  <TableCell className={`text-right ${toneClass(tone)}`}>{name}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <Pager {...slice} href={(n) => pageHref("/retail/stock", keep(q), n)} />
      <ReadMore text={`Sell-through is units sold divided by units sold plus units still in stock, since the design arrived. Weeks of cover is stock divided by the weekly rate of the last 4 weeks. Fast is under 4 weeks of cover. Slow is over 26 weeks, or nothing sold in 4 weeks. Dead is in stock with nothing sold in 60 days. New arrived in the last 28 days. Sold out has none left. Sold in period follows ${data.winLabel.toLowerCase()}.`} lines={3} className="mt-2 text-sm text-muted-foreground" />
    </>
  );
}

function TopTable({ data, q }: { data: { designs: Design[]; all: Design[]; today: string; categories: string[]; winLabel: string }; q: RetailStockQuery }) {
  const total = data.all.reduce((sum, row) => sum + row.wv, 0);
  const top = data.designs.filter((row) => row.wv > 0).sort((a, b) => b.wv - a.wv).slice(0, q.n);
  const pool = data.designs.filter((row) => row.on > 0 && !(row.first && daysBetween(row.first, data.today) <= 28)).sort((a, b) => a.u28 - b.u28 || b.value - a.value);
  const zeros = pool.filter((row) => row.u28 <= 0).sort((a, b) => b.value - a.value);
  const bottom = (zeros.length >= q.n ? zeros : pool).slice(0, q.n);
  return (
    <>
      <Filters q={q} categories={data.categories} />
      <h2 className="mt-4 text-sm font-medium">Top {top.length} designs · {data.winLabel.toLowerCase()}</h2>
      <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Rank", "Design", "Article", "Category", "Qty sold", "Sales", "Share of all sales", "In stock"].map((head, index) => (
                <TableHead key={head} className={index ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {top.map((row, index) => (
              <TableRow key={row.design}>
                <TableCell className="text-right">{index + 1}</TableCell>
                <TableCell>{row.design}</TableCell>
                <TableCell>{row.desc}</TableCell>
                <TableCell>{row.cat}</TableCell>
                <TableCell className="text-right">{whole(row.wu)}</TableCell>
                <TableCell className="text-right">{money(row.wv)}</TableCell>
                <TableCell className="text-right">{pct(row.wv, total)}</TableCell>
                <TableCell className={row.on <= 0 ? "text-right font-medium text-red-700" : "text-right"}>{whole(row.on)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <h2 className="mt-6 text-sm font-medium">Bottom {bottom.length} designs in stock · the most stock with the least sale in the last 4 weeks</h2>
      <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Rank", "Design", "Article", "Category", "Sold in last 4 weeks", "In stock", "Stock value", "Last sale"].map((head, index) => (
                <TableHead key={head} className={index ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {bottom.map((row, index) => (
              <TableRow key={row.design}>
                <TableCell className="text-right">{index + 1}</TableCell>
                <TableCell>{row.design}</TableCell>
                <TableCell>{row.desc}</TableCell>
                <TableCell>{row.cat}</TableCell>
                <TableCell className="text-right">{whole(row.u28)}</TableCell>
                <TableCell className="text-right">{whole(row.on)}</TableCell>
                <TableCell className="text-right">{money(row.value)}</TableCell>
                <TableCell className="text-right">{row.last || "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ReadMore text="A top design with nothing in stock is marked, because it is a reorder question. The bottom list leaves out designs that arrived in the last 28 days. Share is of all sales in the selection, not only the category filter." lines={3} className="mt-2 text-sm text-muted-foreground" />
    </>
  );
}

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000);
}

function SizeTable({ data, q }: { data: { sizes: { loc: string; cat: string; article: string; size: string; on: number; u28: number; u90: number; um: number; uf: number }[]; categories: string[]; winLabel: string }; q: RetailStockQuery }) {
  const families = sizeTables(data.sizes, q.win, q.by);
  return (
    <>
      <Filters q={q} categories={data.categories} />
      {families.map((family) => (
        <section key={family.name}>
          <h2 className="mt-6 text-sm font-medium">{family.name}</h2>
          <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{q.by === "art" ? "Article" : "Category"}</TableHead>
                  {family.cols.map((col) => <TableHead key={col} className="text-right">{col}</TableHead>)}
                  <TableHead className="text-right">Total in stock</TableHead>
                  <TableHead className="text-right">Total sold</TableHead>
                  {family.cols.length > 1 ? <TableHead className="text-right">Top selling size</TableHead> : null}
                  {family.cols.length > 1 ? <TableHead className="text-right">Most short of</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {family.groups.slice(0, 80).map((group) => (
                  <TableRow key={group.group}>
                    <TableCell>{group.group}</TableCell>
                    {family.cols.map((col) => {
                      const cell = group.cells.get(col) || [0, 0];
                      return (
                        <TableCell key={col} className="text-right">
                          {cell[0] || cell[1] ? <>{whole(cell[0])}<div className="text-xs text-muted-foreground">sold {whole(cell[1])}</div></> : <span className="text-muted-foreground">·</span>}
                        </TableCell>
                      );
                    })}
                    <TableCell className="text-right">{whole(group.on)}</TableCell>
                    <TableCell className="text-right">{whole(group.sold)}</TableCell>
                    {family.cols.length > 1 ? <TableCell className="text-right">{group.best || "—"}</TableCell> : null}
                    {family.cols.length > 1 ? <TableCell className={group.gap ? "text-right font-medium text-amber-700" : "text-right text-muted-foreground"}>{group.gap ? `${group.gap[0]} +${Math.round(group.gap[1] * 100)} pts` : "—"}</TableCell> : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {family.groups.length > 80 ? <p className="mt-2 text-sm text-muted-foreground">Showing 80 of {family.groups.length}.</p> : null}
        </section>
      ))}
      <ReadMore text={`Each cell is pieces in stock, and under it pieces sold in ${data.winLabel.toLowerCase()}. Most short of is the size whose share of sales is at least 5 points above its share of stock. Sizes are grouped because shirts, trousers, shoes and one-size items do not share a scale.`} lines={3} className="mt-2 text-sm text-muted-foreground" />
    </>
  );
}

function OptionsTable({
  data,
  win,
}: {
  data: { colours: Parameters<typeof optionRows>[0]; winLabel: string };
  win: StockWin;
}) {
  const rows = optionRows(data.colours, win);
  const total = rows.reduce((sum, row) => ({ cat: "Total", group: "", options: sum.options + row.options, inStock: sum.inStock + row.inStock, sold: sum.sold + row.sold, zero: sum.zero + row.zero }), { cat: "Total", group: "", options: 0, inStock: 0, sold: 0, zero: 0 });
  return (
    <>
      <div className="mt-4 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Category", "Group", "Options", "In stock now", "Options that sold", "Zero-sale options", "% active"].map((head, index) => (
                <TableHead key={head} className={index > 1 ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...rows, total].map((row) => (
              <TableRow key={row.cat} className={row.cat === "Total" ? "font-medium" : undefined}>
                <TableCell>{row.cat}</TableCell>
                <TableCell className="text-muted-foreground">{row.group}</TableCell>
                <TableCell className="text-right">{whole(row.options)}</TableCell>
                <TableCell className="text-right">{whole(row.inStock)}</TableCell>
                <TableCell className="text-right">{whole(row.sold)}</TableCell>
                <TableCell className={row.options && row.zero / row.options > 0.5 ? "text-right font-medium text-red-700" : "text-right"}>{whole(row.zero)}</TableCell>
                <TableCell className="text-right">{pct(row.sold, row.options)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ReadMore text={`An option is one design in one colour that is in stock now or sold in ${data.winLabel.toLowerCase()}. Zero-sale is in stock with no sale in that period. It is marked when more than half of the options did not sell.`} lines={3} className="mt-2 text-sm text-muted-foreground" />
    </>
  );
}

function AgeTable({ data, q, page }: { data: { designs: Design[]; categories: string[]; ageBands: readonly string[] }; q: RetailStockQuery; page: number }) {
  const ranked = data.designs.filter((row) => row.on > 0).map((row) => ({ row, old: row.age[2] + row.age[3] + row.age[4] })).sort((a, b) => b.old - a.old || b.row.on - a.row.on);
  const totals = ranked.reduce((sum, item) => ({ on: sum.on + item.row.on, age: sum.age.map((qty, index) => qty + item.row.age[index]) }), { on: 0, age: [0, 0, 0, 0, 0, 0] });
  const slice = slicePage(ranked, page);
  return (
    <>
      <Filters q={q} categories={data.categories} />
      <div className="mt-4 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Design", "Article", "Category", ...data.ageBands, "Total in stock", "Older than 120 days"].map((head, index) => (
                <TableHead key={head} className={index > 2 ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {slice.rows.map(({ row, old }) => (
              <TableRow key={row.design}>
                <TableCell>{row.design}</TableCell>
                <TableCell>{row.desc}</TableCell>
                <TableCell>{row.cat}</TableCell>
                {row.age.map((qty, index) => <TableCell key={data.ageBands[index]} className="text-right">{qty ? whole(qty) : "·"}</TableCell>)}
                <TableCell className="text-right">{whole(row.on)}</TableCell>
                <TableCell className={old / row.on > 0.5 ? "text-right font-medium text-red-700" : "text-right"}>{pct(old, row.on)}</TableCell>
              </TableRow>
            ))}
            <TableRow className="font-medium">
              <TableCell>Total</TableCell>
              <TableCell />
              <TableCell />
              {totals.age.map((qty, index) => <TableCell key={data.ageBands[index]} className="text-right">{whole(qty)}</TableCell>)}
              <TableCell className="text-right">{whole(totals.on)}</TableCell>
              <TableCell className="text-right">{pct(totals.age[2] + totals.age[3] + totals.age[4], totals.on)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
      <Pager {...slice} href={(n) => pageHref("/retail/stock", keep(q), n)} />
      <ReadMore text="Pieces by how long ago they arrived at the location. The list is ordered by the pieces older than 120 days. The total is the whole filtered list, not only this page." lines={3} className="mt-2 text-sm text-muted-foreground" />
    </>
  );
}

async function SegmentTable({ data, q }: { data: Parameters<typeof segmentTable>[0]; q: RetailStockQuery }) {
  const table = await segmentTable(data, q);
  const total = table.rows.reduce((sum, row) => ({ segment: "Total", sold: sum.sold + row.sold, sales: sum.sales + row.sales, on: sum.on + row.on, value: sum.value + row.value, ly: sum.ly + row.ly, share: null as number | null, target: (sum.target || 0) + (row.target || 0) }), { segment: "Total", sold: 0, sales: 0, on: 0, value: 0, ly: 0, share: null, target: 0 });
  return (
    <>
      <div className="mt-4 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Segment", "Share last year", "Target sales", "Actual sales", "Qty sold", "Target ach %", "Share this period", "Pieces in stock", "Stock value", "Share of stock"].map((head, index) => (
                <TableHead key={head} className={index ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...table.rows, { ...total, share: table.hasTarget ? 1 : null, target: table.hasTarget ? total.target : null }].map((row) => {
              const ach = row.target ? (row.sales / row.target) * 100 : null;
              return (
                <TableRow key={row.segment} className={row.segment === "Total" ? "font-medium" : undefined}>
                  <TableCell>{row.segment}</TableCell>
                  <TableCell className="text-right">{row.share == null ? "—" : (row.share * 100).toFixed(1) + "%"}</TableCell>
                  <TableCell className="text-right">{row.target ? money(row.target) : "—"}</TableCell>
                  <TableCell className="text-right">{money(row.sales)}</TableCell>
                  <TableCell className="text-right">{whole(row.sold)}</TableCell>
                  <TableCell className={ach == null ? "text-right text-muted-foreground" : ach >= 100 ? "text-right font-medium text-emerald-700" : ach >= 85 ? "text-right" : "text-right font-medium text-red-700"}>{ach == null ? "—" : ach.toFixed(1) + "%"}</TableCell>
                  <TableCell className="text-right">{pct(row.sales, total.sales)}</TableCell>
                  <TableCell className="text-right">{whole(row.on)}</TableCell>
                  <TableCell className="text-right">{money(row.value)}</TableCell>
                  <TableCell className="text-right">{pct(row.on, total.on)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <ReadMore
        text={`${table.hasTarget ? `The segment target is this month's shop targets (${table.withTarget} of ${table.shops} shops) split by each segment's share of those shops' sales in ${table.lastYear}, then scaled to the days of the month so far.` : "Segment targets are for month to date, because the shop targets are monthly."} Fashion is tops, bottoms, shirts and winter wear. Basic is underwear, socks, loungewear and vests. Accessories are bags, caps, belts, jewellery, wallets and glasses. Footwear and personal care is shoes, slides and perfume. A segment whose share of stock is far above its share of sales is over-stocked.`}
        lines={3}
        className="mt-2 text-sm text-muted-foreground"
      />
    </>
  );
}

function NewTable({
  rows,
  win,
  from,
  clearanceName,
  clearanceCount,
}: {
  rows: { name: string; on: number; group: { new: { on: number; sold: number; sales: number }; clr: { on: number; sold: number; sales: number }; reg: { on: number; sold: number; sales: number } } }[];
  win: string;
  from: string;
  clearanceName: string;
  clearanceCount: number;
}) {
  const total = rows.reduce(
    (sum, row) => ({
      name: "Total",
      on: sum.on + row.on,
      group: {
        new: { on: sum.group.new.on + row.group.new.on, sold: sum.group.new.sold + row.group.new.sold, sales: sum.group.new.sales + row.group.new.sales },
        clr: { on: sum.group.clr.on + row.group.clr.on, sold: sum.group.clr.sold + row.group.clr.sold, sales: sum.group.clr.sales + row.group.clr.sales },
        reg: { on: sum.group.reg.on + row.group.reg.on, sold: sum.group.reg.sold + row.group.reg.sold, sales: sum.group.reg.sales + row.group.reg.sales },
      },
    }),
    { name: "Total", on: 0, group: { new: { on: 0, sold: 0, sales: 0 }, clr: { on: 0, sold: 0, sales: 0 }, reg: { on: 0, sold: 0, sales: 0 } } },
  );
  const all = rows.length > 1 ? [...rows, total] : rows;
  const groups = [["new", "New arrivals"], ["clr", "Discounted"], ["reg", "Regular"]] as const;
  return (
    <>
      <div className="mt-4 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead rowSpan={2}>Location</TableHead>
              {groups.map(([key, label]) => <TableHead key={key} colSpan={3} className="text-center">{label}</TableHead>)}
              <TableHead rowSpan={2} className="text-right">Total in stock</TableHead>
              <TableHead rowSpan={2} className="text-right">New share of stock</TableHead>
              <TableHead rowSpan={2} className="text-right">Discounted share of stock</TableHead>
            </TableRow>
            <TableRow>
              {groups.map(([key]) => (
                <Heads key={key} />
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {all.map((row) => (
              <TableRow key={row.name} className={row.name === "Total" ? "font-medium" : undefined}>
                <TableCell>{row.name}</TableCell>
                {groups.map(([key]) => (
                  <GroupCells key={key} cell={row.group[key]} />
                ))}
                <TableCell className="text-right">{whole(row.on)}</TableCell>
                <TableCell className="text-right">{pct(row.group.new.on, row.on)}</TableCell>
                <TableCell className="text-right">{pct(row.group.clr.on, row.on)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ReadMore
        text={`New arrivals are designs that first arrived anywhere in the company in the last 45 days. Discounted is the designs on ${clearanceName || "the clearance list"}${clearanceCount ? ` (${clearanceCount} designs)` : ""}. ${clearanceCount ? "A new design on that list counts as discounted." : "No clearance list is running, so the discounted group is empty."} Regular is everything else. Every piece is in one group. Sold and sales are ${win.toLowerCase()} from ${from}.`}
        lines={3}
        className="mt-2 text-sm text-muted-foreground"
      />
    </>
  );
}

function Heads() {
  return (
    <>
      <TableHead className="text-right">In stock</TableHead>
      <TableHead className="text-right">Sold</TableHead>
      <TableHead className="text-right">Sales</TableHead>
    </>
  );
}

function GroupCells({ cell }: { cell: { on: number; sold: number; sales: number } }) {
  return (
    <>
      <TableCell className="text-right">{whole(cell.on)}</TableCell>
      <TableCell className="text-right">{whole(cell.sold)}</TableCell>
      <TableCell className="text-right">{money(cell.sales)}</TableCell>
    </>
  );
}

function SeasonTable({ rows }: { rows: Design[] }) {
  const by = new Map<string, { season: string; designs: number; sold: number; on: number; sales: number }>();
  for (const row of rows) {
    const item = by.get(row.season) || { season: row.season, designs: 0, sold: 0, on: 0, sales: 0 };
    item.designs += 1;
    item.sold += row.uL;
    item.on += row.on;
    item.sales += row.vL;
    by.set(row.season, item);
  }
  const list = [...by.values()].sort((a, b) => seasonKey(b.season) - seasonKey(a.season));
  const total = list.reduce((sum, row) => ({ season: "Total", designs: sum.designs + row.designs, sold: sum.sold + row.sold, on: sum.on + row.on, sales: sum.sales + row.sales }), { season: "Total", designs: 0, sold: 0, on: 0, sales: 0 });
  return (
    <>
      <div className="mt-4 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Season", "Designs", "Sold since arrival", "In stock now", "Sell-through %", "Sales since arrival"].map((head, index) => (
                <TableHead key={head} className={index ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...list, total].map((row) => (
              <TableRow key={row.season} className={row.season === "Total" ? "font-medium" : undefined}>
                <TableCell>{seasonName(row.season)}</TableCell>
                <TableCell className="text-right">{whole(row.designs)}</TableCell>
                <TableCell className="text-right">{whole(row.sold)}</TableCell>
                <TableCell className="text-right">{whole(row.on)}</TableCell>
                <TableCell className="text-right">{row.sold + row.on > 0 ? ((Math.max(0, row.sold) / (row.sold + row.on)) * 100).toFixed(1) + "%" : "—"}</TableCell>
                <TableCell className="text-right">{money(row.sales)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ReadMore text="The season is an estimate. There is no season on the product record, so a fashion or winter design is placed by the month it first arrived: March to August is spring / summer, and September to February is autumn / winter. Basics, accessories, footwear and perfume are all-year lines. Only designs in stock or sold this financial year are counted, so an older season shows what is left of it. Online sales from October 2025 through March 2026 are missing, so sold for those seasons is low." lines={3} className="mt-2 text-sm text-muted-foreground" />
    </>
  );
}

function seasonKey(name: string) {
  const match = /^(SS|AW)(\d\d)$/.exec(name);
  if (match) return +match[2] * 2 + (match[1] === "AW" ? 1 : 0);
  return name === "All-year lines" ? -1 : -2;
}

function seasonName(name: string) {
  const match = /^(SS|AW)(\d\d)$/.exec(name);
  if (!match) return name;
  return `${name} · ${match[1] === "SS" ? "Spring / Summer 20" : "Autumn / Winter 20"}${match[2]}`;
}

function CoverTable({ rows }: { rows: { name: string; on: number; u28: number }[] }) {
  const total = rows.reduce((sum, row) => ({ name: "Total", on: sum.on + row.on, u28: sum.u28 + row.u28 }), { name: "Total", on: 0, u28: 0 });
  const all = rows.length > 1 ? [...rows, total] : rows;
  return (
    <>
      <div className="mt-4 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              {["Location", "Pieces in stock", "Sold per week", "Weeks of supply", "Days of inventory"].map((head, index) => (
                <TableHead key={head} className={index ? "text-right" : undefined}>{head}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {all.map((row) => {
              const week = row.u28 / 4;
              const cover = week > 0 ? row.on / week : null;
              return (
                <TableRow key={row.name} className={row.name === "Total" ? "font-medium" : undefined}>
                  <TableCell>{row.name}</TableCell>
                  <TableCell className="text-right">{whole(row.on)}</TableCell>
                  <TableCell className="text-right">{week.toFixed(0)}</TableCell>
                  <TableCell className={cover != null && cover > 26 ? "text-right font-medium text-red-700" : cover != null && cover < 4 ? "text-right font-medium text-amber-700" : "text-right"}>{cover == null ? "—" : cover.toFixed(1)}</TableCell>
                  <TableCell className="text-right">{cover == null ? "—" : whole(cover * 7)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <ReadMore text="Weeks of supply is stock divided by the weekly sales of the last 4 weeks. More than 26 weeks is marked in red. Under 4 weeks is marked in amber." lines={2} className="mt-2 text-sm text-muted-foreground" />
    </>
  );
}
