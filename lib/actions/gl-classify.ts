"use server";

import { redirect } from "next/navigation";
import { person, requireWrite, shopLock } from "@/lib/access";
import { CASH_FINANCE_ROLES } from "@/lib/constants";
import { getGlMonth } from "@/lib/api/gl";
import { readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import { recordConfigChange } from "@/lib/live/config-history";
import { invalidatePrefix } from "@/lib/services/cache";
import { classifyAccounts, type ClassDoc, type Pick } from "@/lib/gl-classify";

// Giving the accounts the ledger left out a class. This changes every balance-sheet and P&L figure, so it is open only to
// the finance roles that handle money, and every save is kept in the settings history with the file as it was before.

const KEY = "gl_classification";
const back = (flag: string): never => redirect(`/finance/ledger?${flag}`);
const stamp = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);

export async function classifyAccountsAction(formData: FormData) {
  const email = await requireWrite("finance");
  if (shopLock(email) || !CASH_FINANCE_ROLES.has(person(email)?.role || "")) back("classify=who");

  // Only the rows the person actually chose a class for are saved; the rest stay left out.
  const picks: Pick[] = [];
  for (const [name, value] of formData.entries()) {
    if (!name.startsWith("class:") || !value) continue;
    picks.push({ code: name.slice(6), sort: Number(value) });
  }

  let loose: Map<string, string>;
  try {
    const month = await getGlMonth();
    loose = new Map((month.unclassifiedAccounts ?? []).map((a) => [a.code, a.name || ""]));
  } catch {
    return back("classify=save");
  }

  let row: Awaited<ReturnType<typeof readAppConfigRow<ClassDoc>>>;
  try {
    row = await readAppConfigRow<ClassDoc>(KEY);
  } catch {
    return back("classify=save");
  }
  const result = classifyAccounts(row?.value ?? null, picks, loose, person(email)?.name || email, stamp());
  if (!result.ok) return back(`classify=${result.error}`);

  let wrote = false;
  try {
    wrote = await writeAppConfigIf<ClassDoc>(KEY, result.doc, email, row?.updated_at ?? null);
  } catch {
    return back("classify=save");
  }
  if (!wrote) return back("classify=changed");
  await recordConfigChange({ key: KEY, by: email, screen: "finance/ledger", before: row?.value ?? null, after: result.doc });
  invalidatePrefix("gl:");
  return back(`classify=ok&n=${result.added}`);
}
