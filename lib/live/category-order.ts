import { CATEGORY_ORDER_ALSO, CATEGORY_ORDER_BY, CATEGORY_ORDER_KEY } from "@/lib/constants";
import type { CategoryOrderSwitch, WebsiteCategory } from "@/lib/types";
import { shopifyGraph } from "@/lib/api/shopify";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { reorderCategory } from "@/lib/live/shopify-write";
import { menuCategories, readCategory } from "@/lib/live/website";
import { isCeoApprover } from "@/lib/powers";
import { invalidatePrefix } from "@/lib/services/cache";
import { userMessage } from "@/lib/services/errors";
import { isOrdered, orderPlan, wantedOrder } from "@/lib/website";

// The daily category order. OFF until Ata switches it on: the same job runs every morning on Ata's laptop, and only one of
// the two may run. It touches only categories that are ordered by hand already, and never a product.

const number = (gid: string) => gid.split("/").pop()!;

export async function categoryOrderSwitch(): Promise<CategoryOrderSwitch> {
  return (await readAppConfigRow<CategoryOrderSwitch>(CATEGORY_ORDER_KEY))?.value ?? { on: false };
}

/** Switches the daily job on or off. Ata only. Returns what went wrong, or "". */
export async function switchCategoryOrder(email: string, on: boolean): Promise<string> {
  if (!isCeoApprover(email)) return "Only Ata switches the category order on or off.";
  const row = await readAppConfigRow<CategoryOrderSwitch>(CATEGORY_ORDER_KEY);
  const next: CategoryOrderSwitch = { on, by: email, at: new Date().toISOString() };
  if (!(await writeAppConfigIf(CATEGORY_ORDER_KEY, next, email, row?.updated_at ?? null))) return "Somebody changed this at the same moment. Look again.";
  await recordConfigChange({ key: CATEGORY_ORDER_KEY, by: email, screen: "Website, category order", before: row?.value ?? null, after: next });
  return "";
}

/** The categories in the store's menus, and New In. */
export async function categoriesToOrder(): Promise<WebsiteCategory[]> {
  const [menu, also] = await Promise.all([
    menuCategories(),
    shopifyGraph<Record<string, { id: string; handle: string; title: string; sortOrder: string; updatedAt: string; productsCount: { count: number } } | null>>(
      `{${CATEGORY_ORDER_ALSO.map((h, i) => `c${i}:collectionByHandle(handle:${JSON.stringify(h)}){id handle title sortOrder updatedAt productsCount{count}}`).join(" ")}}`,
    ),
  ]);
  const more = Object.values(also).flatMap((c) => (c && !menu.some((m) => m.id === c.id) ? [{ id: c.id, handle: c.handle, title: c.title, manual: c.sortOrder === "MANUAL", count: c.productsCount.count, updatedAt: c.updatedAt, showing: 0 }] : []));
  return [...menu, ...more];
}

export type CategoryOrderRun = {
  state: "off" | "dry_run" | "done";
  /** `products` = how many stand in another place than before */
  changed: { title: string; products: number }[];
  same: number;
  failed: { title: string; error: string }[];
};

/** Puts every category in order that is not. `dryRun` says what it would do, also while the switch is off, and changes nothing. */
export async function runCategoryOrder({ dryRun = false, budgetMs = 240_000 }: { dryRun?: boolean; budgetMs?: number } = {}): Promise<CategoryOrderRun> {
  const run: CategoryOrderRun = { state: dryRun ? "dry_run" : "done", changed: [], same: 0, failed: [] };
  if (!dryRun && !(await categoryOrderSwitch()).on) return { ...run, state: "off" };
  const stop = Date.now() + budgetMs;
  const todo = (await categoriesToOrder()).filter(isOrdered);

  const one = async (c: WebsiteCategory) => {
    if (Date.now() > stop) throw new Error("There was no time left for it. The next run takes it.");
    const products = await readCategory(c.handle);
    if (!products) throw new Error("The category could not be read.");
    const { changed } = orderPlan(products);
    if (!changed) return void run.same++;
    if (!dryRun) {
      const done = await reorderCategory(CATEGORY_ORDER_BY, { id: c.id, title: c.title, order: wantedOrder(products).map(number) });
      if (!done.ok) throw new Error(done.error);
    }
    run.changed.push({ title: c.title, products: changed });
  };
  // three at a time: Shopify slows down a key that asks for more
  await Promise.all(
    [0, 1, 2].map(async () => {
      for (let c = todo.shift(); c; c = todo.shift()) {
        try {
          await one(c);
        } catch (e) {
          run.failed.push({ title: c.title, error: userMessage(e, "Shopify could not be read.") });
        }
      }
    }),
  );
  if (run.changed.length && !dryRun) invalidatePrefix("website:");
  return run;
}
