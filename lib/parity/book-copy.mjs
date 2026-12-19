// Pure helpers for the dry-run copy of the shop request book (cutover step 3).
// No files, no network, no clock: safe to import from Vitest and from Node scripts.
//
// A "row" here is { id, <lifted columns>, doc }. The whole live document sits in `doc`, as in the new app's tables.
import { createHash } from "node:crypto";

// ---- canonical JSON -------------------------------------------------------
// Keys sorted at every depth, arrays kept in order, no spaces, undefined keys dropped, strings untouched.
export function canonicalJson(value) {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map((v) => canonicalJson(v) ?? "null").join(",") + "]";
  const parts = [];
  for (const k of Object.keys(value).sort()) {
    const c = canonicalJson(value[k]);
    if (c !== undefined) parts.push(JSON.stringify(k) + ":" + c);
  }
  return "{" + parts.join(",") + "}";
}

// ---- normalising ----------------------------------------------------------
// Accepts a live object (the request itself) or a table row ({ id, ..., doc }) and returns the table-row shape.
// Column lifts follow lib/records/shop-requests.ts: id, store_code (default ""), status (default "new").
export function normaliseRequest(input) {
  const doc = input && input.doc && typeof input.doc === "object" ? input.doc : input;
  return {
    id: String(doc.id),
    store_code: String(doc.store_code || ""),
    status: String(doc.status || "new"),
    doc: JSON.parse(canonicalJson(doc)), // deep copy, undefined keys dropped
  };
}

// Findings: shop_code comes from doc.store (an assumption in the design; the fingerprint only uses id + doc).
export function normaliseDefect(input) {
  const doc = input && input.doc && typeof input.doc === "object" ? input.doc : input;
  return {
    id: String(doc.id),
    shop_code: String(doc.store || ""),
    status: String(doc.status || "open"),
    doc: JSON.parse(canonicalJson(doc)),
  };
}

// ---- fingerprint ----------------------------------------------------------
// SHA-256 over "id<TAB>canonicalJson(doc)" lines, sorted by id (plain string order), joined by newline.
// Envelope fields (updated_at column, root updated / note / schema_version / next_id) are never part of a row, so they are excluded.
export function fingerprint(rows) {
  const lines = rows
    .map((r) => ({ id: String(r.id), json: canonicalJson(r.doc !== undefined ? r.doc : r) }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((r) => r.id + "\t" + r.json);
  return createHash("sha256").update(lines.join("\n"), "utf8").digest("hex");
}

// ---- summary --------------------------------------------------------------
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const idNumber = (id) => {
  const m = /(\d+)$/.exec(String(id));
  return m ? Number(m[1]) : 0;
};

// Counts and totals only. `nextId` is live's counter (optional); the check is next_id === highest id + 1.
export function summarise(rows, nextId) {
  const byStatus = {};
  let cost = 0;
  let est = 0;
  let highest = 0;
  for (const r of rows) {
    const d = r.doc || r;
    const s = String(d.status || "new");
    byStatus[s] = (byStatus[s] || 0) + 1;
    cost += num(d.cost_pkr);
    est += num(d.est_cost_pkr);
    highest = Math.max(highest, idNumber(r.id ?? d.id));
  }
  const out = { rows: rows.length, byStatus, cost_pkr: cost, est_cost_pkr: est, highestId: highest };
  if (nextId !== undefined && nextId !== null) {
    out.nextId = Number(nextId);
    out.nextIdOk = Number(nextId) === highest + 1; // greater would risk a burned number being reissued
  }
  return out;
}

// ---- import plan ----------------------------------------------------------
// Missing in target = insert; same document = same; different document = conflict (never overwritten).
export function planImport(liveRows, targetRows) {
  const target = new Map(targetRows.map((r) => [String(r.id), canonicalJson(r.doc !== undefined ? r.doc : r)]));
  const plan = { insert: [], same: [], conflict: [] };
  for (const row of liveRows) {
    const id = String(row.id);
    if (!target.has(id)) plan.insert.push(row);
    else if (target.get(id) === canonicalJson(row.doc !== undefined ? row.doc : row)) plan.same.push(row);
    else plan.conflict.push(row);
  }
  return plan;
}

// ---- reverse --------------------------------------------------------------
// Rebuilds the live-shaped object from table rows: { requests: [...], next_id }.
// next_id = highest id + 1, never lower than opts.liveNextId (live's last known counter).
// Findings use opts.key = "defects"; their counter cannot be derived from ids, so give opts.liveNextId.
export function planReverse(rows, opts = {}) {
  const key = opts.key || "requests";
  const docs = rows
    .slice()
    .sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0))
    .map((r) => (r.doc !== undefined ? r.doc : r));
  let highest = 0;
  for (const r of rows) highest = Math.max(highest, idNumber(r.id));
  const floor = opts.liveNextId === undefined ? 0 : Number(opts.liveNextId);
  const next = key === "requests" ? Math.max(highest + 1, floor) : Math.max(floor, 1);
  return { [key]: docs, next_id: next };
}

// ---- write guards ---------------------------------------------------------
// All of these must hold before the CLI may write. Pure: the caller passes in what it knows.
export function checkWriteGuards({ targetUrl, envUrl, ack, conflicts }) {
  const problems = [];
  if (!targetUrl) problems.push("--target-url is missing");
  if (!envUrl) problems.push("SUPABASE_URL is not set");
  if (targetUrl && envUrl && targetUrl !== envUrl) problems.push("--target-url does not equal SUPABASE_URL exactly");
  if (!ack) problems.push("--i-know-this-is-a-test-copy is missing");
  if (conflicts === undefined || conflicts === null) problems.push("conflicts were not computed (use --read-target)");
  else if (conflicts > 0) problems.push(conflicts + " conflict(s) in the report");
  return { ok: problems.length === 0, problems };
}
