// The photo walk day, in the database: start it, skip a station, attach a photo to a station, and confirm a shop's pin.
// Server-only. Walks live in app_photo_walks (doc = the walk), pins in app_photo_walk_pins (doc = the pin).
// Every change reads the row, applies the rule, and writes back only if nobody changed the row since the read.
//
// Not here yet (phase C): the AI check that accepts or asks for a retake, the defect ledger, and finishing the walk.
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { enabledFor, gpsFlag, haversine, seededKeys, skipProblem } from "@/lib/photo-walk/defs";
import { shopByCode } from "@/lib/shops";
import { pktToday } from "@/lib/services/dates";

export class PhotoWalkError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export type Attempt = { at: string; by: string; photo_id: string; bytes: number; hash: string; status: "received" };
export type WalkStation = { key: string; status: "open" | "received" | "skipped" | "done" | "retake"; attempts: Attempt[]; skip_reason?: string; skipped_at?: string };
export type WalkDoc = {
  id: string;
  role: "manager";
  store: string;
  store_name: string;
  date: string;
  by: string;
  by_name: string;
  started_at: string;
  gps: { lat: number | null; lng: number | null; acc: number | null; dist_m: number | null; flag: string };
  plan: string[];
  stations: Record<string, WalkStation>;
  status: "open" | "done";
  updated_at?: string;
};
export type PinDoc = { lat: number; lng: number; acc: number | null; set_by: string; set_at: string; provisional: boolean; confirmed_by?: string; confirmed_at?: string };

const WALKS = "app_photo_walks";
const PINS = "app_photo_walk_pins";
const WALK_ID = /^(PW|PWA)-(\d{11})-(\d{4}-\d{2}-\d{2})$/;

// Pakistan wall-clock time, "YYYY-MM-DD HH:mm:ss", the format the walk documents already use.
export function pktStamp(now = new Date()): string {
  return new Date(now.getTime() + 5 * 3600_000).toISOString().replace("T", " ").slice(0, 19);
}

function validCoords(lat: number | null, lng: number | null): boolean {
  return lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

async function readRow<T>(table: string, id: string): Promise<{ doc: T; version: number } | null> {
  const rows = await dbSelect<{ doc: T; version: number }>(table, `select=doc,version&id=${eq(id)}&limit=1`);
  return rows[0] ?? null;
}

// Read, change, write back only if the version has not moved. Three tries, then the caller is told to retry.
async function changeRow<T>(table: string, id: string, by: string, change: (doc: T) => void): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await readRow<T>(table, id);
    if (!row) throw new PhotoWalkError(404, "Not found.");
    const doc = structuredClone(row.doc);
    change(doc);
    const saved = await dbUpdate<{ id: string }>(table, `id=${eq(id)}&version=eq.${row.version}`, { doc, updated_by: by });
    if (saved.length) return doc;
  }
  throw new PhotoWalkError(409, "The record changed while saving. Try again.");
}

export async function getWalk(walkId: string): Promise<WalkDoc | null> {
  return (await readRow<WalkDoc>(WALKS, walkId))?.doc ?? null;
}

export async function getPin(store: string): Promise<PinDoc | null> {
  return (await readRow<PinDoc>(PINS, store))?.doc ?? null;
}

/** Only today's walk can change: a walk day is started and worked on the same day, in Pakistan time. */
export function assertToday(walkId: string): void {
  const m = walkId.match(WALK_ID);
  if (!m) throw new PhotoWalkError(400, "Unknown walk.");
  if (m[3] !== pktToday()) throw new PhotoWalkError(409, "Only today's walk can be changed.");
}

