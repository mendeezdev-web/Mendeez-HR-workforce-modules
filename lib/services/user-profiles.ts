// Profile details beyond what Access keeps (name, role, shop): job title, department, phone, city, joined date, notes.
// One app_config document (USER_PROFILES_KEY) keyed by email, so no table is needed. Writes check that nobody saved
// in between (writeAppConfigIf) and retry once, so two people saving at once do not wipe each other's change.
// Server-only.
import { PROFILE_FIELDS, USER_PROFILES_KEY } from "@/lib/constants";
import type { UserProfile } from "@/lib/types";
import { readAppConfig, readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";

type Doc = Record<string, UserProfile>;

/** Everyone's profiles, keyed by lower-case email. Empty when none were saved or the document cannot be read. */
export async function readProfiles(): Promise<Doc> {
  return (await readAppConfig<Doc>(USER_PROFILES_KEY)) || {};
}

export async function profileOf(email: string): Promise<UserProfile> {
  return (await readProfiles())[email.toLowerCase()] || {};
}

/**
 * Saves the given fields of one person's profile. `self` limits the change to the fields a person may set on their
 * own (PROFILE_FIELDS[].self); the Users screen passes false and may set every field. Throws "bad-joined" for a date
 * that is not YYYY-MM-DD and "busy" when the document kept changing underneath.
 */
export async function saveProfile(email: string, input: Record<string, string>, by: string, self: boolean): Promise<void> {
  const addr = email.toLowerCase();
  const patch: UserProfile = {};
  for (const f of PROFILE_FIELDS) {
    if (self && !f.self) continue;
    if (!(f.key in input)) continue;
    const v = String(input[f.key] ?? "").trim().slice(0, f.max);
    if (f.key === "joined" && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error("bad-joined");
    patch[f.key] = v;
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await readAppConfigRow<Doc>(USER_PROFILES_KEY);
    const doc: Doc = { ...(row?.value || {}) };
    doc[addr] = { ...(doc[addr] || {}), ...patch, updated_at: new Date().toISOString(), updated_by: by };
    if (await writeAppConfigIf(USER_PROFILES_KEY, doc, by, row?.updated_at ?? null)) return;
  }
  throw new Error("busy");
}
