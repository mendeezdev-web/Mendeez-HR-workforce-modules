// Parity: the old app's feed files against mendeez-live's live feeds, row by row and field by field. Pure. Nothing is
// rounded away silently: a tolerance is stated per comparison and shown in the report.

export type Value = number | string | boolean | null | undefined;
export type Row = Record<string, unknown>;

export type Diff = { key: string; field: string; old: Value; new: Value; delta: number | null };
export type FieldTotal = { field: string; old: number; new: number; delta: number };

export type TableResult = {
  name: string;
  note: string;
  tolerance: number;
  keysOld: number;
  keysNew: number;
  common: number;
  /** common rows where every compared field agrees */
  matched: number;
  diffs: Diff[];
  onlyOld: string[];
  onlyNew: string[];
  /** sums of the numeric fields over the common rows */
  totals: FieldTotal[];
};

function same(a: Value, b: Value, tolerance: number): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= tolerance;
  return (a ?? null) === (b ?? null);
}

function asValue(v: unknown): Value {
  if (v == null) return null;
  if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
  return JSON.stringify(v);
}

/**
 * Compares two tables. Rows are matched by `key`. A field is compared only where both rows carry it, so a field one app
 * never had is not reported as a difference. Numbers differing by no more than `tolerance` count as equal.
 */
export function compareTable(
  name: string,
  oldRows: Row[],
  newRows: Row[],
  key: (r: Row) => string,
  fields: string[],
  opts: { tolerance?: number; note?: string } = {},
): TableResult {
  const tolerance = opts.tolerance ?? 0;
  const oldBy = new Map(oldRows.map((r) => [key(r), r]));
  const newBy = new Map(newRows.map((r) => [key(r), r]));
  const diffs: Diff[] = [];
  const sums = new Map<string, { old: number; new: number }>();
  let common = 0;
  let matched = 0;
  for (const [k, o] of oldBy) {
    const n = newBy.get(k);
    if (!n) continue;
    common++;
    let ok = true;
    for (const f of fields) {
      if (!(f in o) || !(f in n)) continue;
      const a = asValue(o[f]);
      const b = asValue(n[f]);
      if (typeof a === "number" && typeof b === "number") {
        const s = sums.get(f) ?? { old: 0, new: 0 };
        s.old += a;
        s.new += b;
        sums.set(f, s);
      }
      if (!same(a, b, tolerance)) {
        ok = false;
        diffs.push({ key: k, field: f, old: a, new: b, delta: typeof a === "number" && typeof b === "number" ? b - a : null });
      }
    }
    if (ok) matched++;
  }
  const onlyOld = [...oldBy.keys()].filter((k) => !newBy.has(k)).sort();
  const onlyNew = [...newBy.keys()].filter((k) => !oldBy.has(k)).sort();
  const totals = fields
    .filter((f) => sums.has(f))
    .map((f) => {
      const s = sums.get(f)!;
      return { field: f, old: round2(s.old), new: round2(s.new), delta: round2(s.new - s.old) };
    });
  return { name, note: opts.note ?? "", tolerance, keysOld: oldBy.size, keysNew: newBy.size, common, matched, diffs, onlyOld, onlyNew, totals };
}

/** One-row comparison of named values, for headline figures. */
export function compareValues(name: string, pairs: Record<string, [Value, Value]>, opts: { tolerance?: number; note?: string } = {}): TableResult {
  const o: Row = {};
  const n: Row = {};
  for (const [f, [a, b]] of Object.entries(pairs)) {
    o[f] = a;
    n[f] = b;
  }
  return compareTable(name, [o], [n], () => "value", Object.keys(pairs), opts);
}

/** Sums rows into one row per key, for comparing day-level rows with a period total. */
export function sumBy(rows: Row[], key: (r: Row) => string, fields: string[]): Row[] {
  const by = new Map<string, Row>();
  for (const r of rows) {
    const k = key(r);
    const acc = by.get(k) ?? { __key: k };
    for (const f of fields) acc[f] = (Number(acc[f]) || 0) + (Number(r[f]) || 0);
    by.set(k, acc);
  }
  return [...by.values()];
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export function isClean(r: TableResult): boolean {
  return r.diffs.length === 0 && r.onlyOld.length === 0 && r.onlyNew.length === 0;
}

const fmt = (v: Value) => (v == null ? "—" : typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : String(v));

/** The report: a summary line per comparison, then each one's field totals and its largest differences. */
export function parityReport(title: string, results: (TableResult | { name: string; error: string })[], maxDiffs = 25): string {
  const lines: string[] = [`# ${title}`, "", "| Comparison | Rows (old / new / both) | Matching rows | Differences | Only old | Only new |", "|---|---|---|---|---|---|"];
  for (const r of results) {
    if ("error" in r) {
      lines.push(`| ${r.name} | could not run: ${r.error.replace(/\|/g, "/")} | | | | |`);
      continue;
    }
    lines.push(`| ${isClean(r) ? "✅" : "⚠️"} ${r.name} | ${r.keysOld} / ${r.keysNew} / ${r.common} | ${r.matched} | ${r.diffs.length} | ${r.onlyOld.length} | ${r.onlyNew.length} |`);
  }
  for (const r of results) {
    if ("error" in r) continue;
    lines.push("", `## ${r.name}`, "");
    if (r.note) lines.push(r.note, "");
    if (r.tolerance) lines.push(`Numbers within ${r.tolerance} count as equal.`, "");
    if (r.totals.length) {
      lines.push("| Field | Old total | New total | Difference |", "|---|---|---|---|");
      for (const t of r.totals) lines.push(`| ${t.field} | ${fmt(t.old)} | ${fmt(t.new)} | ${fmt(t.delta)} |`);
      lines.push("");
    }
    if (isClean(r)) {
      lines.push("Every compared field matches.");
      continue;
    }
    if (r.diffs.length) {
      const top = [...r.diffs].sort((a, b) => Math.abs(b.delta ?? Infinity) - Math.abs(a.delta ?? Infinity)).slice(0, maxDiffs);
      lines.push(`Largest ${top.length} of ${r.diffs.length} differences:`, "", "| Row | Field | Old | New | Difference |", "|---|---|---|---|---|");
      for (const d of top) lines.push(`| ${d.key} | ${d.field} | ${fmt(d.old)} | ${fmt(d.new)} | ${fmt(d.delta)} |`);
      lines.push("");
    }
    if (r.onlyOld.length) lines.push(`Only in the old app (${r.onlyOld.length}): ${r.onlyOld.slice(0, 20).join(", ")}${r.onlyOld.length > 20 ? ", …" : ""}`, "");
    if (r.onlyNew.length) lines.push(`Only in mendeez-live (${r.onlyNew.length}): ${r.onlyNew.slice(0, 20).join(", ")}${r.onlyNew.length > 20 ? ", …" : ""}`, "");
  }
  return lines.join("\n") + "\n";
}
