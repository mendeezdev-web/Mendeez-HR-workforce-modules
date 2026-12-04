// The defect book (app_photo_walk_defects, doc = the defect). One row per problem. Server-only.
// A finding from a finished walk either re-checks an old defect (still there, or gone = evidence), adds to an open one
// (seen again), reopens a closed one (recurrence), or opens a new one. Writes are compare-and-set on each row's version.
import { dbInsert, dbSelect, dbUpdate, eq } from "@/lib/api/db";
import { categorise, norm, similar } from "@/lib/photo-walk/verdict";
import { PhotoWalkError } from "@/lib/records/photo-errors";

const TABLE = "app_photo_walk_defects";
const PAGE = 1000;

export type Defect = {
  id: string;
  store: string;
  date: string;
  walk_id: string | null;
  source: "ai" | "manager" | "asm" | "reanalyse";
  station: string | null;
  severity: string;
  category: string;
  text: string;
  photo: string | null;
  status: "open" | "fixed_claimed" | "evidence" | "closed";
  opened_at: string;
  opened_by: string;
  last_seen: string;
  seen_count: number;
  seen: { date: string; walk_id: string | null; photo: string | null; role: string }[];
  evidence?: { date: string; walk_id: string | null; photo: string | null; by: string; role: string };
  fixed_at?: string;
  fixed_by?: string;
  claim_contradicted?: string;
  reopened?: string;
  reopen_note?: string;
  recurrence_of: string | null;
  recurrences: number;
  recurred?: string;
  closed_at?: string;
  closed_by?: string;
  close_note?: string;
  closed_on_evidence?: boolean;
  category_by?: string;
  [key: string]: unknown;
};

export type Finding = {
  station: string | null;
  photo: string | null;
  rechecks: { id: string | null; present: boolean | null }[];
  issues: { severity: string; category?: string | null; text: string }[];
  manual?: boolean;
};

type Row = { id: string; doc: Defect; version: number };

async function allRows(query: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await dbSelect<Row>(TABLE, `${query}&limit=${PAGE}&offset=${offset}`);
    out.push(...page);
    if (page.length < PAGE) return out;
  }
}

export async function storeDefects(store: string): Promise<Defect[]> {
  return (await allRows(`select=id,doc,version&shop_code=${eq(store)}&order=id.asc`)).map((r) => r.doc);
}

/** Every defect in every shop, for the head-office digest. */
export async function allDefects(): Promise<Defect[]> {
  return (await allRows("select=id,doc,version&order=id.asc")).map((r) => r.doc);
}

