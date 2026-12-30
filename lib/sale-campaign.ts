// The sale campaign as people may see it. Everything comes from one setting, the app_config document `red_november` (the
// key keeps its old name):
//   sales             the sale list (name, first day, last day), edited on /config/sales. It decides the name on a given day.
//   name, launch, to  the sale that the red tables, the zones and the prices in the same document were made for.
//
// Display only. Targets, pace and the clearance flags never read the list (lib/live/retail-sale.ts, retail-stock.ts,
// addon-reports-feed.ts).
import { SALE_LIST_MAX, SALE_NAME_MAX } from "@/lib/constants";
import type { SaleNow, SaleRow } from "@/lib/types";
import { pktToday } from "@/lib/services/dates";

// The setting, and promotions in GTech, can still carry a past sale's name. It must not come back on a screen.
const PAST_SALE = /\bred\s*nov(?:ember)?(?:-\d+)?\b|\bwinter\s*sale\b/gi;

/** The campaign's name for a screen; "" when none is stored or the stored one is a past sale's. */
export function campaignName(stored: unknown): string {
  const name = String(stored ?? "").trim();
  return name.search(PAST_SALE) >= 0 ? "" : name;
}

/** A GTech promotion's name without a past sale's name in it. The promotion code beside it still identifies it. */
export function withoutPastSale(name: string): string {
  return name.replace(PAST_SALE, "").replace(/\s+/g, " ").trim();
}

/** True from the launch day to the last day, both included, by the Pakistan date. */
export function campaignLive(sale: { launch?: unknown; to?: unknown }, today = pktToday()): boolean {
  return Boolean(sale.launch) && today >= String(sale.launch) && today <= String(sale.to || "");
}

/** A real calendar day written YYYY-MM-DD. */
const realDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;

/** The stored sale list, or null when none was ever saved. A row that cannot be read is left out. */
export function saleList(setup: { sales?: unknown }): SaleRow[] | null {
  if (!Array.isArray(setup.sales)) return null;
  return (setup.sales as Partial<SaleRow>[]).flatMap((r) => (r && String(r.name || "").trim() && realDay(r.first) && realDay(r.last) ? [{ name: String(r.name).trim(), first: r.first, last: r.last }] : []));
}

/**
 * The sale of one day, by the Pakistan date. Once a sale list is saved, only the list decides the name; before that, the
 * setup's own name and dates do. The red tables and zones show only while a sale is on AND the setup was made for that
 * day, so a new sale never shows the tables of the one before it.
 */
export function saleOn(setup: { name?: unknown; launch?: unknown; to?: unknown; sales?: unknown }, today = pktToday()): SaleNow {
  const covered = campaignLive(setup, today);
  const list = saleList(setup);
  if (!list) return { name: covered ? campaignName(setup.name) : "", live: covered, tables: covered };
  const now = list.find((s) => today >= s.first && today <= s.last);
  return now ? { name: now.name, live: true, tables: covered } : { name: "", live: false, tables: false };
}

/** Reads the form of /config/sales: name-0, first-0, last-0 and so on. An empty row is left out, which is how one is removed. */
export function readSaleForm(form: Record<string, string>): { ok: true; rows: SaleRow[] } | { ok: false; error: string } {
  const rows: SaleRow[] = [];
  for (let i = 0; i < SALE_LIST_MAX; i++) {
    const name = (form[`name-${i}`] || "").replace(/\s+/g, " ").trim();
    const first = (form[`first-${i}`] || "").trim();
    const last = (form[`last-${i}`] || "").trim();
    if (!name && !first && !last) continue;
    if (!name) return { ok: false, error: `Row ${i + 1} has dates but no name.` };
    if (name.length > SALE_NAME_MAX) return { ok: false, error: `The name in row ${i + 1} is longer than ${SALE_NAME_MAX} letters.` };
    if (!realDay(first) || !realDay(last)) return { ok: false, error: `${name} needs a first day and a last day.` };
    if (last < first) return { ok: false, error: `${name} ends before it starts.` };
    rows.push({ name, first, last });
  }
  rows.sort((a, b) => a.first.localeCompare(b.first));
  const clash = rows.findIndex((r, i) => i > 0 && r.first <= rows[i - 1].last);
  if (clash > 0) return { ok: false, error: `${rows[clash - 1].name} and ${rows[clash].name} share a day. Only one sale can run at a time.` };
  return { ok: true, rows };
}
