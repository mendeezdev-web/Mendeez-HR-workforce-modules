import Link from "next/link";
import type { WebsiteCategory, WebsiteProduct } from "@/lib/types";
import { Shell } from "@/components/shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireWebsiteJobs } from "@/lib/access";
import { categoryProducts, menuCategories } from "@/lib/live/website";
import { orderPlan } from "@/lib/website";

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
              <TableRow><TableHead>Place</TableHead><TableHead>On the website now</TableHead><TableHead className="text-right">Stock</TableHead><TableHead>With sold-out last</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {plan.now.slice(0, 100).map((p, i) => {
                const next = plan.next[i];
                return (
                  <TableRow key={p.handle}>
                    <TableCell>{i + 1}</TableCell>
                    <TableCell className="whitespace-normal"><a href={`https://mendeez.com/products/${encodeURIComponent(p.handle)}`} target="_blank" rel="noreferrer" className="underline underline-offset-4">{p.title}</a></TableCell>
                    <TableCell className="text-right tabular-nums">{p.stock > 0 ? p.stock : <Badge variant="outline" className="text-red-700">Sold out</Badge>}</TableCell>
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
                <TableCell>{c.manual ? "Set by hand or by the job" : <span className="text-amber-700">Sorted by Shopify</span>}</TableCell>
                <TableCell className="whitespace-nowrap">{when(c.updatedAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

export default async function CategoryOrderPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const email = await requireWebsiteJobs();
  const { c } = await searchParams;
  let list: WebsiteCategory[] = [];
  let category: WebsiteCategory | undefined;
  let products: WebsiteProduct[] | null = null;
  let failed = false;
  try {
    list = await menuCategories();
    category = list.find((x) => x.handle === c);
    if (category) products = await categoryProducts(category.handle);
  } catch (e) {
    console.error("[website] category order:", e instanceof Error ? e.message : e);
    failed = true;
  }
  return (
    <Shell title="Category order" email={email} info={<>The categories in the store&apos;s menus, and the order of the products in each. Products count everything in the category, also what is not on the website. Read from Shopify, up to 15 minutes old.</>}>
      <Alert><AlertDescription className="text-inherit">This page only shows. The order is changed by the daily job on Ata&apos;s laptop, and its full rules are not in this app yet. The only thing checked here is that sold-out products come last.</AlertDescription></Alert>
      {failed ? (
        <Alert variant="error" className="mt-4"><AlertDescription className="text-inherit">Shopify could not be read. Try again in a minute.</AlertDescription></Alert>
      ) : category && products ? (
        <div className="mt-4"><Category category={category} products={products} /></div>
      ) : (
        <>
          {c ? <Alert variant="warning" className="mt-4"><AlertDescription className="text-inherit">That category is not in the store&apos;s menus.</AlertDescription></Alert> : null}
          <Categories list={list} />
        </>
      )}
    </Shell>
  );
}
