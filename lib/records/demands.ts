// Outlet demands in Supabase: one row per request in app_demands. The whole request is in `doc`; the columns are copied
// from it (demandColumns) so they can be searched and checked. Moves are compare-and-set on `version`: a move applies
// only if nobody changed the request since the screen was opened. Server-only. Throws when Supabase cannot be read.
import { DEMANDS_TABLE } from "@/lib/constants";
import type { DemandDoc, MoveInput, StoredDemand } from "@/lib/types";
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { applyMove, demandColumns } from "@/lib/demand-rules";

/** Every request, newest first. The id is the row id: the doc does not carry it. */
export async function listDemandRows(): Promise<StoredDemand[]> {
  const rows = await dbSelect<{ id: number; version: number; doc: DemandDoc }>(DEMANDS_TABLE, "select=id,version,doc&order=id.desc");
  return rows.map((r) => ({ id: Number(r.id), version: Number(r.version) || 1, doc: r.doc ?? ({} as DemandDoc) }));
}

/** The short shape the consultant reads: shop name, what was asked, status, and when. */
export async function listDemands(): Promise<{ id: number; shopName: string; what: string; status: string; created_at: string }[]> {
  return (await listDemandRows()).map((r) => ({
    id: r.id,
    shopName: String(r.doc.store_name ?? ""),
    what: demandColumns(r.doc).what,
    status: String(r.doc.status ?? ""),
    created_at: String(r.doc.created_at ?? ""),
  }));
}

export async function findDemandRow(id: number): Promise<StoredDemand | null> {
  const rows = await dbSelect<{ id: number; version: number; doc: DemandDoc }>(DEMANDS_TABLE, `select=id,version,doc&id=${eq(id)}&limit=1`);
  const r = rows[0];
  return r ? { id: Number(r.id), version: Number(r.version) || 1, doc: r.doc ?? ({} as DemandDoc) } : null;
}

/** Stores a new request. Returns the new row id. */
export async function insertDemand(doc: DemandDoc, by: string): Promise<number> {
  const { id: _unused, ...stored } = doc;
  void _unused;
  const [row] = await dbInsert<{ id: number }>(DEMANDS_TABLE, [{ ...demandColumns(doc as DemandDoc), doc: stored, updated_by: by }]);
  if (!row) throw new Error("app_demands insert returned no row");
  return Number(row.id);
}

/**
 * Moves a request. Returns "ok", or the reason it was refused: missing, changed (someone moved it since the screen was
 * opened), or the status-rule error from applyMove.
 */
export async function moveDemandRow(
  id: number,
  seen: number,
  move: MoveInput,
): Promise<"ok" | "missing" | "changed" | "bad-status" | "need-reason" | "not-allowed"> {
  const row = await findDemandRow(id);
  if (!row) return "missing";
  if (row.version !== seen) return "changed";
  const next = applyMove(row.doc, move);
  if (!next.ok) return next.error as "bad-status" | "need-reason" | "not-allowed";
  const { id: _unused, ...stored } = next.value;
  void _unused;
  const updated = await dbUpdate<{ id: number }>(
    DEMANDS_TABLE,
    `id=${eq(id)}&version=eq.${Number(seen)}`,
    { ...demandColumns(next.value), doc: stored, updated_by: move.by },
  );
  return updated.length === 1 ? "ok" : "changed";
}
