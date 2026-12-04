// The warehouse trip log in Supabase (app_transport_trips). One row per trip; `doc` keeps the trip as the app wrote it,
// and a removed trip keeps its row with `doc.deleted` set. Server-only.
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";

export const TRIPS_TABLE = "app_transport_trips";

export type TripDoc = Record<string, unknown> & { id: number; date: string; deleted?: { by: string; at: string; reason: string } };

/** Every trip, oldest id first. Removed trips are included; the reader filters them out. */
export async function listTransportTrips(): Promise<TripDoc[]> {
  const rows = await dbSelect<{ doc: TripDoc }>(TRIPS_TABLE, "select=doc&order=id.asc&limit=20000");
  return rows.map((row) => row.doc);
}

export async function nextTripId(): Promise<number> {
  const rows = await dbSelect<{ id: number }>(TRIPS_TABLE, "select=id&order=id.desc&limit=1");
  return (rows[0]?.id ?? 0) + 1;
}

export async function getTrip(id: number): Promise<TripDoc | null> {
  const rows = await dbSelect<{ doc: TripDoc }>(TRIPS_TABLE, `select=doc&id=${eq(id)}&limit=1`);
  return rows[0]?.doc ?? null;
}

export async function insertTrip(doc: TripDoc): Promise<void> {
  await dbInsert(TRIPS_TABLE, [{ id: doc.id, doc }]);
}

export async function replaceTrip(doc: TripDoc): Promise<void> {
  await dbUpdate(TRIPS_TABLE, `id=${eq(doc.id)}`, { doc });
}
