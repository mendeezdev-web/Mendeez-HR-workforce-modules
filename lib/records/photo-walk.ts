// The photo walk day, in the database: start it, skip a station, attach a photo to a station, and confirm a shop's pin.
// Server-only. Walks live in app_photo_walks (doc = the walk), pins in app_photo_walk_pins (doc = the pin).
// Every change reads the row, applies the rule, and writes back only if nobody changed the row since the read.
//
// Phase C adds the photo check (verdict, retake rule, duplicate and reference pictures), finishing the walk, and the
// findings that go to the defect book (lib/records/photo-defects.ts).
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { enabledFor, GPS_OK_M, gpsFlag, haversine, MAX_RETAKES, OPTIONAL_STATIONS, profileFor, seededKeys, skipProblem, stationDef, visitPlan } from "@/lib/photo-walk/defs";
import { cleanRemarks, photoComplaint, remarkFindings, scoreWalk, stationScore, type Remarks, type Verdict } from "@/lib/photo-walk/verdict";
import { getOutletInventoryFeed } from "@/lib/live/outlet-inventory-feed";
import { PhotoWalkError } from "@/lib/records/photo-errors";
import { applyFindings, type Finding } from "@/lib/records/photo-defects";
import { applyVisit, newVisit, shelfTargets, visitBlocker, type ComplaintCount, type ShelfTarget, type Visit } from "@/lib/records/photo-visit";
import { shopByCode } from "@/lib/shops";
import { pktToday } from "@/lib/services/dates";

export { PhotoWalkError } from "@/lib/records/photo-errors";

