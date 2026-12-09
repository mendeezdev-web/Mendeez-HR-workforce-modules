import { CARD } from "@/lib/constants";
import type { InventoryHit } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pager, pageHref, readPage, slicePage } from "@/components/pager";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dbConfigured } from "@/lib/api/gtech";
import { outletOf, searchGtechInventory } from "@/lib/live/gtech-demand";
import { Notice } from "./tabs";

const num = new Intl.NumberFormat("en-PK");

// G-Tech Inventory: search one barcode or product name across every outlet. Read only, public prices, units only.
export async function GtechInventoryTab({ q, page }: { q?: string; page?: string }) {
  if (!dbConfigured()) {
    return <Notice>The GTech SQL login is not set (DB_HOST, DB_USER and DB_PASSWORD in mendeez-live/.env.local). Search stays off until it is, then restart.</Notice>;
  }

  const term = (q || "").trim().slice(0, 60);
  let rows: InventoryHit[] = [];
  let truncated = false;
  let error = "";
  if (term) {
    try {
      const res = await searchGtechInventory(term);
      rows = res.rows;
      truncated = res.truncated;
    } catch {
      error = "GTech did not answer. Try again in a minute.";
    }
  }

  const list = slicePage(rows, readPage(page));
  const keep = { tab: "gtechinv", q: term || undefined };

  return (
    <>
      <div className="mt-4">
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Search all locations</h2>
        <p className="mt-1 text-xs text-muted-foreground">Type a barcode or part of a product name. Results show every outlet that holds it, in-stock first.</p>
        <form method="get" action="/ecom" className="mt-3 flex flex-wrap items-center gap-2">
          <input type="hidden" name="tab" value="gtechinv" />
          <Input name="q" defaultValue={term} placeholder="Barcode or product name" className="h-9 w-72" autoComplete="off" autoFocus />
          <Button type="submit" size="sm">Search</Button>
        </form>
      </div>

      {error ? <p className={`mt-4 text-sm text-red-700 ${CARD}`}>{error}</p> : null}

      {!term && !error ? <Notice>Type a barcode or product name to search.</Notice> : null}

      {term && !error && rows.length === 0 ? <Notice>No results for &quot;{term}&quot;.</Notice> : null}

      {rows.length ? (
        <>
          <p className="mt-4 text-xs text-muted-foreground tabular-nums">
            {num.format(rows.length)} rows{truncated ? " (first 5,000 shown; narrow the search)" : ""}
          </p>
          <div className="mt-2 overflow-x-auto rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Barcode</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead className="text-right">Balance qty</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.rows.map((r, i) => {
                  const inStock = r.balanceQty > 0;
                  const outlet = outletOf(r.loc);
                  return (
                    <TableRow key={`${r.loc}-${r.barcode}-${i}`}>
                      <TableCell className="font-mono text-xs text-muted-foreground">{r.barcode}</TableCell>
                      <TableCell className="max-w-[260px] truncate">{r.name}</TableCell>
                      <TableCell>{r.size}</TableCell>
                      <TableCell>{outlet ? outlet.short : r.loc}</TableCell>
                      <TableCell className={`text-right tabular-nums font-semibold ${inStock ? "text-emerald-700" : "text-red-700"}`}>{num.format(Math.round(r.balanceQty))}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.price > 0 ? `Rs ${num.format(Math.round(r.price))}` : "—"}</TableCell>
                      <TableCell>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${inStock ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
                          {inStock ? "In stock" : "Out"}
                        </span>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <Pager {...list} href={(n) => pageHref("/ecom", keep, n, "page")} />
        </>
      ) : null}
    </>
  );
}
