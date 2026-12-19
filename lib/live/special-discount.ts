// The special 25% discount log (app_config special_discounts; rules in lib/special-discount.ts). Server-only.
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { SD_KEY, sdDoc, summarize, type SdDoc, type SdEntry, type SdError, type SdSummary } from "@/lib/special-discount";

export async function readLog(): Promise<{ doc: SdDoc; updatedAt: string | null }> {
  const row = await readAppConfigRow<unknown>(SD_KEY);
  return { doc: sdDoc(row?.value), updatedAt: row?.updated_at ?? null };
}

/**
 * Changes the log and saves it only if nobody saved in between; on a clash it re-reads and applies the change again, up
 * to three times. `change` returns the new document, or an error code to hand back.
 */
export async function changeLog(by: string, change: (doc: SdDoc) => { doc: SdDoc; entry?: SdEntry } | { error: SdError }): Promise<{ ok: true; entry?: SdEntry } | { ok: false; error: SdError | "clash" }> {
  for (let tries = 0; tries < 3; tries++) {
    const cur = await readLog();
    const out = change(cur.doc);
    if ("error" in out) return { ok: false, error: out.error };
    if (await writeAppConfigIf<SdDoc>(SD_KEY, out.doc, by, cur.updatedAt)) return { ok: true, entry: out.entry };
  }
  return { ok: false, error: "clash" };
}

/** Entries for the shops given (all when `codes` is undefined), newest first. */
export async function listEntries(codes: string[] | undefined): Promise<SdEntry[]> {
  const { doc } = await readLog();
  return doc.entries.filter((e) => !codes || codes.includes(e.shop)).sort((a, b) => b.at.localeCompare(a.at));
}

export async function logSummary(month: string): Promise<SdSummary | null> {
  try {
    return summarize((await readLog()).doc.entries, month);
  } catch {
    return null;
  }
}
