import sql, { type ConnectionPool } from "mssql";

let poolPromise: Promise<ConnectionPool> | null = null;

export function dbConfigured() {
  return Boolean(process.env.DB_HOST && process.env.DB_USER && process.env.DB_PASSWORD);
}

export function getPool() {
  if (!dbConfigured()) throw new Error("missing-db-env");
  if (!poolPromise) {
    poolPromise = sql
      .connect({
        server: process.env.DB_HOST,
        port: Number(process.env.DB_PORT || 1433),
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: "Mandees2021",
        connectionTimeout: 20000,
        requestTimeout: 45000,
        options: { encrypt: false, trustServerCertificate: true },
        pool: { max: 2, min: 0, idleTimeoutMillis: 10000 },
      })
      .catch((e: unknown) => {
        poolPromise = null;
        throw e;
      });
  }
  return poolPromise;
}

/**
 * Runs one round trip of several SELECTs. Recordsets come back in statement order.
 * Used by the screens that used to read a nightly JSON feed: the numbers are now
 * asked of GTech when the page opens.
 */
export async function gtechBatch(sqlText: string, timeoutMs = 90_000): Promise<Record<string, unknown>[][]> {
  const pool = await getPool();
  const request = pool.request();
  request.timeout = timeoutMs;
  const result = await request.query(sqlText);
  return (result.recordsets || []) as Record<string, unknown>[][];
}

export async function gtechRows(sqlText: string, timeoutMs = 90_000): Promise<Record<string, unknown>[]> {
  const sets = await gtechBatch(sqlText, timeoutMs);
  return sets[0] || [];
}
