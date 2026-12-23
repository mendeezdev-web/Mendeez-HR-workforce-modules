import { CENTRAL_WAREHOUSE, DEMAND_ERROR_TEXT, MAX_STOCK_DESIGNS, MAX_STOCK_QTY, STOCK_ERROR_TEXT, STOCK_SIZE_ORDER } from "@/lib/constants";
import type { StockVariant } from "@/lib/types";
import Link from "next/link";
import { NavMenu } from "@/components/nav-menu";
import { ReadMore } from "@/components/read-more";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { requireModule, shopLock } from "@/lib/access";
import { pickShop, scopedShopsOrLeave } from "@/lib/access-shops";
import { raiseStockDemand } from "@/lib/actions/outlet-demand";
import { getStockLookup } from "@/lib/live/stock-lookup-feed";
import { searchVariants, warehouseHolds } from "@/lib/stock-request-rules";

export const dynamic = "force-dynamic";

function sizeRank(size: string) {
  const i = STOCK_SIZE_ORDER.indexOf(size);
  return i === -1 ? STOCK_SIZE_ORDER.length : i;
}

function sizesOf(v: StockVariant): string[] {
  return Object.keys(v.sizes).sort((a, b) => sizeRank(a) - sizeRank(b) || a.localeCompare(b));
}

// Stock request for a shop: search the stock list, enter quantities by size, send to the warehouse. Outlets module.
export default async function OutletStockRequestPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; q?: string; e?: string }>;
}) {
  const email = await requireModule("outlets");
  const raw = await searchParams;
  const locked = shopLock(email);
  const shops = await scopedShopsOrLeave(email);
  const shop = pickShop(shops, raw.shop);
  const q = (raw.q ?? "").trim().slice(0, 60);

  let loadError = "";
  let found: { rows: StockVariant[]; total: number } = { rows: [], total: 0 };
  if (q) {
    try {
      const feed = await getStockLookup();
      found = searchVariants(feed.variants as StockVariant[], q);
    } catch {
      loadError = "The stock list could not be read just now. Try again in a few minutes.";
    }
  }
  const flag = raw.e ? (STOCK_ERROR_TEXT[raw.e] ?? DEMAND_ERROR_TEXT[raw.e] ?? "") : "";

  return (
    <Shell title="Ask for stock" email={email}>
      <div className="flex flex-wrap items-center gap-3">
        {shops.length > 1 ? <NavMenu label="Shop" items={shops.map((item) => ({ href: `/outlets/demand/stock?shop=${item.code}`, label: item.name, current: item.code === shop.code }))} /> : null}
        <Link href={`/outlets/demand?shop=${shop.code}`} className="text-sm underline">Back to demand</Link>
      </div>
      <ReadMore
        text={`${shop.name}. Search by design code, name, colour, category, or the start of a barcode. Enter how many of each size you need, then send one request for everything. Up to ${MAX_STOCK_DESIGNS} designs and ${MAX_STOCK_QTY} pieces a size. Beside each size: what this shop holds now, and what the warehouse holds. You can ask only for what the warehouse holds: a size it has none of cannot be asked for, and a larger quantity is cut down to what it has. The stock list is live but moves during the day, so the warehouse checks it again before sending.`}
        lines={3}
        className="mt-4 text-sm text-muted-foreground"
      />
      {flag ? <Alert variant={raw.e === "raised" || raw.e === "raised-cut" ? "success" : "error"} className="mt-4"><AlertDescription className="text-inherit">{flag}</AlertDescription></Alert> : null}
      {loadError ? <Card className="mt-4"><CardContent>{loadError}</CardContent></Card> : null}

      <form action="/outlets/demand/stock" className="mt-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="shop" value={shop.code} />
        <div className="grid gap-2">
          <Label htmlFor="q">Find a design</Label>
          <Input id="q" name="q" defaultValue={q} maxLength={60} placeholder="LW-1, lawn, blue, 0011" className="w-72 max-w-full" />
        </div>
        <Button type="submit" variant="outline">Search</Button>
      </form>

      {q && !loadError ? (
        found.rows.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">Nothing in the stock list matches {q}.</p>
        ) : (
          <form action={raiseStockDemand} className="mt-4 grid gap-3">
            <input type="hidden" name="shop" value={shop.code} />
            <p className="text-sm text-muted-foreground">
              {found.total} matching colour{found.total === 1 ? "" : "s"}{found.total > found.rows.length ? `, the first ${found.rows.length} shown. Search more narrowly to see the rest` : ""}. Enter quantities for the ones you need.
            </p>
            {found.rows.map((v, i) => {
              const here = v.loc[shop.code];
              return (
                <Card key={v.key}>
                  <CardContent>
                    <fieldset className="grid gap-2">
                      <legend className="px-1 pb-2 text-sm font-medium">
                        {v.d} · {v.col} · {v.nm}
                        <span className="ml-2 font-normal text-muted-foreground">{v.cat}{v.bcs[0] ? ` · ${v.bcs[0]}` : ""}</span>
                      </legend>
                      <input type="hidden" name={`key:${i}`} value={v.key} />
                      <div className="flex flex-wrap gap-4">
                        {sizesOf(v).map((size) => {
                          const heldHere = here?.sz?.[size] ?? 0;
                          const avail = warehouseHolds(v, size, CENTRAL_WAREHOUSE);
                          const most = Math.min(avail, MAX_STOCK_QTY);
                          const id = `q-${i}-${size}`;
                          return (
                            <div key={size} className="grid gap-1">
                              <Label htmlFor={id}>
                                {size} <span className="font-normal text-muted-foreground">(here {heldHere} · warehouse {avail})</span>
                              </Label>
                              {avail > 0 ? (
                                <Input id={id} name={`q:${i}:${size}`} type="number" min={0} max={most} step={1} inputMode="numeric" defaultValue="" placeholder="0" title={`Only ${avail} piece${avail === 1 ? " is" : "s are"} available. You can request a maximum of ${most}.`} className="w-24" />
                              ) : (
                                <Input id={id} disabled placeholder="none" title="The warehouse holds none of this size, so it cannot be asked for." className="w-24" />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </fieldset>
                  </CardContent>
                </Card>
              );
            })}
            <Card>
              <CardContent className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="priority">Priority</Label>
                  <NativeSelect id="priority" name="priority" defaultValue="normal">
                    <NativeSelectOption value="normal">Normal</NativeSelectOption>
                    <NativeSelectOption value="urgent">Urgent</NativeSelectOption>
                  </NativeSelect>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="note">Note (optional)</Label>
                  <Textarea id="note" name="note" rows={2} maxLength={240} />
                </div>
                <div className="sm:col-span-2">
                  <Button type="submit">Send stock request</Button>
                </div>
              </CardContent>
            </Card>
          </form>
        )
      ) : null}
    </Shell>
  );
}
