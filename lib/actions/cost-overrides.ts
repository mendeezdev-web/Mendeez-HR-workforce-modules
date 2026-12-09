"use server";

import { COST_OVERRIDES_PAGE } from "@/lib/constants";
import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { changedRows, readCostRow } from "@/lib/cost-overrides-form";
import { costsFor, insertCost, updateCost } from "@/lib/records/cost-overrides";

function back(q: string, flag: string, extra = ""): never {
  const qs = [q ? `q=${encodeURIComponent(q)}` : "", `e=${encodeURIComponent(flag)}`, extra].filter(Boolean).join("&");
  redirect(`${COST_OVERRIDES_PAGE}?${qs}`);
}

// Saves the edited rows on the list. Only rows whose cost or retail changed are written, and each one only if its
// version has not moved on. Rows that were refused say so; the other rows still save.
export async function saveCostRows(formData: FormData) {
  const email = await requireModule("finance");
  const q = String(formData.get("q") ?? "");

  const barcodes = formData.getAll("barcode").map(String);
  const versions = formData.getAll("version").map(String);
  const costs = formData.getAll("cost").map(String);
  const retails = formData.getAll("retail").map(String);
  if (![versions, costs, retails].every((a) => a.length === barcodes.length)) back(q, "save");

  const posted = barcodes.map((barcode, i) => ({ barcode, version: Number(versions[i]), cost: costs[i], retail: retails[i] }));
  let stored;
  try {
    stored = await costsFor(barcodes);
  } catch {
    back(q, "save");
  }
  const { changes, error } = changedRows(
    posted,
    new Map([...stored].map(([b, r]) => [b, { doc: r.doc, version: r.version }])),
  );
  if (error) back(q, error);
  if (changes.length === 0) back(q, "nothing");

  let saved = 0;
  let refused = 0;
  for (const c of changes) {
    try {
      if (await updateCost(c.barcode, c.value, c.version, email)) saved++;
      else refused++;
    } catch {
      refused++;
    }
  }
  if (refused > 0) back(q, "partial", `saved=${saved}&refused=${refused}`);
  back(q, "saved", `n=${saved}`);
}

// Adds a barcode that is not in the list yet.
export async function addCostRow(formData: FormData) {
  const email = await requireModule("finance");
  const row = readCostRow({
    barcode: String(formData.get("barcode") ?? ""),
    cost: String(formData.get("cost") ?? ""),
    retail: String(formData.get("retail") ?? ""),
  });
  if (!row.ok) back("", row.error);

  let exists: boolean;
  try {
    exists = (await costsFor([row.value.barcode])).size > 0;
  } catch {
    back(row.value.barcode, "save");
  }
  if (exists) back(row.value.barcode, "exists");

  try {
    await insertCost(row.value, email);
  } catch {
    back(row.value.barcode, "save");
  }
  back(row.value.barcode, "added");
}
