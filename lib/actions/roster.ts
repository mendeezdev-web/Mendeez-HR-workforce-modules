"use server";

import { LOCK_DAY, SHOPS } from "@/lib/constants";
import type { RosterMonthDoc, ShopPlacement } from "@/lib/types";
import { redirect } from "next/navigation";
import { canOpen, person, requireModule } from "@/lib/access";
import { scopedCodes } from "@/lib/access-shops";
import { forgetRoster, getRetailRoster, scopedRoster } from "@/lib/live/retail-roster";
import { getRosterSync } from "@/lib/live/roster-sync";
import { listRosterMonths, saveRosterMonth, saveRosterMonths } from "@/lib/records/roster";
import { latestSavedBefore } from "@/lib/roster-placement";
import { mergeRoster, rosterLock, rosterPowers } from "@/lib/roster-rules";
import { syncedDoc } from "@/lib/roster-sync-rules";
import { invalidate } from "@/lib/services/cache";

function pktStamp(at = new Date()) {
  return new Date(at.getTime() + 5 * 3600_000).toISOString().slice(0, 19).replace("T", " ");
}

/**
 * Saves who is at which shop for one month, from the roster form, under the old app's rules (lib/roster-rules.ts):
 * only a roster editor (Asher or Ata, ROSTER_EDITORS) may save; a regional manager saves only the shops of
 * that territory and every other shop keeps what was saved; the current month locks after the 5th except for head
 * office; a past month is admin-only. Each person has one shop (or none) and may be that shop's manager. Every save is
 * logged in the month's document. The commission calculator and the outlet reports read the saved month.
 */
export async function saveRoster(formData: FormData) {
  const who = await requireModule("retail", undefined, { power: "roster_editor" });
  const powers = rosterPowers(person(who)?.role, canOpen(who, "ceo"), who);
  if (!powers.canEdit) redirect("/retail/roster");
  const month = String(formData.get("month") || "");
  const back = (flag: string, at = month): never => redirect(`/retail/roster?month=${encodeURIComponent(at)}&e=${flag}`);
  if (!/^\d{4}-\d{2}$/.test(month)) redirect("/retail/roster?e=1");
  const today = pktStamp().slice(0, 10);
  if (rosterLock(month, today, powers).locked) back("locked");
  const within = await scopedCodes(who);
  if (within && !within.length) back("2");
  const mine = new Set<string>(within ?? SHOPS.map((s) => s.code));

  let people: { code: string }[] = [];
  try {
    const roster = await getRetailRoster(month);
    // Never save over a month that could not be read: an empty roster here would wipe the placements.
    if (roster.error || !roster.shops.length) back("2");
    const view = within ? scopedRoster(roster, within) : roster;
    const seen = new Map<string, { code: string }>();
    for (const shop of view.shops) {
      if (shop.manager) seen.set(shop.manager.code, { code: shop.manager.code });
      for (const seller of shop.sellers) seen.set(seller.code, { code: seller.code });
    }
    for (const p of view.unassigned) seen.set(p.code, { code: p.code });
    people = [...seen.values()];
  } catch {
    back("2");
  }

  const shops: Record<string, ShopPlacement> = Object.fromEntries([...mine].map((code) => [code, { manager: null, staff: [] as string[] }]));
  for (const p of people) {
    const place = String(formData.get(`place_${p.code}`) || "");
    const manager = formData.get(`mgr_${p.code}`) === "on";
    if (!place) {
      if (manager) back("mgr");
      continue;
    }
    // A regional manager cannot place anyone outside the area.
    if (!mine.has(place)) back(within ? "area" : "1");
    if (manager) {
      if (shops[place].manager) back("two");
      shops[place].manager = p.code;
    } else {
      shops[place].staff.push(p.code);
    }
  }

  const saved = await listRosterMonths().catch(() => null);
  if (!saved) return back("2");
  // The month as it stands: its own saved placements, or the latest earlier month it is carried from.
  const own = saved[month];
  const base = own ?? saved[latestSavedBefore(saved, month)];
  const merged = mergeRoster((base?.shops as Record<string, ShopPlacement> | undefined) ?? null, shops);
  if (!merged.ok) return back(within ? "elsewhere" : "twice");
  const stamp = pktStamp();
  const entry = { at: stamp, by: who, month, first_save: !own, after_lock_day: month === today.slice(0, 7) && Number(today.slice(8, 10)) > LOCK_DAY, changes: merged.changes };

  try {
    await saveRosterMonth(month, { at: stamp, shops: merged.shops, log: [...(own?.log ?? []), entry].slice(-400) });
  } catch {
    back("2");
  }
  forgetRoster();
  invalidate("feed:commission");
  invalidate("feed:target-progress");
  redirect(`/retail/roster?month=${encodeURIComponent(month)}&saved=1`);
}

/**
 * Copies the ticked months from the old app's roster file into mendeez-live. GitHub is read again here, and a month is
 * saved only if it still matches the preview the person ticked (the form carries each month's stamp). If anything
 * moved in between, nothing is saved and the page asks for a fresh look. Only a roster editor (Asher or Ata) may sync.
 */
export async function syncRosterFromOldApp(formData: FormData) {
  const who = await requireModule("retail", undefined, { power: "roster_editor" });
  if (await scopedCodes(who)) redirect("/retail/roster");
  if (!rosterPowers(person(who)?.role, canOpen(who, "ceo"), who).canEdit) redirect("/retail/roster");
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
