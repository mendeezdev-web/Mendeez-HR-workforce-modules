// Courier money, read and saved (rules: lib/courier-money.ts). GTech challans + the courier files finance saved + the
// payment statements finance saved, set against each other for the couriers with no payment feed. Marks and the
// charge-per-parcel rate are finance's own words and live in app_config.
import { dbSelect } from "@/lib/api/db";
import { cached } from "@/lib/services/cache";
import { pktToday } from "@/lib/services/dates";
import { readAppConfig } from "@/lib/live/app-config";
import { courierShipments, pendingItems } from "@/lib/live/courier-recon";
import { getShopifyPayments } from "@/lib/live/shopify-payments";
import { courierMoney, ordOf, type Mark, type MoneyResult, type MoneySettings, type StatementMoneyLine } from "@/lib/courier-money";
import type { CourierCat } from "@/lib/types";

export const MONEY_MARKS_KEY = "courier_money_marks";
export const MONEY_SETTINGS_KEY = "courier_money_settings";
export type MarksDoc = { marks: Record<string, Mark> };
export type SettingsDoc = { couriers: MoneySettings };

export const marksDoc = (raw: unknown): MarksDoc => {
  const m = raw && typeof raw === "object" ? (raw as { marks?: unknown }).marks : null;
  return { marks: m && typeof m === "object" ? (m as Record<string, Mark>) : {} };
};
export const settingsDoc = (raw: unknown): SettingsDoc => {
  const c = raw && typeof raw === "object" ? (raw as { couriers?: unknown }).couriers : null;
  return { couriers: c && typeof c === "object" ? (c as MoneySettings) : {} };
};

type StatementRow = { id: number; courier: string; ref: string; file_name: string; rows: { cn?: string; order?: string; cod?: number; charges?: number; paid?: number; date?: string; ref?: string }[] };

async function build(): Promise<{ result: MoneyResult; error: string }> {
  const [shipments, pending, statements, marks, settings, shopify] = await Promise.all([
    courierShipments(),
    pendingItems(),
    dbSelect<StatementRow>("app_courier_statements", "select=id,courier,ref,file_name,rows&removed=is.null&order=id.asc&limit=2000").catch(() => [] as StatementRow[]),
    readAppConfig(MONEY_MARKS_KEY).then(marksDoc).catch(() => marksDoc(null)),
    readAppConfig(MONEY_SETTINGS_KEY).then(settingsDoc).catch(() => settingsDoc(null)),
    getShopifyPayments(),
  ]);
  // the courier's own latest word per parcel: the saved courier files, by CN or by order
  const fileCat = new Map<string, CourierCat>();
  // a line is found by its CN, and also by its order number, as the old dashboard did
  for (const it of pending.items) {
    fileCat.set(it.key, it.cat);
    const o = ordOf(it.order);
    if (o) fileCat.set(`O:${o}`, it.cat);
  }
  const lines: StatementMoneyLine[] = [];
  for (const st of statements) {
    for (const r of st.rows || []) lines.push({ courier: st.courier, cn: String(r.cn ?? ""), order: String(r.order ?? ""), cod: Number(r.cod) || 0, charges: Number(r.charges) || 0, paid: Number(r.paid) || 0, date: String(r.date ?? ""), ref: String(r.ref || st.ref || ""), upload: st.id, file: st.file_name });
  }
  const result = courierMoney({ shipments, fileCat, lines, marks: marks.marks, settings: settings.couriers, today: pktToday(), shopify: shopify?.orders ?? null });
  return { result, error: pending.error };
}

/** The money picture. Cached five minutes; a save of a statement, a mark or a rate clears it. */
export async function getCourierMoney() {
  return cached("courier:pending:money", 5 * 60, build);
}
