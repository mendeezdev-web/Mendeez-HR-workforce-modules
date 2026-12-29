// Check-in and check-out: where a person may check in, the distance rule, and the staff_attendance table.
// Server-only. The fingerprint / Face ID part is lib/services/staff-passkeys.ts; the action ties the two together.
//
// Places: every shop that has a pin (the photo-walk pin, app_photo_walk_pins) and the office pins HR sets on
// HR > Check-ins (app_config ATTENDANCE_PLACES_KEY). A person checks in only at their own place: the one HR set, or the
// shop their login is locked to. It counts when the phone is within its radius, plus part of the phone's own GPS error.
// Phone GPS can be faked with special apps; the fingerprint stops a colleague checking in for someone, the distance
// stops checking in from home with an ordinary phone, and the flags (lib/attendance-flags.ts) show HR what looks odd.
import {
  ATTENDANCE_ACC_ALLOW_M,
  ATTENDANCE_MAX_ACC_M,
  ATTENDANCE_PLACES_KEY,
  ATTENDANCE_RADIUS_M,
  ATTENDANCE_TABLE,
  CHECKIN_LOOKBACK_DAYS,
  PINS,
} from "@/lib/constants";
import type { AttendanceFlag, AttendancePlace, AttendanceRow, PinDoc } from "@/lib/types";
import { DbError, dbInsert, dbSelect, eq } from "@/lib/api/db";
import { readAppConfig, readAppConfigRow, writeAppConfigIf } from "@/lib/live/app-config";
import type { FlagFacts } from "@/lib/attendance-flags";
import { haversine } from "@/lib/photo-walk/defs";
import { cached } from "@/lib/services/cache";
import { shopByCode } from "@/lib/shops";

const COLS = "id,at,day,email,employee_id,kind,place,place_name,dist_m";

/** Pakistan date, YYYY-MM-DD. */
export function pktDay(at = new Date()): string {
  return new Date(at.getTime() + 5 * 3_600_000).toISOString().slice(0, 10);
}

/** True when the flag columns are missing (supabase/migrations/0028_check_in_flags.sql not run yet). */
function missingColumn(e: unknown): boolean {
  return e instanceof DbError && /PGRST204|42703|column .* does not exist|Could not find the '\w+' column/.test(e.message);
}

/** True when the table is missing (scripts/sql/staff-attendance.sql not run yet). */
function missingTable(e: unknown): boolean {
  return e instanceof DbError && !missingColumn(e) && /\(404\)|PGRST205|does not exist/.test(e.message);
}

/** HR's reads with the flags; `flagsReady` is false, and the rows come without them, until 0028 is run. */
async function withFlags(query: string): Promise<{ ready: boolean; flagsReady: boolean; rows: AttendanceRow[] }> {
  const read = (cols: string) => dbSelect<AttendanceRow>(ATTENDANCE_TABLE, `select=${cols}&${query}`);
  try {
    return { ready: true, flagsReady: true, rows: await read(`${COLS},flags`) };
  } catch (e) {
    if (missingTable(e)) return { ready: false, flagsReady: false, rows: [] };
    if (!missingColumn(e)) throw e;
  }
  return { ready: true, flagsReady: false, rows: await read(COLS) };
}

export async function officePlaces(): Promise<AttendancePlace[]> {
  return (await readAppConfig<{ offices: AttendancePlace[] }>(ATTENDANCE_PLACES_KEY))?.offices || [];
}

/** Shop pins, read at most every 10 minutes. A shop without a pin cannot be checked in at until it gets one. */
async function shopPlaces(): Promise<AttendancePlace[]> {
  const rows = await cached("attendance:shop-pins", 600, () => dbSelect<{ id: string; doc: PinDoc }>(PINS, "select=id,doc"));
  return rows
    .filter((r) => r.doc && Number.isFinite(r.doc.lat) && Number.isFinite(r.doc.lng))
    .map((r) => ({ id: r.id, name: shopByCode(r.id)?.name || r.id, lat: r.doc.lat, lng: r.doc.lng, radius: ATTENDANCE_RADIUS_M }));
}

export async function allPlaces(): Promise<{ offices: AttendancePlace[]; shops: AttendancePlace[] }> {
  const [offices, shops] = await Promise.all([officePlaces(), shopPlaces().catch(() => [] as AttendancePlace[])]);
  return { offices, shops };
}

export type PlaceCheck =
  | { ok: true; place: AttendancePlace; dist: number }
  | { ok: false; message: string };

/** Whether this reading is at one of the person's own places (`own`, their ids), or why it does not count. */
export async function placeFor(lat: number | null, lng: number | null, acc: number | null, own: string[]): Promise<PlaceCheck> {
  if (!own.length) return { ok: false, message: "Your shop or office is not set yet. Ask HR to set it, then check in." };
  if (lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return { ok: false, message: "Your location did not come through. Turn on location for this site and try again." };
  }
  const err = acc !== null && Number.isFinite(acc) ? Math.max(0, acc) : ATTENDANCE_MAX_ACC_M;
  if (err > ATTENDANCE_MAX_ACC_M) {
    return { ok: false, message: `Your location is too rough right now (about ${Math.round(err)} m). Wait a few seconds near a window or door and try again.` };
  }
  const { offices, shops } = await allPlaces();
  const places = [...offices, ...shops].filter((p) => own.includes(p.id));
  if (!places.length) return { ok: false, message: "Your own shop or office has no location set yet. Ask HR to set it." };
  let best: { place: AttendancePlace; dist: number } | null = null;
  for (const p of places) {
    const dist = Math.round(haversine(lat, lng, p.lat, p.lng));
    if (!best || dist - p.radius < best.dist - best.place.radius) best = { place: p, dist };
  }
  if (best && best.dist <= best.place.radius + Math.min(err, ATTENDANCE_ACC_ALLOW_M)) return { ok: true, ...best };
  return {
    ok: false,
    message: best
      ? `You are about ${best.dist} m from ${best.place.name}, your own place. You can check in only there, from inside. If you work somewhere else now, ask HR to change it.`
      : "You are not at your own shop or office.",
  };
}

