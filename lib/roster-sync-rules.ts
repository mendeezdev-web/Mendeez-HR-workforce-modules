// Compares the old app's saved roster (roster_overrides.json) with mendeez-live's roster months, month by month.
// Pure: the reader in lib/live/roster-sync.ts fetches both sides and the page shows what this returns.

export type SyncShop = { manager?: unknown; staff?: unknown; manager_pending?: unknown; no_manager?: unknown } & Record<string, unknown>;
export type SyncMonth = { at?: unknown; by?: unknown; shops?: Record<string, SyncShop> };

export type MonthStatus = "same" | "new" | "changed" | "only_here";

export type PersonChange = { code: string; from: string; to: string; fromManager: boolean; toManager: boolean };
export type ShopFlagChange = { shop: string; text: string };

export type MonthDiff = {
  month: string;
  status: MonthStatus;
  oldAt: string;
  oldBy: string;
  liveAt: string;
  /** mendeez-live saved this month after the old app last did: syncing would overwrite that edit. */
  editedHere: boolean;
  people: PersonChange[];
  flags: ShopFlagChange[];
  /** Fingerprint of the old app's month as compared, so a save only applies what was previewed. */
  stamp: string;
};

type Norm = { manager: string; staff: string[]; pending: string; none: boolean };

const text = (value: unknown) => (value == null ? "" : String(value).trim());

function norm(row: SyncShop | undefined): Norm {
  const staff = Array.isArray(row?.staff) ? [...new Set(row.staff.map(text).filter(Boolean))].sort() : [];
  const pending = row?.manager_pending && typeof row.manager_pending === "object" ? text((row.manager_pending as Record<string, unknown>).name) || "yes" : row?.manager_pending ? "yes" : "";
  return { manager: text(row?.manager), staff, pending, none: row?.no_manager === true };
}

const same = (a: Norm, b: Norm) => a.manager === b.manager && a.pending === b.pending && a.none === b.none && a.staff.join(",") === b.staff.join(",");

/** Where each person is in one month: code -> { shop, manager }. */
function placements(shops: Record<string, Norm>) {
  const out = new Map<string, { shop: string; manager: boolean }>();
  for (const [shop, row] of Object.entries(shops)) {
    for (const code of row.staff) out.set(code, { shop, manager: false });
    if (row.manager) out.set(row.manager, { shop, manager: true });
  }
  return out;
}

/** FNV-1a over the month's shops in a fixed order. Short, stable, no crypto needed. */
export function monthStamp(month: SyncMonth | undefined): string {
  const shops = month?.shops && typeof month.shops === "object" ? month.shops : {};
  const body = Object.keys(shops)
    .sort()
    .map((code) => {
      const n = norm(shops[code]);
      return `${code}|${n.manager}|${n.pending}|${n.none ? 1 : 0}|${n.staff.join(",")}`;
    })
    .join(";");
  let hash = 0x811c9dc5;
  for (let i = 0; i < body.length; i++) {
    hash ^= body.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function diffMonth(month: string, old: SyncMonth | undefined, live: SyncMonth | undefined): MonthDiff {
  const oldShops = old?.shops && typeof old.shops === "object" ? old.shops : null;
  const liveShops = live?.shops && typeof live.shops === "object" ? live.shops : null;
  const oldAt = text(old?.at);
  const liveAt = text(live?.at);
  const base = { month, oldAt, oldBy: text(old?.by), liveAt, stamp: monthStamp(old) };
  if (!oldShops) return { ...base, status: "only_here", editedHere: false, people: [], flags: [] };

  const codes = [...new Set([...Object.keys(oldShops), ...Object.keys(liveShops || {})])].sort();
  const a: Record<string, Norm> = {};
  const b: Record<string, Norm> = {};
  for (const code of codes) {
    a[code] = norm(liveShops?.[code]);
    b[code] = norm(oldShops[code]);
  }
  const flags: ShopFlagChange[] = [];
  for (const code of codes) {
    if (a[code].pending !== b[code].pending) flags.push({ shop: code, text: b[code].pending ? `New manager waiting for a GTech code: ${b[code].pending === "yes" ? "unnamed" : b[code].pending}` : "No longer waiting for a new manager" });
    if (a[code].none !== b[code].none) flags.push({ shop: code, text: b[code].none ? "Marked as having no manager" : "No longer marked as having no manager" });
  }
  const before = placements(a);
  const after = placements(b);
  const people: PersonChange[] = [];
  for (const code of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const x = before.get(code);
    const y = after.get(code);
    if (x?.shop === y?.shop && !!x?.manager === !!y?.manager) continue;
    people.push({ code, from: x?.shop || "", to: y?.shop || "", fromManager: !!x?.manager, toManager: !!y?.manager });
  }
  const identical = codes.every((code) => same(a[code], b[code]));
  const status: MonthStatus = !liveShops ? "new" : identical ? "same" : "changed";
  // Both stamps are Pakistan time, "YYYY-MM-DD HH:MM" in the old app and with seconds here: compare to the minute.
  const editedHere = status === "changed" && liveAt.slice(0, 16) > oldAt.slice(0, 16);
  return { ...base, status, editedHere, people, flags };
}

/** Every month the old app has, plus months only mendeez-live has, newest first. */
export function diffRosters(old: Record<string, SyncMonth>, live: Record<string, SyncMonth>): MonthDiff[] {
  const months = [...new Set([...Object.keys(old), ...Object.keys(live)])].filter((m) => /^\d{4}-\d{2}$/.test(m)).sort().reverse();
  return months.map((month) => diffMonth(month, old[month], live[month]));
}

/** What gets saved for a synced month: the old app's month as it is, so manager_pending and no_manager carry over. */
export function syncedDoc(month: SyncMonth): { at: string; shops: Record<string, SyncShop> } {
  return { at: text(month.at), shops: month.shops && typeof month.shops === "object" ? month.shops : {} };
}
