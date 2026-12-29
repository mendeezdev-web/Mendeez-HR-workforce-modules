// Spend & budgets for the e-com report. Port of the legacy Spend section and finance-dashboard/api/billing/*.js.
// - Marketing lines: not connected. The legacy data/marketing/spend_ledger.json is no longer read, so there are none.
// - Tools and subscriptions: the e-commerce billing ledger, saved in the app as the app_config row `billing_ecom`.
//   Read live; a save writes the whole ledger back with the same schema the legacy billing routes used.
// - Card: what was actually paid, read-only summary from the card ledger. Upload stays on the Finance card page.
import { AUTHOR, BILLING_FALLBACK, BILLING_KEY, BILLING_SAVE_TRIES, DEPT, ISO_MONTH_RE } from "@/lib/constants";
import type { BillingActual, BillingDoc, BillingItem, SpendLedger, Summary } from "@/lib/types";
import { canOpen } from "@/lib/access";
import { maySetAdBudgets } from "@/lib/ad-budgets";
import { invalidate } from "@/lib/services/cache";
import { currentSummary } from "./card-ledger";
import { recordConfigChange } from "./config-history";
import { readAppConfig, readAppConfigRow, writeAppConfigIf } from "./app-config";
import { clearFallback, markFallback } from "./fallback-state";

// Who may see and change the ecom ledger. Legacy: admins and the 'ecom' and 'all' departments.
// Here: access (admin) or the ecom module, which is also what the page itself requires.
export function billingAccess(email: string) {
  return canOpen(email, "access") || canOpen(email, "ecom");
}

// Who may see the card summary. Legacy: admins and the finance head.
export function cardAccess(email: string) {
  return canOpen(email, "access") || canOpen(email, "finance");
}

// Legacy rule: tools with a zero price and no budget and no charge this month are shown as free, not as rows.
// Cancelled lines, ad spend (already in the marketing table) and SMS usage are left out.
export function toolRows(items: BillingItem[], month: string) {
  const paid: BillingItem[] = [];
  const free: BillingItem[] = [];
  for (const i of items) {
    if (i.status === "cancelled" || i.category === "ad_spend") continue;
    if (i.category === "usage" && /sms/i.test(i.platform || "")) continue;
    const isFree = i.amount != null && Number(i.amount) === 0 && i.budget_pkr == null && !(i.actuals && i.actuals[month]);
    (isFree ? free : paid).push(i);
  }
  return { paid, free };
}

export async function loadBillingEcom(email: string): Promise<{ items: BillingItem[]; source: string } | null> {
  if (!billingAccess(email)) return null;
  // the saved row; a missing or unreadable row is marked for the tab and shown as "not available", never as zero lines
  const doc = await readAppConfig<BillingDoc>(BILLING_KEY);
  if (!doc) {
    markFallback(BILLING_FALLBACK, "The tools and subscriptions list is not available: it is not saved in the app yet, or the app could not read it.");
    return { items: [], source: "none" };
  }
  clearFallback(BILLING_FALLBACK);
  return { items: Array.isArray(doc.items) ? doc.items : [], source: "live" };
}

// Marketing ad and SMS spend has no live feed yet, so there is no ledger. Always null: the view shows "not connected".
export function loadMarketingLedger(): SpendLedger | null {
  return null;
}

export async function loadCardSummary(email: string): Promise<Summary | null> {
  if (!cardAccess(email)) return null;
  try {
    return await currentSummary();
  } catch {
    return null;
  }
}

const BUDGET_REFUSED = "Only Ata and finance set budgets. Nothing was saved.";

// Plain rupees: blank is null; otherwise a whole number from 0 to 50 million. Anything else is refused.
function rupees(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 50_000_000) throw new Error("amount must be a number of rupees between 0 and 50,000,000");
  return n;
}

function checkMonth(m: string) {
  if (!ISO_MONTH_RE.test(m)) throw new Error("the month must be YYYY-MM");
  return m;
}

