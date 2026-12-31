import Link from "next/link";
import type { CategoryOrderSwitch, WebsiteCategory, WebsiteProduct } from "@/lib/types";
import { Shell } from "@/components/shell";
import { ShopifyChanges } from "@/components/shopify-changes";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireWebsiteJobs } from "@/lib/access";
import { switchCategoryOrderAction } from "@/lib/actions/website";
import { CATEGORY_ORDER_DAYS, CATEGORY_ORDER_MIN } from "@/lib/constants";
import { categoriesToOrder, categoryOrderSwitch } from "@/lib/live/category-order";
import { categoryProducts } from "@/lib/live/website";
import { isCeoApprover } from "@/lib/powers";
import { isOrdered, orderPlan, stockGroup } from "@/lib/website";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function Category({ category, products }: { category: WebsiteCategory; products: WebsiteProduct[] }) {
  const plan = orderPlan(products);
  return (
    <section>
      <Link href="/website/order" className="text-sm underline underline-offset-4">All categories</Link>
      <h2 className="mt-3 font-heading text-lg font-semibold">{category.title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {plan.now.length} products on the website. {plan.hidden ? `${plan.hidden} more are in the category but not on the website.` : ""}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        {!isOrdered(category) ? "The daily job leaves this category alone." : plan.changed ? `By the rule, ${plan.changed} of them would stand in another place.` : "The order is as the rule wants it."}
      </p>
      {plan.move.length ? (
        <Alert variant="warning" className="mt-3">
          <AlertDescription className="text-inherit">
            {plan.move.length} sold-out {plan.move.length === 1 ? "product stands" : "products stand"} above products in stock: {plan.move.slice(0, 10).map((p) => `${p.title} (place ${p.place})`).join(", ")}{plan.move.length > 10 ? ` and ${plan.move.length - 10} more` : ""}.
          </AlertDescription>
        </Alert>
      ) : (
        <Alert variant="success" className="mt-3"><AlertDescription className="text-inherit">No sold-out product stands above one in stock.</AlertDescription></Alert>
      )}
      <Card className="mt-3 py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Place</TableHead><TableHead>On the website now</TableHead><TableHead className="text-right">Sold online</TableHead><TableHead className="text-right">Stock</TableHead><TableHead>By the rule</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {plan.now.slice(0, 100).map((p, i) => {
                const next = plan.next[i];
                return (
                  <TableRow key={p.handle}>
                    <TableCell>{i + 1}</TableCell>
                    <TableCell className="whitespace-normal"><a href={`https://mendeez.com/products/${encodeURIComponent(p.handle)}`} target="_blank" rel="noreferrer" className="underline underline-offset-4">{p.title}</a></TableCell>
                    <TableCell className="text-right tabular-nums">{p.sold || ""}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {p.stock > 0 ? p.stock : <Badge variant="outline" className="text-red-700">Sold out</Badge>}
                      {stockGroup(p) === 1 ? <div className="text-xs text-amber-700">{p.sizes[1] > 1 ? `${p.sizes[0]} of ${p.sizes[1]} sizes` : "Few left"}</div> : null}
                    </TableCell>
                    <TableCell className="whitespace-normal text-muted-foreground">{next.handle === p.handle ? "Same" : next.title}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      {plan.now.length > 100 ? <p className="mt-2 text-sm text-muted-foreground">The first 100 places of {plan.now.length}.</p> : null}
    </section>
  );
}

function Categories({ list }: { list: WebsiteCategory[] }) {
  return (
    <Card className="mt-4 py-0">
      <CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow><TableHead>Category</TableHead><TableHead className="text-right">Products</TableHead><TableHead className="text-right">Sold out, still showing</TableHead><TableHead>Order</TableHead><TableHead>Last changed in Shopify</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {list.map((c) => (
              <TableRow key={c.handle}>
                <TableCell><Link href={`/website/order?c=${encodeURIComponent(c.handle)}`} className="font-medium underline underline-offset-4">{c.title}</Link></TableCell>
                <TableCell className="text-right tabular-nums">{c.count}</TableCell>
                <TableCell className="text-right tabular-nums">{c.showing || ""}</TableCell>
                <TableCell>{isOrdered(c) ? "By the daily job" : c.manual ? "By hand" : <span className="text-amber-700">Sorted by Shopify</span>}</TableCell>
                <TableCell className="whitespace-nowrap">{when(c.updatedAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function Switch({ job, ata }: { job: CategoryOrderSwitch; ata: boolean }) {
  return (
    <Card>
      <CardContent className="grid gap-3">
        <p className="text-sm">
          <b>Daily order from this app: {job.on ? "on" : "off"}.</b>{" "}
          {job.on ? "It runs every morning at 07:40." : "Nothing is changed from here. The job on Ata's laptop still does it."}
          {job.at ? <span className="text-muted-foreground"> Set {when(job.at)} by {job.by}.</span> : null}
        </p>
        <p className="text-sm text-muted-foreground">
          The rule: products with enough stock first, then the ones with few left, then sold out. In each group, what sold most online in the last {CATEGORY_ORDER_DAYS} days comes first, then the newest; factory outlet pieces come last. &quot;Few left&quot; is fewer than {CATEGORY_ORDER_MIN.sizes} sizes in stock, or fewer than {CATEGORY_ORDER_MIN.pieces} pieces when there is one size. Sale, Best Sellers, Factory Outlet and Buy 2 Get 1 are left alone.
        </p>
        {ata ? (
          <form action={switchCategoryOrderAction} className="grid gap-2">
            <input type="hidden" name="to" value={job.on ? "off" : "on"} />
            {job.on ? null : (
              <Label className="items-start leading-normal font-normal">
                <Checkbox name="confirm" value="yes" className="mt-0.5" />
                <span>The category order job on the laptop is switched off, and the rule above is right.</span>
              </Label>
            )}
            <Button type="submit" variant="outline" className="w-fit">{job.on ? "Switch off" : "Switch on"}</Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}

export default async function CategoryOrderPage({ searchParams }: { searchParams: Promise<{ c?: string; ok?: string; error?: string; undone?: string }> }) {
  const email = await requireWebsiteJobs();
  const q = await searchParams;
  const { c } = q;
  const job = await categoryOrderSwitch().catch(() => null);
  let list: WebsiteCategory[] = [];
  let category: WebsiteCategory | undefined;
  let products: WebsiteProduct[] | null = null;
  let failed = false;
  try {
    list = await categoriesToOrder();
    category = list.find((x) => x.handle === c);
    if (category) products = await categoryProducts(category.handle);
  } catch (e) {
    console.error("[website] category order:", e instanceof Error ? e.message : e);
    failed = true;
  }
  return (
    <Shell title="Category order" email={email} info={<>The categories in the store&apos;s menus and New In, and the order of the products in each. Products count everything in the category, also what is not on the website. Read from Shopify, up to 15 minutes old.</>}>
      {q.ok ? <Alert variant="success" className="mb-4"><AlertDescription className="text-inherit">{q.ok}</AlertDescription></Alert> : null}
      {q.error ? <Alert variant="error" className="mb-4"><AlertDescription className="text-inherit">{q.error}</AlertDescription></Alert> : null}
      {job ? <Switch job={job} ata={isCeoApprover(email)} /> : <Alert variant="error"><AlertDescription className="text-inherit">The switch of the daily order could not be read.</AlertDescription></Alert>}
      {failed ? (
        <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">Shopify could not be read. Try again in a minute.</AlertDescription></Alert>
      ) : category && products ? (
        <div className="mt-4"><Category category={category} products={products} /></div>
      ) : (
        <>
          {c ? <Alert variant="warning" className="mt-4"><AlertDescription className="text-inherit">That category is not in the store&apos;s menus.</AlertDescription></Alert> : null}
          <Categories list={list} />
          <ShopifyChanges email={email} back="/website/order" kinds={["category_order"]} undone={q.undone} />
        </>
      )}
    </Shell>
  );
}
