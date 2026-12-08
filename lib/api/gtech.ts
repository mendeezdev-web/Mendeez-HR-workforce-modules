import sql, { type ConnectionPool } from "mssql";
import { getConfig } from "@/lib/config";

let poolPromise: Promise<ConnectionPool> | null = null;

export function dbConfigured() {
  return getConfig().db !== null;
}

export function getPool() {
  const db = getConfig().db;
  if (!db) throw new Error("missing-db-env");
  if (!poolPromise) {
    poolPromise = sql
      .connect({
        server: db.host,
        port: db.port,
        user: db.user,
        password: db.password,
        database: "Mandees2021",
        connectionTimeout: 20000,
        requestTimeout: 45000,
        // Encryption is off unless DB_ENCRYPT=true (see lib/config.ts): the SQL Server may not offer TLS.
        options: {
          encrypt: db.encrypt,
          trustServerCertificate: db.trustServerCertificate,
        },
        // Two connections at most, so the ERP is never crowded. Idle connections are kept 2 minutes (was 10 s): a page
        // opened a little after the last one reuses the open connection instead of logging in to the SQL Server again.
        pool: { max: 2, min: 0, idleTimeoutMillis: 120000 },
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
