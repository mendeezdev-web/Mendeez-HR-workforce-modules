// An in-memory stand-in for lib/api/db.ts, for tests only. It understands the few PostgREST filters the code under test
// uses, and it keeps the two unique indexes of app_shopify_changes (migration 0025), because the double-press rule is theirs.

type Row = Record<string, unknown>;
export const tables = new Map<string, Row[]>();
/** Tables whose writes fail, as if the database were down or the migration not run. "insert" or "update". */
export const broken = new Map<string, "insert" | "update" | "all">();
let nextId = 1;

export function resetDb() {
  tables.clear();
  broken.clear();
  nextId = 1;
}
export const table = (name: string) => tables.get(name) ?? tables.set(name, []).get(name)!;

const text = (v: unknown) => (v == null ? "" : String(v));
function test(row: Row, col: string, cond: string): boolean {
  const [op, ...rest] = cond.split(".");
  const val = rest.join(".").replace(/^"|"$/g, "");
  if (op === "eq") return text(row[col]) === val;
  if (op === "neq") return text(row[col]) !== val;
  if (op === "not") return val === "is.null" && row[col] != null;
  if (op === "is") return val === "null" ? row[col] == null : text(row[col]) === val;
  if (op === "in") return val.slice(1, -1).split(",").includes(text(row[col]));
  if (op === "lt") return row[col] != null && text(row[col]) < val;
  if (op === "gte") return row[col] != null && text(row[col]) >= val;
  throw new Error(`fake-db: filter ${cond} is not supported`);
}

function pick(name: string, query: string): Row[] {
  let out = [...table(name)];
  let limit = Infinity;
  let offset = 0;
  for (const part of query.split("&").filter(Boolean)) {
    const at = part.indexOf("=");
    const key = part.slice(0, at);
    const value = decodeURIComponent(part.slice(at + 1));
    if (key === "select") continue;
    if (key === "offset") offset = Number(value);
    else if (key === "limit") limit = Number(value);
    else if (key === "order") {
      const [col, dir] = value.split(",")[0].split(".");
      out.sort((a, b) => (Number(a[col]) - Number(b[col])) * (dir === "desc" ? -1 : 1));
    } else if (key === "or") {
      const conds = value.slice(1, -1).split(",").map((c) => [c.slice(0, c.indexOf(".")), c.slice(c.indexOf(".") + 1)]);
      out = out.filter((r) => conds.some(([c, v]) => test(r, c, v)));
    } else out = out.filter((r) => test(r, key, value));
  }
  return out.slice(offset, offset + limit);
}

const down = (name: string, what: "insert" | "update") => {
  const b = broken.get(name);
  if (b === "all" || b === what) throw new Error(`${name} ${what} failed (404): not found`);
};
function unique(name: string, row: Row) {
  if (name !== "app_shopify_changes") return;
  for (const r of table(name)) {
    if (r === row) continue;
    const holds = (s: unknown) => s === "planned" || s === "done";
    if ((r.key === row.key && holds(r.status) && holds(row.status)) || (r.target === row.target && r.status === "planned" && row.status === "planned")) throw new Error(`${name} insert failed (409): duplicate key`);
  }
}

export const fakeDb = {
  DbError: class DbError extends Error {},
  eq: (v: string | number) => `eq.${encodeURIComponent(String(v))}`,
  dbSelect: async (name: string, query = "") => {
    if (broken.get(name) === "all") throw new Error(`${name} read failed (404): not found`);
    return structuredClone(pick(name, query));
  },
  dbInsert: async (name: string, rows: Row[]) => {
    down(name, "insert");
    const added = rows.map((r) => {
      const row: Row = { id: nextId++, ...(name === "app_shopify_changes" ? { status: "planned", before: null, live: null, error: "", created_at: new Date().toISOString(), finished_at: null } : {}), ...structuredClone(r) };
      unique(name, row);
      table(name).push(row);
      return row;
    });
    return structuredClone(added);
  },
  dbUpdate: async (name: string, filter: string, values: Row) => {
    down(name, "update");
    const hit = pick(name, filter);
    for (const r of hit) Object.assign(r, structuredClone(values));
    return structuredClone(hit);
  },
};
