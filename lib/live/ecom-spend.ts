// Spend & budgets for the e-com report. Port of the legacy Spend section and finance-dashboard/api/billing/*.js.
// - Marketing lines: not connected. The legacy data/marketing/spend_ledger.json is no longer read, so there are none.
// - Tools and subscriptions: the e-commerce billing ledger, saved in the app as the app_config row `billing_ecom`.
//   Read live; a save writes the whole ledger back with the same schema the legacy billing routes used.
// - Card: what was actually paid, read-only summary from the card ledger. Upload stays on the Finance card page.
import { canOpen } from "@/lib/access";
import { invalidate } from "@/lib/services/cache";
import type { SpendLedger } from "./marketing-extras";
import { currentSummary, type Summary } from "./card-ledger";
import { readAppConfig, writeAppConfig } from "./app-config";
import { clearFallback, markFallback } from "./fallback-state";

const BILLING_KEY = "billing_ecom";
const AUTHOR = "xsatta-commits";
export const BILLING_FALLBACK = "ecom-spend:billing";
const DEPT = "ecom";
const MONTH = /^20[0-9][0-9]-(0[1-9]|1[0-2])$/;

export type BillingActual = { amount_pkr: number; source: "typed" | "card"; note?: string | null; by?: string; at?: string };

export type BillingItem = {
  id: number;
  department: string;
  platform: string;
  category: string;
  amount: number | null;
  currency: string;
  billing_cycle: string;
  status: string;
  notes: string | null;
  budget_pkr?: number | null;
  actuals?: Record<string, BillingActual>;
};

type BillingDoc = { schema_version: number; department: string; next_id: number; items: BillingItem[] };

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

// Plain rupees: blank is null; otherwise a whole number from 0 to 50 million. Anything else is refused.
function rupees(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 50_000_000) throw new Error("amount must be a number of rupees between 0 and 50,000,000");
  return n;
}

function checkMonth(m: string) {
  if (!MONTH.test(m)) throw new Error("the month must be YYYY-MM");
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
async function readBillingDoc(): Promise<BillingDoc> {
  const cur = await readAppConfig<BillingDoc>(BILLING_KEY, { fresh: true });
  if (!cur) throw new Error("The tools and subscriptions list is not saved in the app, so nothing was changed.");
  return cur;
}

export async function updateBillingLine(args: {
  email: string;
  id: number;
  budget: unknown;
  actual: unknown;
  month: string;
}): Promise<BillingItem> {
  if (!billingAccess(args.email)) throw new Error("Not authorized for this department");
  if (!args.id) throw new Error("Invalid item id");
  const month = checkMonth(args.month);
  const budget = rupees(args.budget);
  const actual = rupees(args.actual);
  const now = new Date().toISOString();
  const cur = await readBillingDoc();
  const items = (cur.items || []).slice();
  const idx = items.findIndex((i) => i.id === args.id);
  if (idx === -1) throw new Error(`Item ${args.id} not found`);
  const saved: BillingItem = { ...items[idx], budget_pkr: budget };
  applyActual(saved, month, actual, args.email, now);
  items[idx] = saved;
  await writeAppConfig(BILLING_KEY, { ...cur, items }, AUTHOR);
  invalidate("catalog:app-bill"); // the App bill card on Site Health reads this ledger
  return saved;
}

export async function addBillingLine(args: {
  email: string;
  name: string;
  budget: unknown;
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
  const now = new Date().toISOString();
  const cur = await readBillingDoc();
  const id = cur.next_id || 1;
  const item: BillingItem = {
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
  applyActual(item, month, actual, args.email, now);
  await writeAppConfig(
    BILLING_KEY,
    { schema_version: 1, department: DEPT, next_id: id + 1, items: [...(cur.items || []), item] },
    AUTHOR,
  );
  invalidate("catalog:app-bill");
  return item;
}
