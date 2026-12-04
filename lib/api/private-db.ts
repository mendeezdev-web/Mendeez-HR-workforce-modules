// Direct Postgres access to schema `private` (pay, cost, margin, rent, treasury). Server-only.
// The app connects with SUPABASE_DB_URL (the Postgres connection string, env var name only). The schema is not exposed
// through the REST API, so the service key cannot reach these tables; only this connection can.
// Only the tables in PRIVATE_TABLES can be touched, and the table name is checked before it goes into a query.
import { Pool, type QueryResultRow } from "pg";

export const PRIVATE_TABLES = [
  "petty_cash",
  "rm_pay",
  "treasury",
  "transport_bills",
  "giftkarte_settlements",
  "cost_overrides",
] as const;
export type PrivateTable = (typeof PRIVATE_TABLES)[number];

/** Throws unless the name is one of the private tables. The name is the only part of a query that is not a parameter. */
export function assertPrivateTable(name: string): PrivateTable {
  if (!(PRIVATE_TABLES as readonly string[]).includes(name)) throw new Error(`Not a private table: ${name}`);
  return name as PrivateTable;
}

let pool: Pool | null = null;

function getPool(): Pool {
  if (pool) return pool;
  const url = process.env.SUPABASE_DB_URL;
  if (!url) throw new Error("SUPABASE_DB_URL is not set");
  // Supabase requires TLS on direct connections. The certificate is checked; no unverified connection is made.
  pool = new Pool({ connectionString: url, max: 3, ssl: { rejectUnauthorized: true } });
  return pool;
}

/** Runs a parameterised query on the private schema's connection. */
export async function privateQuery<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await getPool().query<T>(text, params);
  return res.rows;
}

/** Every row of one private table, newest first. Used by the importers' read-back checks and by the screens. */
export async function readPrivate<T extends QueryResultRow = QueryResultRow>(table: string, limit = 1000): Promise<T[]> {
  const t = assertPrivateTable(table);
  return privateQuery<T>(`select * from private.${t} order by updated_at desc nulls last limit $1`, [limit]);
}

/** The row count of one private table, for the importers' "counts match" check. */
export async function countPrivate(table: string): Promise<number> {
  const t = assertPrivateTable(table);
  const rows = await privateQuery<{ n: string }>(`select count(*)::text as n from private.${t}`);
  return Number(rows[0]?.n ?? 0);
}
