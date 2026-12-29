"use server";

import type { DemandResult } from "@/lib/types";
import { dbConfigured } from "@/lib/api/gtech";
import { allocateDemand, getBarcodeStockLive, sanitizeDemandList } from "@/lib/live/gtech-demand";
import { requireModule } from "@/lib/access";

// Read-only: looks one barcode up in GTech and adds it to the demand list the browser holds. Nothing is written
// to GTech or to disk. The list comes back in the result and is kept in the page's state.
export async function addDemandLine(list: unknown, barcode: unknown, pieces: unknown): Promise<DemandResult> {
  await requireModule("ecom", undefined, { reads: true });
  const current = sanitizeDemandList(list);
  const bc = String(barcode ?? "").trim();
  const pcs = Number(pieces);

  if (!/^[A-Za-z0-9-]{1,30}$/.test(bc)) return { ok: false, message: "Enter the barcode (letters, digits or a dash).", list: current };
  if (!Number.isInteger(pcs) || pcs < 1 || pcs > 100000) return { ok: false, message: "Enter the number of pieces (1 or more).", list: current };
  if (!dbConfigured()) return { ok: false, message: "The GTech SQL login is not set, so stock cannot be read.", list: current };

  let hits;
  try {
    hits = await getBarcodeStockLive(bc); // live: allocation must not use a cached figure
  } catch {
    return { ok: false, message: "GTech did not answer. Try again in a minute.", list: current };
  }
  return allocateDemand(current, bc, pcs, hits);
}
