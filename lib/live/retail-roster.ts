import { latestSavedBefore } from "@/lib/roster-placement";
import { getRetailPeople } from "@/lib/live/retail-people-feed";
import { readTargetsConfig } from "@/lib/live/targets-config";
import { listRosterMonths } from "@/lib/records/roster";
import { SHOPS, shopByCode } from "@/lib/shops";
import { pktToday } from "@/lib/services/dates";

const FRESH_MS = 60_000;
const LOCK_DAY = 5;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type RosterPerson = {
  code: string;
  name: string;
  manager: boolean;
  suggested: boolean;
  bills: number;
  designation: string;
  home: string;
  active: boolean | null;
  noSales: boolean;
};

export type RosterShop = {
  code: string;
  name: string;
  target: number | null;
  sellers: RosterPerson[];
  manager: RosterPerson | null;
  split: number | null;
  warning: "" | "suggested" | "two" | "none";
  titled: string[];
};

export type RetailRoster = {
  month: string;
  label: string;
  months: string[];
  saved: boolean;
  savedAt: string;
  peopleSaved: string;
  windowDays: number;
  pending: boolean;
  note: string;
  shops: RosterShop[];
  unassigned: RosterPerson[];
  duplicate: boolean;
  error: string;
};

type RawPerson = {
  code: string;
  name: string;
  bills: number;
  net: number;
  designation: string;
  home: string;
  active: boolean | null;
  shop: string | null;
  manager: boolean;
  suggested: boolean;
};

let cache: { at: number; built: Record<string, RetailRoster> } | null = null;

function text(value: unknown) {
  return String(value ?? "").trim();
}

function n(value: unknown) {
  const x = Number(value);
  return Number.isFinite(x) ? x : 0;
}

/** Drops the cached roster so the next read shows a month saved just now. */
export function forgetRoster() {
  cache = null;
}

export function monthLabel(month: string) {
  const index = Number(month.slice(5, 7)) - 1;
  return `${MONTHS[index] || month} ${month.slice(0, 4)}`;
}

function isManagerTitle(name: string, designation: string) {
  return /manag/i.test(designation) || /manag/i.test(name);
}

function lockNote(month: string, today: string) {
  const current = today.slice(0, 7);
  if (month > current) return "This month is still open. Moving someone, or starring the manager, is done in the placements form below.";
  if (month < current) return "That month is closed. Only head office can change a past month.";
  if (+today.slice(8, 10) <= LOCK_DAY) {
    return `This month can be changed until the ${LOCK_DAY}th. After that only head office can change it, because the target split moves.`;
  }
  return `From the ${LOCK_DAY + 1}th only head office can change this month, because the target split moves.`;
}

function present(person: RawPerson): RosterPerson {
  return {
    code: person.code,
    name: person.name || person.code,
    manager: person.manager,
    suggested: person.suggested,
    bills: person.bills,
    designation: person.designation,
    home: shopByCode(person.home)?.name || "",
    active: person.active,
    noSales: person.bills === 0,
  };
}

