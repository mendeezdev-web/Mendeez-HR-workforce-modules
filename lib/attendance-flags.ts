// What HR should look at on a check-in, pure: a network the person has not used before, a jump no car could make, and one
// phone used by two people. A flag is evidence: it refuses nothing and changes no pay.
import { JUMP_KMH, JUMP_MIN_KM } from "@/lib/constants";
import type { AttendanceFlag } from "@/lib/types";
import { haversine } from "@/lib/photo-walk/defs";

/**
 * The network an address belongs to, coarse on purpose: a phone company or home router hands out a new address every day,
 * so only the first half of an IPv4 address (the first two groups of an IPv6 one) is compared. "" when there is none.
 */
export function networkOf(ip: string | null | undefined): string {
  const a = String(ip || "").trim().toLowerCase().replace(/^::ffff:/, "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(a)) return a.split(".").slice(0, 2).join(".");
  return a.includes(":") ? a.split(":").slice(0, 2).join(":") : "";
}

export type Fix = { at: string; lat: number | null; lng: number | null; acc?: number | null };

export type FlagFacts = {
  at: string;
  lat: number;
  lng: number;
  acc: number | null;
  ip: string | null;
  /** this person's earlier check-ins and check-outs, any order */
  earlier: (Fix & { ip: string | null })[];
  /** where a check-in of theirs was just refused, if any */
  refused: Fix | null;
  /** names of other people whose check-ins or phones used this browser */
  sharedWith: string[];
};

export function checkInFlags(f: FlagFacts): AttendanceFlag[] {
  const flags: AttendanceFlag[] = [];
  const net = networkOf(f.ip);
  const known = new Set(f.earlier.map((e) => networkOf(e.ip)).filter(Boolean));
  // the first check-in ever has nothing to compare with
  if (net && known.size && !known.has(net)) flags.push({ k: "network", note: "A network this person has not checked in from before" });

  const last = [...f.earlier, ...(f.refused ? [f.refused] : [])].filter((e) => e.lat !== null && e.lng !== null && e.at <= f.at).sort((a, b) => b.at.localeCompare(a.at))[0];
  if (last) {
    // both readings may be off by their own error, so that much is taken away first
    const km = Math.max(0, haversine(last.lat!, last.lng!, f.lat, f.lng) - (f.acc || 0) - (last.acc || 0)) / 1000;
    const hours = Math.max(Date.parse(f.at) - Date.parse(last.at), 60_000) / 3_600_000;
    if (km >= JUMP_MIN_KM && km / hours > JUMP_KMH) flags.push({ k: "jump", note: `${km.toFixed(1)} km from the last reading ${Math.max(1, Math.round(hours * 60))} min before` });
  }
  if (f.sharedWith.length) flags.push({ k: "shared", note: `Same phone as ${f.sharedWith.join(", ")}` });
  return flags;
}