export async function startWalk(input: {
  store: string;
  by: string;
  byName: string;
  lat: number | null;
  lng: number | null;
  acc: number | null;
  headOffice: boolean;
}): Promise<WalkDoc> {
  const shop = shopByCode(input.store);
  if (!shop) throw new PhotoWalkError(400, "Which shop?");
  if (!enabledFor(input.store)) throw new PhotoWalkError(403, "The photo walk is not switched on for this shop yet.");
  const date = pktToday();
  const id = `PW-${input.store}-${date}`;

  const existing = await getWalk(id);
  if (existing) return existing;

  let gps: WalkDoc["gps"] = { lat: input.lat, lng: input.lng, acc: input.acc, dist_m: null, flag: "missing" };
  if (validCoords(input.lat, input.lng)) {
    const lat = input.lat as number;
    const lng = input.lng as number;
    const pin = await getPin(input.store);
    if (!pin) {
      // The first walk at a shop pins its location, provisionally, until head office confirms it.
      const fresh: PinDoc = { lat, lng, acc: input.acc, set_by: input.by, set_at: pktStamp(), provisional: true };
      try {
        await dbInsert(PINS, [{ id: input.store, shop_code: input.store, doc: fresh }]);
      } catch {
        // Another walk pinned it first. Use the pin as it is now.
      }
      gps = { lat, lng, acc: input.acc, dist_m: 0, flag: "pinned_now" };
    } else {
      const distance = Math.round(haversine(lat, lng, pin.lat, pin.lng));
      const flag = gpsFlag(distance, pin.provisional === true);
      if (flag === "far" && !input.headOffice) {
        throw new PhotoWalkError(409, `You are about ${distance} m from the shop's confirmed location. The walk has to be done inside the shop.`);
      }
      gps = { lat, lng, acc: input.acc, dist_m: distance, flag };
    }
  }

  const doc: WalkDoc = {
    id,
    role: "manager",
    store: input.store,
    store_name: shop.name,
    date,
    by: input.by,
    by_name: input.byName,
    started_at: pktStamp(),
    gps,
    plan: seededKeys(input.store, date, []),
    stations: {},
    status: "open",
  };
  try {
    await dbInsert(WALKS, [{ id, shop_code: input.store, walk_date: date, doc, updated_by: input.by }]);
    return doc;
  } catch {
    // Started a moment ago by another request: return that walk.
    const again = await getWalk(id);
    if (again) return again;
    throw new PhotoWalkError(502, "The walk could not be started. Try again.");
  }
}

/** Refuses a photo for this station, or passes. Used before the photo is stored, and again when it is attached. */
export function assertCanAttach(doc: WalkDoc, station: string): void {
  if (doc.status === "done") throw new PhotoWalkError(409, "This walk is already finished.");
  if (!doc.plan.includes(station)) throw new PhotoWalkError(400, "That station is not in this walk's plan.");
  const st = doc.stations[station];
  if (st?.status === "done") throw new PhotoWalkError(409, "This station is already done.");
  if (st?.status === "skipped") throw new PhotoWalkError(409, "This station was skipped. Undo the skip first.");
}

export async function attachPhoto(input: { walkId: string; station: string; photoId: string; bytes: number; hash: string; by: string }) {
  assertToday(input.walkId);
  return changeRow<WalkDoc>(WALKS, input.walkId, input.by, (doc) => {
    assertCanAttach(doc, input.station);
    const st: WalkStation = doc.stations[input.station] ?? { key: input.station, status: "open", attempts: [] };
    st.attempts.push({ at: pktStamp(), by: input.by, photo_id: input.photoId, bytes: input.bytes, hash: input.hash, status: "received" });
    st.status = "received";
    doc.stations[input.station] = st;
    doc.updated_at = pktStamp();
  });
}

export async function skipStation(input: { walkId: string; station: string; reason: string; by: string }) {
  assertToday(input.walkId);
  return changeRow<WalkDoc>(WALKS, input.walkId, input.by, (doc) => {
    if (doc.status === "done") throw new PhotoWalkError(409, "This walk is already finished.");
    const problem = skipProblem(input.station, input.reason, doc.plan);
    if (problem) throw new PhotoWalkError(400, problem);
    const st: WalkStation = doc.stations[input.station] ?? { key: input.station, status: "open", attempts: [] };
    if (st.status === "done") throw new PhotoWalkError(409, "This station is already done.");
    st.status = "skipped";
    st.skip_reason = input.reason.trim().slice(0, 160);
    st.skipped_at = pktStamp();
    doc.stations[input.station] = st;
    doc.updated_at = pktStamp();
  });
}

/** Head office confirms the shop's location from where it stands. Creates the pin when there is none. */
export async function confirmPin(input: { store: string; lat: number | null; lng: number | null; acc: number | null; by: string }): Promise<PinDoc> {
  if (!validCoords(input.lat, input.lng)) throw new PhotoWalkError(400, "No location to confirm: stand inside the shop with GPS on.");
  if (!shopByCode(input.store)) throw new PhotoWalkError(400, "Unknown shop.");
  const current = await readRow<PinDoc>(PINS, input.store);
  const next: PinDoc = {
    lat: input.lat as number,
    lng: input.lng as number,
    acc: input.acc,
    set_by: current?.doc.set_by ?? input.by,
    set_at: current?.doc.set_at ?? pktStamp(),
    provisional: false,
    confirmed_by: input.by,
    confirmed_at: pktStamp(),
  };
  if (!current) {
    await dbInsert(PINS, [{ id: input.store, shop_code: input.store, doc: next, updated_by: input.by }]);
    return next;
  }
  return changeRow<PinDoc>(PINS, input.store, input.by, (doc) => {
    Object.assign(doc, next, { set_by: doc.set_by, set_at: doc.set_at });
  });
}