export type Attempt = {
  at: string;
  by: string;
  photo_id: string;
  bytes: number;
  hash: string;
  verdict: Verdict | null;
  ai_error: string | null;
  dup: { date: string; station: string; bits: number } | null;
  retake_reason: string | null;
  reference: { photo_id: string; date: string } | null;
  rechecks: { id: string | null; present: boolean | null }[];
};
export type WalkStation = {
  key: string;
  status: "open" | "received" | "retake" | "skipped" | "done";
  attempts: Attempt[];
  final?: Attempt | null;
  forced?: boolean;
  retakes?: number;
  done_at?: string;
  skip_reason?: string;
  skipped_at?: string;
  optional?: boolean;
  // The ASM's OK / not OK on an accepted picture (visit only).
  review?: { by: string; ok: boolean; note: string; at: string } | null;
};
export type WalkDoc = {
  id: string;
  // "manager" is the shop's own daily walk (PW-…). "asm" is head office's visit to the shop (PWA-…).
  role: "manager" | "asm";
  visit?: Visit;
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
  form?: { category: string; note: string; at: string };
  remarks?: Remarks | null;
  finished_at?: string;
  scores?: ReturnType<typeof scoreWalk>;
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
  /** "asm" starts head office's visit: the visit plan, GPS required, and the visit form. */
  role?: "manager" | "asm";
  /** The visit's shelf list and the complaints register as they stand now (visit only). */
  visit?: { shelf: ShelfTarget[]; complaints: ComplaintCount };
}): Promise<WalkDoc> {
  const shop = shopByCode(input.store);
  if (!shop) throw new PhotoWalkError(400, "Which shop?");
  if (!enabledFor(input.store)) throw new PhotoWalkError(403, "The photo walk is not switched on for this shop yet.");
  const role = input.role ?? "manager";
  const date = pktToday();
  const id = `${role === "asm" ? "PWA" : "PW"}-${input.store}-${date}`;

  const existing = await getWalk(id);
  if (existing) return existing;

  if (role === "asm" && !validCoords(input.lat, input.lng)) {
    throw new PhotoWalkError(409, "Turn on location: the visit is started inside the shop with GPS on.");
  }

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
      // The ASM standing inside the shop confirms a provisional pin (old rule: eight of nine were unconfirmed in September).
      if (role === "asm" && pin.provisional && distance <= GPS_OK_M) {
        await confirmPin({ store: input.store, lat, lng, acc: input.acc, by: input.by });
      }
      gps = { lat, lng, acc: input.acc, dist_m: distance, flag };
    }
  }

  const doc: WalkDoc = {
    id,
    role,
    store: input.store,
    store_name: shop.name,
    date,
    by: input.by,
    by_name: input.byName,
    started_at: pktStamp(),
    gps,
    plan: role === "asm" ? visitPlan(input.store).map((p) => p.key) : seededKeys(input.store, date, []),
    stations: {},
    status: "open",
    ...(role === "asm" && input.visit ? { visit: newVisit(input.visit.shelf, input.visit.complaints) } : {}),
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

/**
 * After `count` photos at a station (this one included): a refused photo asks for a retake, up to MAX_RETAKES retakes.
 * Past that the photo is accepted and flagged, so a walk never gets stuck on one station.
 */
export function outcomeFor(count: number, retakeReason: string | null): { done: boolean; forced: boolean } {
  const forced = !!retakeReason && count > MAX_RETAKES;
  return { done: !retakeReason || forced, forced };
}

/**
 * Records one photo's result on its station. A retake is asked for when the check says so; after MAX_RETAKES retakes the
 * photo is accepted and flagged, so a walk never gets stuck.
 */
export async function recordAttempt(input: {
  walkId: string;
  station: string;
  photoId: string;
  bytes: number;
  hash: string;
  by: string;
  verdict: Verdict | null;
  aiError: string | null;
  dup: Attempt["dup"];
  retakeReason: string | null;
  reference: Attempt["reference"];
  rechecks: Attempt["rechecks"];
}): Promise<{ status: "done" | "retake"; forced: boolean; retakesLeft: number }> {
  assertToday(input.walkId);
  let result: { status: "done" | "retake"; forced: boolean; retakesLeft: number } = { status: "retake", forced: false, retakesLeft: MAX_RETAKES };
  await changeRow<WalkDoc>(WALKS, input.walkId, input.by, (doc) => {
    assertCanAttach(doc, input.station);
    const st: WalkStation = doc.stations[input.station] ?? { key: input.station, status: "open", attempts: [] };
    const at = pktStamp();
    const attempt: Attempt = {
      at,
      by: input.by,
      photo_id: input.photoId,
      bytes: input.bytes,
      hash: input.hash,
      verdict: input.verdict,
      ai_error: input.aiError,
      dup: input.dup,
      retake_reason: input.retakeReason,
      reference: input.reference,
      rechecks: input.rechecks,
    };
    st.attempts.push(attempt);
    const { done, forced } = outcomeFor(st.attempts.length, input.retakeReason);
    if (done) {
      st.status = "done";
      st.done_at = at;
      st.final = attempt;
      st.forced = forced;
      st.retakes = st.attempts.length - 1;
    } else {
      st.status = "retake";
    }
    doc.stations[input.station] = st;
    doc.updated_at = at;
    result = { status: st.status === "done" ? "done" : "retake", forced, retakesLeft: Math.max(0, MAX_RETAKES - (st.attempts.length - 1)) };
  });
  return result;
}

function daysBefore(date: string, n: number): string {
  return new Date(Date.parse(date + "T00:00:00Z") - n * 864e5).toISOString().slice(0, 10);
}

/** This shop's reference picture of each station: the best accepted photo (score 70 or more) of the last 30 days. */
export async function referencesFor(store: string, date: string): Promise<Record<string, { photo_id: string; date: string; score: number }>> {
  const rows = await dbSelect<{ doc: WalkDoc }>(
    "app_photo_walks",
    `select=doc&shop_code=${eq(store)}&walk_date=gte.${daysBefore(date, 30)}&walk_date=lt.${date}&order=walk_date.desc&limit=200`,
  );
  const best: Record<string, { photo_id: string; date: string; score: number }> = {};
  for (const { doc } of rows) {
    // The shop's own walks only: head office's visit pictures are not references or duplicates for the shop.
    if (doc.role === "asm") continue;
    for (const s of Object.values(doc.stations || {})) {
      const f = s.final;
      if (!f || s.forced || f.dup || !f.verdict) continue;
      const score = stationScore(f.verdict);
      if (score === null || score < 70) continue;
      const cur = best[s.key];
      if (!cur || score > cur.score || (score === cur.score && doc.date > cur.date)) best[s.key] = { photo_id: f.photo_id, date: doc.date, score };
    }
  }
  return best;
}

/** Fingerprints of this shop's accepted and attempted photos in the 14 days before `date`, for the duplicate check. */
export async function recentHashes(store: string, date: string): Promise<{ hash: string; date: string; station: string }[]> {
  const rows = await dbSelect<{ doc: WalkDoc }>(
    "app_photo_walks",
    `select=doc&shop_code=${eq(store)}&walk_date=gte.${daysBefore(date, 14)}&walk_date=lt.${date}&limit=200`,
  );
  const out: { hash: string; date: string; station: string }[] = [];
  for (const { doc } of rows) {
    // The shop's own walks only: head office's visit pictures are not references or duplicates for the shop.
    if (doc.role === "asm") continue;
    for (const s of Object.values(doc.stations || {})) {
      for (const a of s.attempts || []) if (a.hash) out.push({ hash: a.hash, date: doc.date, station: s.key });
    }
  }
  return out;
}

/** Finishes today's walk. Every station must be done or skipped; optional maintenance pictures are skipped automatically. */
export async function finishWalk(input: {
  walkId: string;
  by: string;
  category: string;
  note: string;
  remarks: unknown;
  /** The complaints register for the shop now. A visit cannot finish with open complaints nobody has reviewed. */
  complaints: ComplaintCount;
}): Promise<{ scores: ReturnType<typeof scoreWalk>; defects: { opened: number; confirmed: number; evidenced: number } }> {
  assertToday(input.walkId);
  const categories = ["nothing", "maintenance", "it_pos", "stock", "staff", "other"];
  const category = categories.includes(input.category) ? input.category : "nothing";
  const note = String(input.note || "").trim().slice(0, 300);
  let findings: Finding[] = [];
  let store = "";
  let date = "";

  const finished = await changeRow<WalkDoc>(WALKS, input.walkId, input.by, (doc) => {
    if (doc.status === "done") throw new PhotoWalkError(409, "This walk is already finished.");
    store = doc.store;
    date = doc.date;
    const profile = profileFor(doc.store);
    for (const k of doc.plan) {
      const st = doc.stations[k];
      if (OPTIONAL_STATIONS.includes(k) && (!st || (st.status !== "done" && st.status !== "skipped"))) {
        doc.stations[k] = { key: k, status: "skipped", attempts: [], skip_reason: "nothing to report", skipped_at: pktStamp(), optional: true };
      }
    }
    const open = doc.plan.filter((k) => {
      const st = doc.stations[k];
      return !st || (st.status !== "done" && st.status !== "skipped");
    });
    if (open.length) {
      const labels = open.map((k) => stationDef(k, profile)?.label || k).join(", ");
      throw new PhotoWalkError(409, `${open.length} station${open.length === 1 ? "" : "s"} still open: ${labels}`);
    }
    if (doc.role === "asm") {
      const why = visitBlocker(doc.visit, input.complaints);
      if (why) throw new PhotoWalkError(409, why);
    }
    const remarks = cleanRemarks(input.remarks);
    doc.form = { category, note, at: pktStamp() };
    doc.remarks = remarks;
    doc.finished_at = pktStamp();
    doc.status = "done";
    doc.scores = scoreWalk(doc);
    doc.updated_at = pktStamp();

    // Findings for the defect book: the photos' own issues (critical or high, and medium at the optional pictures), each
    // photo's answers on earlier defects, the remarks that were "no", and what the manager typed as broken.
    findings = [];
    for (const [k, st] of Object.entries(doc.stations)) {
      const f = st.final;
      const v = f?.verdict;
      if (!f || !v) continue;
      findings.push({
        station: k,
        photo: f.photo_id,
        rechecks: f.rechecks,
        issues: v.issues.filter((i) => (i.severity === "critical" || i.severity === "high" || (OPTIONAL_STATIONS.includes(k) && i.severity === "medium")) && !photoComplaint(i.text)),
      });
    }
    for (const f of remarkFindings(remarks)) findings.push({ station: null, photo: null, rechecks: [], manual: true, issues: [f] });
    if (category !== "nothing") {
      findings.push({
        station: null,
        photo: null,
        rechecks: [],
        manual: true,
        issues: [
          {
            severity: "medium",
            category: ["maintenance", "it_pos", "stock", "staff"].includes(category) ? category : "other",
            text: (category + (note ? ": " + note : "")).slice(0, 160),
          },
        ],
      });
    }
  });

  const defects = await applyFindings({ store, date, walkId: input.walkId, role: finished.role, by: input.by, findings });
  return { scores: finished.scores ?? scoreWalk(finished), defects };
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

/** The shop's open complaints in the register, and how many still wait for a verdict. */
export async function complaintCount(store: string): Promise<ComplaintCount> {
  const rows = await dbSelect<{ verdict: string }>("app_complaints", `select=verdict&shop=${eq(store)}&status=eq.open`);
  return { open: rows.length, awaiting_verdict: rows.filter((r) => !r.verdict).length };
}

const SHELF_WAIT_MS = 15_000;

/** The visit's shelf list. If the stock feed cannot be read, or takes longer than SHELF_WAIT_MS (a cold server builds
 *  it from GTech), the visit still starts, with no shelf lines, instead of holding the ASM's Start button. */
export async function shelfLinesFor(store: string): Promise<ShelfTarget[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), SHELF_WAIT_MS);
    });
    const feed = await Promise.race([getOutletInventoryFeed(), late]);
    return feed ? shelfTargets(feed.items[store] ?? []) : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** Head office's OK / not OK on an accepted picture of the visit. */
