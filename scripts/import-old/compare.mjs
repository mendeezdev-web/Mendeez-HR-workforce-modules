// Compares old records with new ones and says what to add. Pure: no files, no network, so it can be tested.
// Used by run.mjs for every record type; what differs per type is in records.mjs.
//
// A record is { id, shop, month, sums, doc, sign, addable, why }:
//   sums   what is added up by shop and month, for example { photos: 21 }
//   doc    the fields to compare
//   sign   what makes it THIS record. Both apps kept handing out the same numbers, so the number alone proves nothing.
//   edited in the new app: somebody changed the record there since it was first stored

/** The same value whatever the order of its keys: the database does not keep the order the old file had. */
export function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

/** The fields that are not equal. An empty value and a missing one count as equal. `imported` is our own mark. */
export function fieldsThatDiffer(a, b) {
  const plain = (v) => (v === undefined || v === "" ? null : v);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => k !== "imported" && stable(plain(a[k])) !== stable(plain(b[k]))).sort();
}

const sameRecord = (a, b) => !a.sign || !b.sign || a.sign.some((s) => s && b.sign.includes(s));

/**
 * Sorts the old records: `add` (not in the new app), `same`, `differs` (the same record, changed in one of the two apps)
 * and `clash` (the number is used for something else in the new app). `renamed` gives a clashing record its own id, so it
 * can be added next to the other one; without it a clash is only reported. Nothing is ever changed or removed.
 */
export function plan(oldRecords, newRecords, renamed = null) {
  const now = new Map(newRecords.map((r) => [r.id, r]));
  const out = { add: [], same: [], differs: [], clash: [], cannot: [] };
  for (const first of oldRecords) {
    let rec = first;
    let hit = now.get(rec.id);
    if (hit && !sameRecord(rec, hit)) {
      const id = renamed ? renamed(rec.id) : "";
      out.clash.push({ old: rec, now: hit, id });
      if (!id) continue;
      rec = { ...rec, id, oldId: first.id, doc: { ...rec.doc, id } };
      hit = now.get(id);
    }
    if (!hit) {
      if (rec.addable === false) out.cannot.push(rec);
      else out.add.push(rec);
      continue;
    }
    const fields = fieldsThatDiffer(rec.doc, hit.doc);
    if (fields.length) out.differs.push({ old: rec, now: hit, fields });
    else out.same.push({ old: rec, now: hit });
  }
  return out;
}

const addUp = (into, sums) => {
  for (const [k, v] of Object.entries(sums || {})) into[k] = (into[k] || 0) + (Number(v) || 0);
};

/** One line per shop and month: how many old records, how many of them are in the new app, and the sums of each side. */
export function totals(result) {
  const lines = new Map();
  const line = (r) => {
    const key = `${r.month || "-"}|${r.shop || "-"}`;
    if (!lines.has(key)) lines.set(key, { month: r.month || "-", shop: r.shop || "-", old: 0, now: 0, missing: 0, differs: 0, oldSums: {}, nowSums: {} });
    return lines.get(key);
  };
  const count = (old, now, what) => {
    const l = line(old);
    l.old++;
    addUp(l.oldSums, old.sums);
    if (now) {
      l.now++;
      addUp(l.nowSums, now.sums);
    }
    if (what) l[what]++;
  };
  for (const x of result.same) count(x.old, x.now, "");
  for (const x of result.differs) count(x.old, x.now, "differs");
  for (const r of [...result.add, ...result.cannot]) count(r, null, "missing");
  for (const x of result.clash) if (!x.id) count(x.old, null, "missing");
  const rows = [...lines.values()].sort((a, b) => a.month.localeCompare(b.month) || a.shop.localeCompare(b.shop));
  const all = { month: "all", shop: "all", old: 0, now: 0, missing: 0, differs: 0, oldSums: {}, nowSums: {} };
  for (const l of rows) {
    for (const k of ["old", "now", "missing", "differs"]) all[k] += l[k];
    addUp(all.oldSums, l.oldSums);
    addUp(all.nowSums, l.nowSums);
  }
  return { rows, all };
}

/** True when every old record is in the new app and every sum agrees. A record changed since does not agree by itself. */
export const numbersMatch = ({ all }) => all.missing === 0 && Object.keys({ ...all.oldSums, ...all.nowSums }).every((k) => Math.abs((all.oldSums[k] || 0) - (all.nowSums[k] || 0)) < 0.005);

/** The changed fields of all differing records, most common first. */
export function changedFields(result) {
  const n = {};
  for (const d of result.differs) for (const f of d.fields) n[f] = (n[f] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