function buildMonth(
  month: string,
  months: string[],
  stores: { code: string; target: number | null; pending: boolean; staff: { code: string; name: string }[] }[],
  savedShops: Record<string, { manager: string | null; staff: string[] }> | null,
  savedAt: string,
  people: { code: string; name: string; bills: number; net: number; designation: string; home: string; active: boolean | null }[],
  peopleSaved: string,
  windowDays: number,
  today: string,
): RetailRoster {
  const byCode = new Map<string, RawPerson>();
  const ensure = (code: string, name = "") => {
    const key = text(code);
    if (!key) return null;
    if (!byCode.has(key)) {
      byCode.set(key, { code: key, name: name || key, bills: 0, net: 0, designation: "", home: "", active: null, shop: null, manager: false, suggested: false });
    }
    const row = byCode.get(key)!;
    if (name && (row.name === row.code || !row.name)) row.name = name;
    return row;
  };

  for (const store of stores) {
    for (const member of store.staff) ensure(member.code, member.name);
  }
  if (savedShops) {
    for (const row of byCode.values()) {
      row.shop = null;
      row.manager = false;
    }
    for (const [code, saved] of Object.entries(savedShops)) {
      if (!shopByCode(code)) continue;
      for (const person of saved.staff) {
        const row = ensure(person);
        if (row) row.shop = code;
      }
      if (saved.manager) {
        const row = ensure(saved.manager);
        if (row) {
          row.shop = code;
          row.manager = true;
        }
      }
    }
  } else {
    for (const store of stores) {
      for (const member of store.staff) {
        const row = ensure(member.code, member.name);
        if (row) row.shop = store.code;
      }
    }
  }

  for (const person of people) {
    const row = ensure(person.code, person.name);
    if (!row) continue;
    if (person.name && (row.name === row.code || !row.name)) row.name = person.name;
    row.bills = person.bills;
    row.net = person.net;
    row.designation = person.designation;
    row.home = person.home;
    row.active = person.active;
  }

  let duplicate = false;
  const seen = new Map<string, string>();
  for (const row of byCode.values()) {
    if (!row.shop) continue;
    const prior = seen.get(row.code);
    if (prior && prior !== row.shop) duplicate = true;
    seen.set(row.code, row.shop);
  }

  const shops: RosterShop[] = SHOPS.map((shop) => {
    const store = stores.find((item) => item.code === shop.code);
    const placed = [...byCode.values()].filter((row) => row.shop === shop.code);
    const titled = placed.filter((row) => isManagerTitle(row.name, row.designation));
    let warning: RosterShop["warning"] = "";
    if (!placed.some((row) => row.manager)) {
      if (titled.length === 1) {
        titled[0].manager = true;
        titled[0].suggested = true;
        warning = "suggested";
      } else if (titled.length > 1) warning = "two";
      else if (placed.length) warning = "none";
    }
    const manager = placed.find((row) => row.manager) || null;
    const sellers = placed
      .filter((row) => row !== manager)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(present);
    const target = store ? store.target : null;
    return {
      code: shop.code,
      name: shop.name,
      target,
      sellers,
      manager: manager ? present(manager) : null,
      split: target != null && sellers.length ? Math.round(target / sellers.length) : null,
      warning,
      titled: warning === "two" ? titled.map((row) => row.name || row.code).sort((a, b) => a.localeCompare(b)) : [],
    };
  });

  const unassigned = [...byCode.values()]
    .filter((row) => !row.shop)
    .sort((a, b) => Number(isManagerTitle(b.name, b.designation)) - Number(isManagerTitle(a.name, a.designation)) || b.net - a.net || a.name.localeCompare(b.name))
    .map(present);

  return {
    month,
    label: monthLabel(month),
    months,
    saved: Boolean(savedShops),
    savedAt,
    peopleSaved,
    windowDays,
    pending: !savedShops && stores.some((store) => store.pending),
    note: lockNote(month, today),
    shops,
    unassigned,
    duplicate,
    error: "",
  };
}

