// Petty cash book in Supabase. Each entry is one row in app_petty_cash (id PC-<shop>-<entry no>, the document in `doc`).
// The float and each shop's settings are in app_config under key "petty_cash" (written by scripts/import-petty-cash.mjs).
// Server-only. Every call throws when Supabase cannot be read or written.
import { dbDelete, dbInsert, dbSelect, eq } from "@/lib/api/db";
import { readAppConfig, writeAppConfig } from "@/lib/live/app-config";
import { DEFAULT_REMINDER_HOURS, DEFAULT_TRIGGER_PCT, type PettyEntry } from "@/lib/petty-cash-rules";

export const PETTY_TABLE = "app_petty_cash";
export const PETTY_CONFIG_KEY = "petty_cash";

export type PettyStore = {
  store_name?: string;
  float_pkr: number;
  float_set_by?: string | null;
  float_set_at?: string | null;
  last_topup_request_at?: string | null;
  next_entry_id?: number;
};

export type PettyConfig = {
  schema_version?: number | null;
  trigger_pct?: number | null;
  topup_reminder_hours?: number | null;
  stores: Record<string, PettyStore>;
};

/** The petty settings. `fresh` reads now, for a read-modify-write. Missing config reads as an empty book. */
export async function readPettyConfig(fresh = false): Promise<PettyConfig> {
  const value = await readAppConfig<PettyConfig>(PETTY_CONFIG_KEY, fresh ? { fresh: true } : undefined);
  return { ...value, stores: value?.stores ?? {} };
}

export function triggerSettings(config: PettyConfig) {
  return {
    triggerPct: Number(config.trigger_pct) || DEFAULT_TRIGGER_PCT,
    reminderHours: Number(config.topup_reminder_hours) || DEFAULT_REMINDER_HOURS,
  };
}

export async function savePettyConfig(config: PettyConfig, by: string): Promise<void> {
  await writeAppConfig(PETTY_CONFIG_KEY, config, by);
}

/** Every entry of one shop, or of all shops. Oldest first, by entry number within a shop. */
export async function listPettyEntries(shopCode?: string): Promise<PettyEntry[]> {
  const filter = shopCode ? `&id=like.${encodeURIComponent(`PC-${shopCode}-*`)}` : "&id=like.PC-*";
  // Supabase returns at most 1000 rows per request, so the book is read page by page.
  const rows: { doc: PettyEntry }[] = [];
  for (;;) {
    const batch = await dbSelect<{ doc: PettyEntry }>(PETTY_TABLE, `select=doc${filter}&order=id.asc&limit=1000&offset=${rows.length}`);
    rows.push(...batch);
    if (batch.length === 0 || rows.length >= 50000) break;
  }
  return rows
    .map((r) => r.doc)
    .sort((a, b) => (a.shop_code === b.shop_code ? Number(a.id) - Number(b.id) : a.shop_code.localeCompare(b.shop_code)));
}

function rowId(shopCode: string, entryNo: number) {
  return `PC-${shopCode}-${entryNo}`;
}

/**
 * Adds one entry. The next number is one more than the shop's highest, and the row id is the primary key, so two
 * saves at the same moment cannot both take the same number: the second insert fails and is retried with the next one.
 */
export async function appendPettyEntry(
  shopCode: string,
  entry: Omit<PettyEntry, "id" | "shop_code">,
  updatedBy: string,
  entryDate: string,
): Promise<PettyEntry> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = await listPettyEntries(shopCode);
    const next = existing.reduce((max, e) => Math.max(max, Number(e.id) || 0), 0) + 1;
    const doc: PettyEntry = { ...entry, id: next, shop_code: shopCode };
    try {
      await dbInsert(PETTY_TABLE, [{ id: rowId(shopCode, next), entry_date: entryDate, doc, updated_by: updatedBy }]);
      return doc;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("petty entry insert failed");
}

/** Removes an entry that must not stand (used only when a concurrent expense overdrew the box). */
export async function removePettyEntry(shopCode: string, entryNo: number | string): Promise<void> {
  await dbDelete(PETTY_TABLE, `id=${eq(rowId(shopCode, Number(entryNo)))}`);
}
