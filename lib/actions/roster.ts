"use server";

import { redirect } from "next/navigation";
import { requireModule } from "@/lib/access";
import { scopedCodes } from "@/lib/access-shops";
import { forgetRoster, getRetailRoster } from "@/lib/live/retail-roster";
import { getRosterSync } from "@/lib/live/roster-sync";
import { saveRosterMonth, saveRosterMonths, type RosterMonthDoc } from "@/lib/records/roster";
import { syncedDoc } from "@/lib/roster-sync-rules";
import { SHOPS } from "@/lib/shops";
import { invalidate } from "@/lib/services/cache";

function pktStamp(at = new Date()) {
  return new Date(at.getTime() + 5 * 3600_000).toISOString().slice(0, 19).replace("T", " ");
}

/**
 * Saves who is at which shop for one month, from the roster form. Each person has one shop (or none) and may be the
 * manager of that shop. Only people already on the roster can be placed, and each shop can have one manager.
 * The commission calculator and the outlet reports read the saved month, so the commission cache is cleared too.
 */
export async function saveRoster(formData: FormData) {
  const who = await requireModule("retail");
  // Saving rewrites the whole month for every shop, so only a head-office person may save the roster.
  if (await scopedCodes(who)) redirect("/retail/roster");
  const month = String(formData.get("month") || "");
  const back = (flag: string, at = month): never => redirect(`/retail/roster?month=${encodeURIComponent(at)}&e=${flag}`);
  if (!/^\d{4}-\d{2}$/.test(month)) redirect("/retail/roster?e=1");

  let people: { code: string }[] = [];
  try {
    const roster = await getRetailRoster(month);
    // Never save over a month that could not be read: an empty roster here would wipe the placements.
    if (roster.error || !roster.shops.length) back("2");
    const seen = new Map<string, { code: string }>();
    for (const shop of roster.shops) {
      if (shop.manager) seen.set(shop.manager.code, { code: shop.manager.code });
      for (const seller of shop.sellers) seen.set(seller.code, { code: seller.code });
    }
    for (const person of roster.unassigned) seen.set(person.code, { code: person.code });
    people = [...seen.values()];
  } catch {
    back("2");
  }

  const shopCodes = new Set<string>(SHOPS.map((s) => s.code));
  const shops: Record<string, { manager: string | null; staff: string[] }> = Object.fromEntries(SHOPS.map((s) => [s.code, { manager: null, staff: [] as string[] }]));
  for (const person of people) {
    const place = String(formData.get(`place_${person.code}`) || "");
    const manager = formData.get(`mgr_${person.code}`) === "on";
    if (!place) {
      if (manager) back("mgr");
      continue;
    }
    if (!shopCodes.has(place)) back("1");
    if (manager) {
      if (shops[place].manager) back("two");
      shops[place].manager = person.code;
    } else {
      shops[place].staff.push(person.code);
    }
  }

  try {
    await saveRosterMonth(month, { at: pktStamp(), shops });
  } catch {
    back("2");
  }
  forgetRoster();
  invalidate("feed:commission");
  redirect(`/retail/roster?month=${encodeURIComponent(month)}&saved=1`);
}

/**
 * Copies the ticked months from the old app's roster file into mendeez-live. GitHub is read again here, and a month is
 * saved only if it still matches the preview the person ticked (the form carries each month's stamp). If anything
 * moved in between, nothing is saved and the page asks for a fresh look. Only head-office logins may sync.
 */
export async function syncRosterFromOldApp(formData: FormData) {
  const who = await requireModule("retail");
  if (await scopedCodes(who)) redirect("/retail/roster");
  const back = (flag: string): never => redirect(`/retail/roster/sync?e=${flag}`);
  const ticked = new Map<string, string>();
  for (const [key, value] of formData.entries()) {
    const m = /^m_(\d{4}-\d{2})$/.exec(key);
    if (m) ticked.set(m[1], String(value));
  }
  if (!ticked.size) back("none");

  const sync = await getRosterSync();
  if (!sync.ok) return back("read");
  const rows: { month: string; doc: RosterMonthDoc }[] = [];
  for (const [month, stamp] of ticked) {
    const diff = sync.months.find((d) => d.month === month);
    if (!diff || (diff.status !== "new" && diff.status !== "changed") || diff.stamp !== stamp) back("stale");
    rows.push({ month, doc: syncedDoc(sync.old[month]) as RosterMonthDoc });
  }
  try {
    await saveRosterMonths(rows);
  } catch {
    back("save");
  }
  forgetRoster();
  invalidate("feed:commission");
  redirect(`/retail/roster/sync?done=${rows.map((r) => r.month).sort().join(",")}`);
}