async function load(): Promise<Record<string, RetailRoster>> {
  const today = pktToday();
  const targets = (await readTargetsConfig()) || {};
  const source = targets.months && typeof targets.months === "object" ? (targets.months as Record<string, unknown>) : {};
  const months = Object.keys(source).filter((month) => /^\d{4}-\d{2}$/.test(month)).sort();
  // The saved placements come from Supabase. A failed read throws, so the page says the roster is unavailable
  // instead of showing an empty month.
  const savedDoc: Record<string, unknown> = await listRosterMonths();
  let people: { code: string; name: string; bills: number; net: number; designation: string; home: string; active: boolean | null }[] = [];
  let peopleSaved = "";
  let windowDays = 180;
  try {
    const raw = await getRetailPeople();
    peopleSaved = text(raw.generated);
    windowDays = n(raw.window_days) || 180;
    people = raw.people.flatMap((row) => {
      const code = text(row.code);
      if (!code) return [];
      return [{
        code,
        name: text(row.name),
        bills: n(row.bills),
        net: n(row.net),
        designation: text(row.designation),
        home: text(row.home),
        active: row.active == null ? null : n(row.active) === 1,
      }];
    });
  } catch {
    people = [];
  }

  const built: Record<string, RetailRoster> = {};
  for (const month of months) {
    const monthRow = source[month] && typeof source[month] === "object" ? (source[month] as Record<string, unknown>) : {};
    const retail = monthRow.retail && typeof monthRow.retail === "object" ? (monthRow.retail as Record<string, unknown>) : {};
    const storeRows = Array.isArray(retail.stores) ? retail.stores : [];
    const stores = storeRows.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as Record<string, unknown>;
      const code = text(row.code);
      if (!shopByCode(code)) return [];
      const staff = Array.isArray(row.staff) ? row.staff : [];
      return [{
        code,
        target: row.target == null ? null : n(row.target),
        pending: row.split_pending === true,
        staff: staff.flatMap((member) => {
          if (!member || typeof member !== "object") return [];
          const person = member as Record<string, unknown>;
          const personCode = text(person.code);
          if (!personCode) return [];
          return [{ code: personCode, name: text(person.name) }];
        }),
      }];
    });
    const own = savedDoc[month] && typeof savedDoc[month] === "object" ? (savedDoc[month] as Record<string, unknown>) : null;
    // A month with no saved placements starts from the latest earlier saved month, so a new month keeps last month's
    // people (and a change such as one person leaving is a single edit) instead of falling back to an old staff list.
    const carriedFrom = own ? "" : latestSavedBefore(savedDoc, month);
    const saved = own ?? (carriedFrom ? (savedDoc[carriedFrom] as Record<string, unknown>) : null);
    const savedShopsRaw = saved?.shops && typeof saved.shops === "object" ? (saved.shops as Record<string, unknown>) : null;
    const savedShops: Record<string, { manager: string | null; staff: string[] }> | null = savedShopsRaw
      ? Object.fromEntries(Object.entries(savedShopsRaw).flatMap(([code, value]) => {
          if (!value || typeof value !== "object") return [];
          const shop = value as Record<string, unknown>;
          const staff = Array.isArray(shop.staff) ? shop.staff.map((item) => text(item)).filter(Boolean) : [];
          const manager = text(shop.manager) || null;
          return [[text(code), { manager, staff: staff.filter((item) => item !== manager) }]];
        }))
      : null;
    const roster = buildMonth(month, months, stores, savedShops, own ? text(own.at) : "", people, peopleSaved, windowDays, today);
    if (carriedFrom) {
      roster.saved = false;
      roster.note = `${roster.note ? `${roster.note} ` : ""}Nothing is saved for ${monthLabel(month)} yet, so these are the placements saved for ${monthLabel(carriedFrom)}. Change anyone who moved or left and save the form to keep this month.`;
    }
    built[month] = roster;
  }
  return built;
}

function empty(month: string, error: string): RetailRoster {
  return { month, label: monthLabel(month), months: [], saved: false, savedAt: "", peopleSaved: "", windowDays: 180, pending: false, note: "", shops: [], unassigned: [], duplicate: false, error };
}

export async function getRetailRoster(requested?: string): Promise<RetailRoster> {
  try {
    if (!cache || Date.now() - cache.at >= FRESH_MS) cache = { at: Date.now(), built: await load() };
  } catch {
    return empty(pktToday().slice(0, 7), "The roster could not be read just now. Refresh in a minute.");
  }
  const months = Object.keys(cache.built).sort();
  const month = requested && cache.built[requested] ? requested : months[months.length - 1] || "";
  return cache.built[month] || empty(month, "That month has no roster.");
}

/** The roster narrowed to some shops. People not placed at a shop are not shown to a scoped person. */
export function scopedRoster(data: RetailRoster, codes: string[]): RetailRoster {
  return { ...data, shops: data.shops.filter((shop) => codes.includes(shop.code)), unassigned: [] };
}
