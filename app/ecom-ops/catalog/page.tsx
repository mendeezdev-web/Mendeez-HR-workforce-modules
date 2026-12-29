import { Info } from "@/components/info";
import type { CatalogCheck, Triage } from "@/lib/types";
import Link from "next/link";
import { FallbackNote } from "@/components/fallback-note";
import { Shell } from "@/components/shell";
import { ReadMore } from "@/components/read-more";
import { fallbackFor } from "@/lib/live/fallback-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { publishCatalogAction } from "@/lib/actions/catalog";
import { ShopifyChanges } from "@/components/shopify-changes";
import { checkCatalogProduct } from "@/lib/live/catalog-publish";
import { canPublish } from "@/lib/live/shopify-publish";
import { getCatalogTriage } from "@/lib/live/catalog-triage";
import { requireModule } from "@/lib/access";
import { userMessage } from "@/lib/services/errors";

export const dynamic = "force-dynamic";

const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-PK");

function money(n: number | null | undefined) {
  return n == null ? "—" : "Rs " + pkr.format(Math.round(n));
}

// Live build from Shopify + GTech (cached 15 min); null when the live build fails.
async function load(): Promise<Triage | null> {
  try {
    return await getCatalogTriage();
  } catch {
    return null;
  }
}

export default async function CatalogSorterPage({ searchParams }: { searchParams: Promise<{ handle?: string; error?: string; done?: string; undone?: string }> }) {
  const email = await requireModule("ecom-ops");
  const q = await searchParams;
  const t = await load();
  const approver = canPublish(email);

  // live re-check of one product (Shopify + GTech), right before anyone publishes it
  let check: CatalogCheck | null = null;
  let checkError = "";
  if (q.handle) {
    try {
      check = await checkCatalogProduct(q.handle);
    } catch (e) {
      checkError = userMessage(e, "Could not check the product in Shopify.", 300);
    }
  }

  return (
    <Shell title="Catalog sorter" email={email}>
      <FallbackNote text={fallbackFor("catalog-triage")} />
      {!t ? (
        <p className="mt-4 text-sm text-muted-foreground">The live catalog build from Shopify and GTech did not return data. The reason is in the notice above.</p>
      ) : (
        <>
          <p className="mt-4 text-sm text-muted-foreground">Refreshed {t.refreshed_at}. <Info>Products that are active on Shopify but not published on the website, ranked for publishing. Use Check on a product: it re-checks Shopify and GTech live. Publishing to the Online Store is Ata&apos;s step and asks for a confirm tick.</Info></p>
          {q.error ? (
            <Card className="mt-4 text-red-700">
              <CardContent>{q.error}</CardContent>
            </Card>
          ) : null}
          {q.done ? (
            <Card className="mt-4 text-emerald-700">
              <CardContent>Published {q.done} to the website.</CardContent>
            </Card>
          ) : null}
          {checkError ? (
            <Card className="mt-4 text-red-700">
              <CardContent>{checkError}</CardContent>
            </Card>
          ) : null}
          {check ? (
            <section className="mt-4">
              <Card>
                <CardContent className="grid gap-3">
                  <h2 className="text-sm font-medium">{check.title} <span className="text-muted-foreground">/{check.handle}</span></h2>
                  <p className="text-sm text-muted-foreground">
                    Status {check.status} · {check.images} picture(s) · central stock {num.format(check.central_units)} units · {check.published_online ? "already on the Online Store" : "not on the Online Store yet"}
                  </p>
                  {check.blockers.map((b) => <ReadMore key={b} text={`Blocked: ${b}`} lines={2} className="text-sm text-red-700" />)}
                  {check.notes.map((n) => <ReadMore key={n} text={n} lines={2} className="text-sm text-amber-700" />)}
                  {check.can_publish ? (
                    <div className="rounded-lg bg-muted/50 p-3 text-sm">
                      <p className="font-medium">Preview: what publishing will change in Shopify</p>
                      <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                        {check.plan.set_active ? <li>Set the product to ACTIVE</li> : null}
                        {check.plan.publish_online ? <li>Publish it to the Online Store</li> : null}
                        {check.plan.alt_text ? <li>Write the alt text &quot;{check.plan.alt_text}&quot; on {check.plan.pictures_to_label} picture(s) with none</li> : null}
                        {!check.plan.set_active && !check.plan.publish_online && !check.plan.alt_text ? <li>Nothing to change</li> : null}
                      </ul>
                      <p className="mt-1 text-xs text-muted-foreground">Nothing is written until you tick the box and press Publish. Every write is logged.</p>
                    </div>
                  ) : null}
                  {check.can_publish && approver ? (
                    <form action={publishCatalogAction} className="grid gap-2">
                      <input type="hidden" name="handle" value={check.handle} />
                      <input type="hidden" name="seen" value={check.updated_at} />
                      <Label className="items-start leading-normal font-normal">
                        <Checkbox name="confirm" value="yes" className="mt-0.5" />
                        <span>Publish this product to the Online Store now.</span>
                      </Label>
                      <div>
                        <Button type="submit" className="h-9 w-fit px-4">Publish to website</Button>
                      </div>
                    </form>
                  ) : check.can_publish ? (
                    <p className="text-sm text-muted-foreground">This product can be published.</p>
                  ) : null}
                </CardContent>
              </Card>
            </section>
          ) : null}
          <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Unpublished, active</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(t.unpublished_active)}</p><p className="mt-1 text-sm text-muted-foreground">{num.format(t.with_central_stock)} with central stock</p></CardContent></Card>
            <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Photo-ready, in stock</p><p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(t.photo_ready_central)}</p><p className="mt-1 text-sm text-muted-foreground">{money(t.est_photoready_value_rs)} retail value</p></CardContent></Card>
            <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Central value (retail)</p><p className="mt-1 text-2xl font-semibold tabular-nums">{money(t.est_central_value_rs)}</p><p className="mt-1 text-sm text-muted-foreground">E-com only {money(t.est_ecom_value_rs)}</p></CardContent></Card>
            <Card><CardContent><p className="text-xs uppercase tracking-wide text-muted-foreground">Network value (retail)</p><p className="mt-1 text-2xl font-semibold tabular-nums">{money(t.est_network_value_rs)}</p><p className="mt-1 text-sm text-muted-foreground">Barcode match {t.match.match_rate_pct}%</p></CardContent></Card>
          </section>
          <ReadMore text={t.note} lines={2} className="mt-3 text-xs text-muted-foreground" />

          <ShopifyChanges email={email} kinds={["publish"]} back="/ecom-ops/catalog" undone={q.undone} />

          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">By category</h2>
          <Card className="mt-2 py-0">
            <CardContent className="px-0">
              <Table>
                <TableHeader><TableRow><TableHead>Category</TableHead><TableHead className="text-right">Products</TableHead><TableHead className="text-right">Central units</TableHead><TableHead className="text-right">Network units</TableHead><TableHead className="text-right">Central value</TableHead></TableRow></TableHeader>
                <TableBody>
                  {t.by_category.map((c) => (
                    <TableRow key={c.cat}><TableCell>{c.cat}</TableCell><TableCell className="text-right">{num.format(c.products)}</TableCell><TableCell className="text-right">{num.format(c.units_central)}</TableCell><TableCell className="text-right">{num.format(c.units_network)}</TableCell><TableCell className="text-right">{money(c.est_value_central)}</TableCell></TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <h2 className="mt-8 text-sm font-medium uppercase tracking-wide text-muted-foreground">Publish first{" "}<Info>Photo-ready products first (publishing costs nothing extra), then by central stock value.</Info></h2>
          <Card className="mt-2 py-0">
            <CardContent className="px-0">
              <Table>
                <TableHeader><TableRow><TableHead>Product</TableHead><TableHead>Category</TableHead><TableHead className="text-right">Price</TableHead><TableHead className="text-right">Central units</TableHead><TableHead className="text-right">Network units</TableHead><TableHead className="text-right">Central value</TableHead><TableHead>Photo</TableHead><TableHead>Created</TableHead><TableHead>Check</TableHead></TableRow></TableHeader>
                <TableBody>
                  {[...t.top].sort((a, b) => Number(b.has_img) - Number(a.has_img) || b.est_value_central - a.est_value_central).slice(0, 60).map((p) => (
                    <TableRow key={p.handle}>
                      <TableCell>{p.title}</TableCell>
                      <TableCell>{p.cat}</TableCell>
                      <TableCell className="text-right">{money(p.price)}</TableCell>
                      <TableCell className="text-right">{num.format(p.units_central)}</TableCell>
                      <TableCell className="text-right">{num.format(p.units_network)}</TableCell>
                      <TableCell className="text-right">{money(p.est_value_central)}</TableCell>
                      <TableCell>{p.has_img ? "Yes" : "No"}</TableCell>
                      <TableCell>{p.created}</TableCell>
                      <TableCell><Link className="underline underline-offset-4" href={`/ecom-ops/catalog?handle=${encodeURIComponent(p.handle)}`}>Check</Link></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </Shell>
  );
}
