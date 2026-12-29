import { SPEND_CATEGORIES, SPEND_CURRENCIES, SPEND_CYCLES, SPEND_STATUSES, SUPABASE_PAGE } from "@/lib/constants";
import type { SpendDoc, SpendInput, SpendItem, SpendRow } from "@/lib/types";
import { dbDelete, dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

// Marketing billing ledger (subscriptions, usage and ad-spend lines). This is the legacy Spend tab.
// Lines are stored in the app table app_spend_items. No legacy snapshot is
// read: with no lines the list is empty and the page says so.

function fromRow(r: SpendRow): SpendItem {
  return {
    id: r.id,
    platform: r.platform,
    category: r.category,
    amount: r.amount,
    currency: r.currency,
    billing_cycle: r.billing_cycle,
    card_label: r.card_label,
    status: r.status,
    next_charge_date: r.next_charge_date,
    notes: r.notes,
    entered_by: r.entered_by,
    entered_at: new Date(r.entered_at).toISOString(),
    updated_at: r.updated_at ? new Date(r.updated_at).toISOString() : undefined,
    updated_by: r.updated_by ?? undefined,
  };
}

// Pages through the table so a read is never silently cut at the API's row cap.
async function readAll(): Promise<SpendRow[]> {
  const rows: SpendRow[] = [];
  for (let from = 0; ; from += SUPABASE_PAGE) {
    const page = await dbSelect<SpendRow>("app_spend_items", `select=*&order=id.asc&limit=${SUPABASE_PAGE}&offset=${from}`);
    rows.push(...page);
    if (page.length < SUPABASE_PAGE) return rows;
  }
}

async function findSpend(id: number): Promise<SpendItem | null> {
  if (!Number.isInteger(id)) return null;
  const [row] = await dbSelect<SpendRow>("app_spend_items", `select=*&id=${eq(id)}`);
  return row ? fromRow(row) : null;
}

export async function loadSpend(): Promise<SpendDoc> {
  const rows = await readAll();
  return { items: rows.map(fromRow) };
}

/** Rupees, or null for a dollar line when there is no exchange rate (lib/api/fx.ts usdRates). Never a dollar added as a rupee. */
export function toPkr(amount: number, currency: string, usdRate: number | null): number | null {
  if (currency.toUpperCase() === "PKR") return amount;
  return usdRate ? amount * usdRate : null;
}

// A line's cost per month. Annual lines are spread over 12; one-time lines do not recur.
export function monthlyPkr(item: SpendItem, usdRate: number | null): number | null {
  const amt = Number(item.amount) || 0;
  const monthly = item.billing_cycle === "annual" ? amt / 12 : item.billing_cycle === "one_time" ? 0 : amt;
  return toPkr(monthly, item.currency, usdRate);
}

export function spendSummary(items: SpendItem[], usdRate: number | null) {
  const today = new Date();
  const in30 = new Date(today.getTime() + 30 * 864e5);
  let monthly = 0;
  let active = 0;
  let cashDue = 0;
  let unpriced = 0;
  // lines with an amount in dollars and no rate to convert it: left out of the totals and counted here
  let unconverted = 0;
  for (const it of items) {
    const inRupees = monthlyPkr(it, usdRate);
    if (inRupees == null) unconverted += it.amount ? 1 : 0;
    else monthly += inRupees;
    if (it.status === "active") active++;
    if (it.amount === null || it.amount === undefined) unpriced++;
    if (it.next_charge_date) {
      const d = new Date(it.next_charge_date);
      if (!Number.isNaN(d.getTime()) && d >= today && d <= in30) cashDue += toPkr(Number(it.amount) || 0, it.currency, usdRate) ?? 0;
    }
  }
  return { monthly, active, cashDue, unpriced, unconverted, total: items.length };
}

function clean(value: string, max: number): string | null {
  const t = value.trim().slice(0, max);
  return t ? t : null;
}

function pick(value: string, allowed: readonly string[], fallback: string): string {
  return allowed.includes(value) ? value : fallback;
}

export async function saveSpendItem(id: number | null, input: SpendInput, by: string) {
  const platform = input.platform.trim();
  if (!platform) throw new Error("Platform is required.");

  const amountText = input.amount.trim();
  let amount: number | null = null;
  if (amountText !== "") {
    const n = Number(amountText);
    if (!Number.isFinite(n) || n < 0) throw new Error("Amount must be a number, 0 or more.");
    amount = n;
  }
  const date = input.next_charge_date.trim();
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Next charge date must be YYYY-MM-DD.");

  const current = id === null ? null : await findSpend(id);
  if (id !== null && !current) throw new Error("Spend line not found.");

  // Fields this form does not show are left as they are on an update.
  const fields = {
    platform: platform.slice(0, 120),
    category: pick(input.category, SPEND_CATEGORIES, current?.category ?? "subscription"),
    amount,
    currency: pick(input.currency.toUpperCase(), SPEND_CURRENCIES, current?.currency ?? "USD"),
    billing_cycle: pick(input.billing_cycle, SPEND_CYCLES, current?.billing_cycle ?? "monthly"),
    card_label: clean(input.card_label, 80),
    status: pick(input.status, SPEND_STATUSES, current?.status ?? "active"),
    next_charge_date: date || null,
    notes: clean(input.notes, 1000),
  };

  const now = new Date().toISOString();
  if (!current) {
    await dbInsert("app_spend_items", [{ ...fields, entered_by: by, entered_at: now }]);
  } else {
    const rows = await dbUpdate<SpendRow>("app_spend_items", `id=${eq(current.id)}`, {
      ...fields,
      updated_at: now,
      updated_by: by,
    });
    if (rows.length === 0) throw new Error("Spend line not found.");
  }
}

export async function deleteSpendItem(id: number) {
  const current = await findSpend(id);
  if (!current) throw new Error("Spend line not found.");
  await dbDelete("app_spend_items", `id=${eq(id)}`);
}