function applyActual(item: BillingItem, month: string, amount: number | null, caller: string, now: string) {
  const actuals: Record<string, BillingActual> = { ...(item.actuals || {}) };
  if (amount === null) delete actuals[month];
  else actuals[month] = { amount_pkr: amount, source: "typed", note: null, by: caller, at: now };
  item.actuals = actuals;
}

// A fresh read for a save. A missing ledger is refused (nothing is written over a ledger that was not seen), and an
// unreadable one throws from readAppConfig.
//
// The write carries the version that was read. When someone else saved in between, the change is applied again to the
// newer ledger (a change touches one line, so this keeps both people's work) instead of writing the old copy over it.
async function changeBillingDoc<T>(by: string, change: (cur: BillingDoc) => { doc: BillingDoc; result: T }): Promise<T> {
  for (let attempt = 0; attempt < BILLING_SAVE_TRIES; attempt++) {
    const row = await readAppConfigRow<BillingDoc>(BILLING_KEY);
    if (!row?.value) throw new Error("The tools and subscriptions list is not saved in the app, so nothing was changed.");
    const { doc, result } = change(row.value);
    if (await writeAppConfigIf(BILLING_KEY, doc, AUTHOR, row.updated_at)) {
      await recordConfigChange({ key: BILLING_KEY, by, screen: "ecom-report/spend", before: row.value, after: doc });
      return result;
    }
  }
  throw new Error("Someone else was saving this list at the same time. Nothing was changed. Try again.");
}

export async function updateBillingLine(args: {
  email: string;
  id: number;
  /** left out = kept as it is. Only Ata and finance change it. */
  budget?: unknown;
  /** left out = kept as it is */
  actual?: unknown;
  month: string;
}): Promise<BillingItem> {
  if (!billingAccess(args.email) && !maySetAdBudgets(args.email)) throw new Error("Not authorized for this department");
  if (!args.id) throw new Error("Invalid item id");
  const month = checkMonth(args.month);
  const budget = rupees(args.budget);
  const actual = rupees(args.actual);
  const now = new Date().toISOString();
  const saved = await changeBillingDoc(args.email, (cur) => {
    const items = (cur.items || []).slice();
    const idx = items.findIndex((i) => i.id === args.id);
    if (idx === -1) throw new Error(`Item ${args.id} not found`);
    const line: BillingItem = { ...items[idx] };
    if (args.budget !== undefined && budget !== (line.budget_pkr ?? null)) {
      if (!maySetAdBudgets(args.email)) throw new Error(BUDGET_REFUSED);
      line.budget_pkr = budget;
    }
    if (args.actual !== undefined) applyActual(line, month, actual, args.email, now);
    items[idx] = line;
    return { doc: { ...cur, items }, result: line };
  });
  invalidate("catalog:app-bill"); // the App bill card on Site Health reads this ledger
  return saved;
}

export async function addBillingLine(args: {
  email: string;
  name: string;
  budget?: unknown;
  actual: unknown;
  month: string;
}): Promise<BillingItem> {
  if (!billingAccess(args.email)) throw new Error("Not authorized for this department");
  const name = args.name.trim();
  if (!name) throw new Error("Give the new line a name.");
  if (name.length > 120) throw new Error("keep the name under 120 characters");
  const month = checkMonth(args.month);
  const budget = rupees(args.budget);
  const actual = rupees(args.actual);
  if (budget !== null && !maySetAdBudgets(args.email)) throw new Error(BUDGET_REFUSED);
  const now = new Date().toISOString();
  const item = await changeBillingDoc(args.email, (cur) => {
    const id = cur.next_id || 1;
    const line: BillingItem = {
      id,
      department: DEPT,
      platform: name,
      category: "subscription",
      amount: null,
      currency: "PKR",
      billing_cycle: "monthly",
      status: "active",
      notes: null,
      budget_pkr: budget,
    };
    applyActual(line, month, actual, args.email, now);
    return { doc: { schema_version: 1, department: DEPT, next_id: id + 1, items: [...(cur.items || []), line] }, result: line };
  });
  invalidate("catalog:app-bill");
  return item;
}
