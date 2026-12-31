import { Shell } from "@/components/shell";
import { ShopifyChanges } from "@/components/shopify-changes";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { requireWebsiteJobs } from "@/lib/access";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export default async function ShopifyChangesPage({ searchParams }: { searchParams: Promise<{ error?: string; undone?: string }> }) {
  const email = await requireWebsiteJobs();
  const q = await searchParams;
  return (
    <Shell title="Shopify changes" email={email} info={<>The newest 20 changes this app made in the store: who, when, and if it worked. Changes made in Shopify itself, or by the jobs on the laptop, are not in this list. The daily category order has its own list on the Category order page.</>}>
      {q.error ? <Alert variant="error"><AlertDescription className="text-inherit">{q.error}</AlertDescription></Alert> : null}
      <ShopifyChanges email={email} back="/website/changes" without="category_order" undone={q.undone} />
    </Shell>
  );
}