/** One person's rows from `from` (YYYY-MM-DD) on, newest first. `ready` is false until the table exists. */
export async function attendanceOf(email: string, from: string): Promise<{ ready: boolean; rows: AttendanceRow[] }> {
  try {
    const rows = await dbSelect<AttendanceRow>(ATTENDANCE_TABLE, `select=${COLS}&email=${eq(email.toLowerCase())}&day=gte.${from}&order=at.desc&limit=1000`);
    return { ready: true, rows };
  } catch (e) {
    if (missingTable(e)) return { ready: false, rows: [] };
    throw e;
  }
}

/** The first day of the month after `month` (YYYY-MM), for a half-open date range. */
function nextMonthStart(month: string): string {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1, 12));
  return d.toISOString().slice(0, 10);
}

/** One employee's rows for a month (YYYY-MM), by the HR employee ID, newest first. */
export async function attendanceOfEmployee(employeeId: string, month: string): Promise<{ ready: boolean; rows: AttendanceRow[] }> {
  try {
    const rows = await dbSelect<AttendanceRow>(
      ATTENDANCE_TABLE,
      `select=${COLS}&employee_id=${eq(employeeId)}&day=gte.${month}-01&day=lt.${nextMonthStart(month)}&order=at.desc&limit=1000`,
    );
    return { ready: true, rows };
  } catch (e) {
    if (missingTable(e)) return { ready: false, rows: [] };
    throw e;
  }
}

/** Everyone's rows for a month (YYYY-MM), for the month sheet and the pay cut preview. */
export async function attendanceOfMonth(month: string) {
  return withFlags(`day=gte.${month}-01&day=lt.${nextMonthStart(month)}&order=at.asc&limit=30000`);
}

/** Everyone's rows for one day, oldest first (HR > Check-ins). */
export async function attendanceOn(day: string) {
  return withFlags(`day=eq.${day}&order=at.asc&limit=5000`);
}

/** What a new check-in is compared with: the person's own earlier ones, and who else checked in from this browser. */
export async function earlierCheckIns(email: string, device: string): Promise<{ earlier: FlagFacts["earlier"]; others: string[] }> {
  const since = pktDay(new Date(Date.now() - CHECKIN_LOOKBACK_DAYS * 86_400_000));
  const me = eq(email.toLowerCase());
  const [earlier, shared] = await Promise.all([
    dbSelect<FlagFacts["earlier"][number]>(ATTENDANCE_TABLE, `select=at,ip,lat,lng,acc&email=${me}&day=gte.${since}&order=at.desc&limit=300`),
    device
      ? dbSelect<{ email: string }>(ATTENDANCE_TABLE, `select=email&device=${eq(device)}&email=n${me}&day=gte.${since}&limit=200`).catch((e) => {
          if (missingColumn(e)) return [];
          throw e;
        })
      : [],
  ]);
  return { earlier, others: [...new Set(shared.map((r) => r.email))] };
}

/** Throws "not-ready" when the table is missing. */
export async function recordAttendance(row: {
  email: string;
  employee_id: string;
  kind: "in" | "out";
  place: AttendancePlace;
  dist: number;
  lat: number;
  lng: number;
  acc: number | null;
  ip: string | null;
  userAgent: string | null;
  device: string;
  flags: AttendanceFlag[];
}): Promise<void> {
  const base = {
    day: pktDay(),
    email: row.email.toLowerCase(),
    employee_id: row.employee_id || null,
    kind: row.kind,
    place: row.place.id,
    place_name: row.place.name,
    dist_m: row.dist,
    lat: row.lat,
    lng: row.lng,
    acc: row.acc,
    ip: row.ip,
    user_agent: (row.userAgent || "").slice(0, 300),
  };
  try {
    try {
      await dbInsert(ATTENDANCE_TABLE, [{ ...base, device: row.device || null, flags: row.flags }]);
    } catch (e) {
      // until 0028 is run the check-in is kept without its flags; HR > Check-ins says so
      if (!missingColumn(e)) throw e;
      await dbInsert(ATTENDANCE_TABLE, [base]);
    }
  } catch (e) {
    if (missingTable(e)) throw new Error("not-ready");
    throw e;
  }
}

/** Changes the office pins from a fresh read. Throws "busy" when the document kept changing underneath. */
export async function changeOffices(edit: (offices: AttendancePlace[]) => AttendancePlace[], by: string): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await readAppConfigRow<{ offices: AttendancePlace[] }>(ATTENDANCE_PLACES_KEY);
    const offices = edit([...(row?.value?.offices || [])]);
    if (await writeAppConfigIf(ATTENDANCE_PLACES_KEY, { offices }, by, row?.updated_at ?? null)) return;
  }
  throw new Error("busy");
}

/** Whether the person is checked in now: today's latest row is "in". */
export function openCheckIn(rows: AttendanceRow[], day = pktDay()): AttendanceRow | null {
  const today = rows.filter((r) => r.day === day).sort((a, b) => b.at.localeCompare(a.at));
  return today[0]?.kind === "in" ? today[0] : null;
}
