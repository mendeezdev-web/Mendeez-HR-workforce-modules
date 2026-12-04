// The photo-walk rules as pure functions: which pictures a shop takes on a day, the GPS flags, the cut-off times and the
// skip rules. Ported from finance-dashboard/api/_lib/pwalk_defs.js. The data (rubrics, profiles, limits) is in defs-data.ts,
// generated from the old file, so it is copied exactly.
import { DEFS } from "@/lib/photo-walk/defs-data";

export type StationBase = { label: string; hint: string; rubric: string };
type ProfileDef = {
  fixed: string[];
  pool: string[];
  pick: number;
  weekly?: string[];
  overrides?: Record<string, StationBase>;
};

const STATIONS = DEFS.STATIONS as unknown as Record<string, StationBase>;
const PROFILES = DEFS.PROFILES as unknown as Record<string, ProfileDef>;
const SHOP_PROFILE = DEFS.SHOP_PROFILE as unknown as Record<string, string>;
const WEEKLY_STATIONS = DEFS.WEEKLY_STATIONS as unknown as Record<string, number>;
const STORE_EXCLUDE = DEFS.STORE_EXCLUDE as unknown as Record<string, string[]>;
export const KEY_STATIONS: string[] = [...DEFS.KEY_STATIONS];
export const OPTIONAL_STATIONS: string[] = [...DEFS.OPTIONAL_STATIONS];
export const GPS_OK_M = DEFS.GPS_OK_M;
export const GPS_BLOCK_M = DEFS.GPS_BLOCK_M;
export const MAX_RETAKES = DEFS.MAX_RETAKES;
const DUE_BY = DEFS.DUE_BY;
const DUE_BY_FRIDAY = DEFS.DUE_BY_FRIDAY;

export function profileFor(store: string): string {
  return SHOP_PROFILE[String(store || "")] || "store";
}

/** The station's wording for this shop type: the base station with the shop type's override on top. */
export function stationDef(key: string, profile: string): (StationBase & { key: string }) | null {
  const base = STATIONS[key];
  if (!base) return null;
  const override = (PROFILES[profile] || PROFILES.store).overrides?.[key] ?? {};
  return { key, ...base, ...override };
}

// The old app's rule: a shop is on the walk when PWALK_SHOPS is "all" (the default) or lists its code.
export function enabledFor(store: string): boolean {
  const list = String(process.env.PWALK_SHOPS || "all").split(",").map((s) => s.trim()).filter(Boolean);
  return list.includes("all") || list.includes(store);
}

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(arr: T[], rnd: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * The station keys for a shop on a date, in walk order. The same shop and date always give the same plan.
 * Facade and window come first; the optional maintenance pictures always close the walk.
 * `extras` are stations with an open defect, which come back until a picture shows them fixed (the defect ledger, phase C).
 */
export function seededKeys(store: string, date: string, extras: string[] = []): string[] {
  const profile = profileFor(store);
  const P = PROFILES[profile] || PROFILES.store;
  const rnd = mulberry32(hash32(`${store}|${date}|pwalk`));
  const dow = new Date(String(date) + "T00:00:00Z").getUTCDay();
  const excl = new Set(STORE_EXCLUDE[store] || []);
  const fixed = P.fixed.filter((k) => !excl.has(k));
  const pool = P.pool.filter((k) => !excl.has(k) && (WEEKLY_STATIONS[k] === undefined || WEEKLY_STATIONS[k] === dow));
  const picks = shuffle(pool, rnd).slice(0, P.pick);
  const weekly = (P.weekly || []).filter((k) => !excl.has(k) && WEEKLY_STATIONS[k] === dow);
  const extra = [...new Set(extras)]
    .filter((k) => (P.pool.includes(k) || (P.weekly || []).includes(k)) && !picks.includes(k) && !weekly.includes(k) && !excl.has(k))
    .sort();
  const inside = shuffle(fixed.filter((k) => k !== "facade" && k !== "window").concat(picks, weekly), rnd).concat(extra);
  return ["facade", "window"].concat(inside, OPTIONAL_STATIONS).filter((k) => STATIONS[k]);
}

/** The plan a walk carries, decorated for display. */
export function planFromKeys(store: string, keys: string[], extras: string[] = []) {
  const profile = profileFor(store);
  const P = PROFILES[profile] || PROFILES.store;
  const recheck = new Set(extras);
  return keys
    .filter((k) => STATIONS[k])
    .map((key) => {
      const s = stationDef(key, profile)!;
      return {
        key,
        label: s.label,
        hint: s.hint,
        fixed: P.fixed.includes(key),
        recheck: recheck.has(key),
        optional: OPTIONAL_STATIONS.includes(key),
        weekly: WEEKLY_STATIONS[key] !== undefined,
      };
    });
}

/** The cut-off for a walk date (PKT): Friday has its own; anything unparseable falls back to the weekday cut-off. */
export function dueByFor(date: string): string {
  const d = new Date(String(date || "").slice(0, 10) + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.getUTCDay() === 5 ? DUE_BY_FRIDAY : DUE_BY;
}

/** Metres between two GPS points. */
export function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export type GpsFlag = "missing" | "ok" | "grey" | "far" | "far_provisional" | "pinned_now";

/** How far the walker is from the shop's pin. A far walk is blocked unless the pin is still provisional. */
export function gpsFlag(distance: number, provisional: boolean): GpsFlag {
  if (distance <= GPS_OK_M) return "ok";
  if (distance <= GPS_BLOCK_M) return "grey";
  return provisional ? "far_provisional" : "far";
}

/** The reason a station cannot be skipped, or null when it can. */
export function skipProblem(station: string, reason: string, plan: string[]): string | null {
  if (!plan.includes(station)) return "That station is not in this walk's plan.";
  const text = reason.trim();
  if (text.length < 3) return "Say why this station cannot be photographed.";
  if (KEY_STATIONS.includes(station) && text.length < 10) {
    return "The washroom and the stock room need a proper reason (a few words): they are the pictures that find the critical things.";
  }
  return null;
}

// The ASM visit's pictures (old finance-dashboard api/_lib/pwalk_defs.js VISIT_PLAN). The visit is head office's walk.
const VISIT_EXTRA = ["staff_grooming", "vm_mannequins", "signage_front", "branding_inside"];
const VISIT_PLAN: Record<string, string[]> = {
  street: ["washroom", "counter", "stockroom", ...VISIT_EXTRA],
  mall: ["fitting", "counter", "stockroom", ...VISIT_EXTRA],
  kiosk: ["facade", "counter", "stockroom", "staff_grooming", "signage_front", "branding_inside"],
  store: ["washroom", "counter", "stockroom", ...VISIT_EXTRA],
};
/** Each shop gets a visit at least once every this many days (the digest flags a shop not visited in time). */
export const VISIT_RULE_DAYS = 7;
export function visitPlan(store: string) {
  return planFromKeys(store, VISIT_PLAN[profileFor(store)] || VISIT_PLAN.store);
}