export async function reviewStation(input: { walkId: string; station: string; by: string; ok: boolean; note: string }) {
  assertToday(input.walkId);
  return changeRow<WalkDoc>(WALKS, input.walkId, input.by, (doc) => {
    if (doc.role !== "asm") throw new PhotoWalkError(400, "Reviews belong to the ASM visit.");
    const st = doc.stations[input.station];
    if (!st || st.status !== "done") throw new PhotoWalkError(400, "That station has no accepted photo to review.");
    st.review = { by: input.by, ok: input.ok, note: input.note.trim().slice(0, 200), at: pktStamp() };
    doc.updated_at = pktStamp();
  });
}

/** Saves the visit form. The register's counts are read by the caller now, never taken from the form. */
export async function saveVisit(input: { walkId: string; by: string; raw: unknown; complaints: ComplaintCount }) {
  assertToday(input.walkId);
  return changeRow<WalkDoc>(WALKS, input.walkId, input.by, (doc) => {
    if (doc.role !== "asm" || !doc.visit) throw new PhotoWalkError(400, "The visit form belongs to the ASM visit.");
    if (doc.status === "done") throw new PhotoWalkError(409, "This walk is already finished.");
    doc.visit = applyVisit(doc.visit, input.raw, input.complaints, input.by, pktStamp());
    doc.updated_at = pktStamp();
  });
}