// Defect ids are D-<last 3 digits of the shop>-<number>, and the number counts across every shop.
function highestNumber(ids: string[]): number {
  let max = 0;
  for (const id of ids) {
    const m = id.match(/^D-\d{3}-(\d{4})$/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

/** Open defects at a station (or at the whole shop when no station is given), for the re-check on the next photo. */
export async function openDefects(store: string, station?: string): Promise<Defect[]> {
  return (await storeDefects(store)).filter(
    (d) => ["open", "fixed_claimed", "evidence"].includes(d.status) && (station === undefined || d.station === station),
  );
}

// Change a defect row. Compare-and-set on its version; three tries, then the caller is told to retry.
async function changeDefect(id: string, by: string, change: (d: Defect) => void): Promise<Defect> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const rows = await dbSelect<Row>(TABLE, `select=id,doc,version&id=${eq(id)}&limit=1`);
    const row = rows[0];
    if (!row) throw new PhotoWalkError(404, "Defect not found.");
    const doc = structuredClone(row.doc);
    change(doc);
    const saved = await dbUpdate<{ id: string }>(TABLE, `id=${eq(id)}&version=eq.${row.version}`, { doc, updated_by: by });
    if (saved.length) return doc;
  }
  throw new PhotoWalkError(409, "The defect changed while saving. Try again.");
}

/**
 * Applies a finished walk's findings to the book. The rules are the old ones:
 * a re-check "gone" makes the defect evidence; "still there" adds a sighting (and reopens evidence, or contradicts a claim);
 * a new issue matching an open defect at the same station is a sighting, never a second record; one matching a closed
 * defect is a recurrence.
 */
export async function applyFindings(input: { store: string; date: string; walkId: string; role: string; by: string; findings: Finding[] }) {
  if (!input.findings.length) return { opened: 0, confirmed: 0, evidenced: 0 };
  const rows = await allRows(`select=id,doc,version&shop_code=${eq(input.store)}&order=id.asc`);
  const everyId = (await allRows("select=id,version&order=id.asc")).map((r) => r.id);
  const byId = new Map(rows.map((r) => [r.id, { ...r, doc: structuredClone(r.doc) }]));
  const changed = new Set<string>();
  const created: Defect[] = [];
  let opened = 0;
  let confirmed = 0;
  let evidenced = 0;
  let nextNumber = highestNumber(everyId) + 1;

  for (const f of input.findings) {
    const answered = new Set<string>();
    for (const rc of f.rechecks) {
      const row = rc.id ? byId.get(rc.id) : undefined;
      if (!row || row.doc.status === "closed") continue;
      const d = row.doc;
      answered.add(d.id);
      if (rc.present === false) {
        d.status = "evidence";
        d.evidence = { date: input.date, walk_id: input.walkId, photo: f.photo, by: input.by, role: input.role };
        d.last_seen = input.date;
        evidenced++;
      } else if (rc.present === true) {
        d.seen_count = (d.seen_count || 0) + 1;
        d.seen = [...(d.seen || []), { date: input.date, walk_id: input.walkId, photo: f.photo, role: input.role }];
        d.last_seen = input.date;
        confirmed++;
        if (d.status === "fixed_claimed") {
          d.status = "open";
          d.claim_contradicted = input.date;
        } else if (d.status === "evidence") {
          d.status = "open";
          d.reopened = input.date;
          delete d.evidence;
        }
      }
      changed.add(d.id);
    }

    for (const issue of f.issues) {
      const same = [...byId.values()].find(
        (r) =>
          r.doc.store === input.store &&
          r.doc.status !== "closed" &&
          (r.doc.station || "") === (f.station || "") &&
          (norm(r.doc.text) === norm(issue.text) || similar(r.doc.text, issue.text)),
      );
      if (same) {
        if (answered.has(same.doc.id)) continue;   // the re-check already answered this one; the wording is not a second problem
        const d = same.doc;
        d.seen_count = (d.seen_count || 0) + 1;
        d.seen = [...(d.seen || []), { date: input.date, walk_id: input.walkId, photo: f.photo, role: input.role }];
        d.last_seen = input.date;
        if (d.status === "evidence") {
          d.status = "open";
          d.reopened = input.date;
          delete d.evidence;
        }
        changed.add(d.id);
        confirmed++;
        continue;
      }
      const prior = [...byId.values()]
        .filter((r) => r.doc.store === input.store && r.doc.status === "closed" && (r.doc.station || "") === (f.station || "") && similar(r.doc.text, issue.text))
        .sort((a, b) => String(b.doc.closed_at || "").localeCompare(String(a.doc.closed_at || "")))[0];
      if (prior) {
        prior.doc.recurred = input.date;
        changed.add(prior.doc.id);
      }
      const id = `D-${input.store.slice(-3)}-${String(nextNumber).padStart(4, "0")}`;
      nextNumber++;
      const defect: Defect = {
        id,
        store: input.store,
        date: input.date,
        walk_id: input.walkId,
        source: f.manual ? (input.role === "asm" ? "asm" : "manager") : input.role === "asm" ? "asm" : "ai",
        station: f.station,
        severity: issue.severity,
        category: categorise(issue.text, issue.category),
        text: issue.text,
        photo: f.photo,
        status: "open",
        opened_at: new Date().toISOString(),
        opened_by: input.by,
        last_seen: input.date,
        seen_count: 0,
        seen: [],
        recurrence_of: prior ? prior.doc.id : null,
        recurrences: prior ? (prior.doc.recurrences || 0) + 1 : 0,
      };
      created.push(defect);
      byId.set(id, { id, doc: defect, version: 0 });
      opened++;
    }
  }

  // Write the changes. Each existing row is compare-and-set on its version, so a concurrent edit is never overwritten.
  for (const id of changed) {
    const row = byId.get(id);
    const original = rows.find((r) => r.id === id);
    if (!row || !original) continue;
    const saved = await dbUpdate<{ id: string }>(TABLE, `id=${eq(id)}&version=eq.${original.version}`, { doc: row.doc, updated_by: input.by });
    if (!saved.length) throw new PhotoWalkError(409, "A defect changed while the walk was being saved. Try again.");
  }
  if (created.length) {
    await dbInsert(TABLE, created.map((d) => ({ id: d.id, shop_code: d.store, status: d.status, doc: d, updated_by: input.by })));
  }
  return { opened, confirmed, evidenced };
}

export async function defectAction(input: {
  id: string;
  action: "fixed" | "close" | "reopen" | "category";
  by: string;
  canCloseDefects: boolean;
  store?: string;
  note?: string;
  category?: string;
}): Promise<Defect> {
  if (!/^D-\d{3}-\d{4}$/.test(input.id)) throw new PhotoWalkError(400, "Unknown defect.");
  if (input.action !== "fixed" && !input.canCloseDefects) {
    throw new PhotoWalkError(403, "Only head office closes, reopens or categorises a defect.");
  }
  const note = String(input.note || "").trim().slice(0, 200);
  const stamp = new Date(Date.now() + 5 * 3600_000).toISOString().replace("T", " ").slice(0, 19);
  return changeDefect(input.id, input.by, (d) => {
    if (input.store && d.store !== input.store) throw new PhotoWalkError(403, "Not your shop.");
    if (input.action === "fixed") {
      if (d.status === "closed") throw new PhotoWalkError(409, "Already closed.");
      if (d.status === "evidence") throw new PhotoWalkError(409, "A photo already shows it fixed; head office closes it.");
      d.status = "fixed_claimed";
      d.fixed_at = stamp;
      d.fixed_by = input.by;
    } else if (input.action === "close") {
      d.closed_on_evidence = d.status === "evidence";
      d.status = "closed";
      d.closed_at = stamp;
      d.closed_by = input.by;
      d.close_note = note;
    } else if (input.action === "reopen") {
      if (d.status === "open") throw new PhotoWalkError(409, "Already open.");
      d.status = "open";
      d.reopened = stamp.slice(0, 10);
      d.reopen_note = note;
      delete d.evidence;
    } else {
      const c = String(input.category || "");
      if (!["cleaning", "maintenance", "it_pos", "stock", "staff", "safety", "other"].includes(c)) throw new PhotoWalkError(400, "Unknown category.");
      d.category = c;
      d.category_by = input.by;
    }
  });
}
